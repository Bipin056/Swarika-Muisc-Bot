export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface PlayerSnapshot {
  isPlaying: boolean;
  isPaused: boolean;
  volume: number;
  loopMode: 'off' | 'track' | 'queue';
  autoplay: boolean;
  currentTrack: {
    title: string;
    author: string;
    duration: number;
    thumbnail: string | null;
    url: string | null;
  } | null;
  queueCount: number;
  queuePreview: Array<{
    title: string;
    author: string;
    duration: number;
  }>;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const msg =
      (typeof payload?.message === 'string' && payload.message) ||
      (typeof payload?.error === 'string' && payload.error) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }

  return payload as T;
}

export type StreamMode = 'sse' | 'polling' | 'closed';

/**
 * Subscribes to live guild playback snapshots over SSE, automatically
 * falling back to 5s REST polling after 3 consecutive SSE errors.
 */
export function subscribeGuildStream(
  guildId: string,
  callbacks: {
    onSnapshot: (snapshot: PlayerSnapshot | null) => void;
    onModeChange?: (mode: StreamMode) => void;
    onError?: (err: Error) => void;
  }
): () => void {
  let stopped = false;
  let errorCount = 0;
  let source: EventSource | null = null;
  let pollTimer: number | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    if (stopped || pollTimer !== null) return;
    callbacks.onModeChange?.('polling');
    const poll = async () => {
      if (stopped) return;
      try {
        const data = await apiFetch<{ player: PlayerSnapshot | null }>(`/api/guilds/${guildId}`);
        callbacks.onSnapshot(data.player || null);
      } catch (err) {
        callbacks.onError?.(err instanceof Error ? err : new Error('Polling failed'));
      }
    };
    void poll();
    pollTimer = window.setInterval(poll, 5000);
  };

  const connectSse = () => {
    if (stopped || typeof EventSource === 'undefined') {
      startPolling();
      return;
    }
    callbacks.onModeChange?.('sse');
    source = new EventSource(`/api/guilds/${guildId}/stream`, { withCredentials: true });
    source.addEventListener('snapshot', (ev) => {
      errorCount = 0;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as PlayerSnapshot | null;
        callbacks.onSnapshot(parsed);
      } catch {
        // Ignore malformed frame
      }
    });
    source.onerror = () => {
      errorCount += 1;
      if (errorCount >= 3) {
        source?.close();
        source = null;
        startPolling();
      }
    };
  };

  connectSse();

  return () => {
    stopped = true;
    source?.close();
    source = null;
    stopPolling();
    callbacks.onModeChange?.('closed');
  };
}
