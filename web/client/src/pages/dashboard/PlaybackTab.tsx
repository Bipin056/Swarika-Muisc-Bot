import { useEffect, useState } from 'react';
import { apiFetch, subscribeGuildStream, type PlayerSnapshot, type StreamMode } from '@/lib/api';
import type { GuildSummary } from '@/context/AuthContext';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';
import { PlayerDeck } from '@/components/domain/PlayerDeck';

export default function PlaybackTab({
  selectedGuild,
  initialPlayer,
}: {
  selectedGuild: GuildSummary | null;
  initialPlayer: PlayerSnapshot | null;
}) {
  const [player, setPlayer] = useState<PlayerSnapshot | null>(initialPlayer);
  const [streamMode, setStreamMode] = useState<StreamMode>('sse');
  const [connecting, setConnecting] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPlayer(initialPlayer);
  }, [initialPlayer]);

  useEffect(() => {
    if (!selectedGuild || !selectedGuild.canManage) {
      setConnecting(false);
      return;
    }

    setConnecting(true);
    setError(null);
    const stop = subscribeGuildStream(selectedGuild.id, {
      onSnapshot: (snap) => {
        setPlayer(snap);
        setConnecting(false);
      },
      onModeChange: setStreamMode,
      onError: (err) => {
        setError(err.message);
        setConnecting(false);
      },
    });
    return stop;
  }, [selectedGuild]);

  if (!selectedGuild) {
    return (
      <StateEmpty
        title="No server selected"
        description="Choose a server in My Servers to inspect and control live playback."
      />
    );
  }

  if (!selectedGuild.canManage) {
    return (
      <StateError
        title="Manager Permissions Required"
        message="Live playback controls in the web dashboard are restricted to server managers."
      />
    );
  }

  const handleAction = async (action: string, value?: number | string) => {
    setBusyAction(action);
    setError(null);
    try {
      const updated = await apiFetch<Partial<PlayerSnapshot>>(`/api/guilds/${selectedGuild.id}/player`, {
        method: 'POST',
        body: JSON.stringify({ action, value }),
      });
      setPlayer((prev) => (prev ? { ...prev, ...updated } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Player command failed.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242430] pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Live Playback</h2>
        <p className="mt-1 text-sm text-[#A1A1B3]">
          Real-time player synchronization for <span className="text-[#F4F4F6]">{selectedGuild.name}</span>.
        </p>
      </div>

      {error ? <StateError title="Playback Notice" message={error} /> : null}
      {connecting && !player ? (
        <StateLoading label="Connecting to live playback stream..." />
      ) : (
        <PlayerDeck
          player={player}
          streamMode={streamMode}
          busyAction={busyAction}
          onAction={(a, v) => void handleAction(a, v)}
        />
      )}
    </div>
  );
}
