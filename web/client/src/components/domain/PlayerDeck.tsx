import { AnimatePresence, motion } from 'motion/react';
import { Pause, Play, Repeat, Shuffle, SkipForward, Sparkles, Square, Volume2 } from 'lucide-react';
import type { PlayerSnapshot, StreamMode } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StateEmpty, StatusBadge } from '@/components/domain/StateViews';
import { EASE_SMOOTH } from '@/lib/motion';

function formatDuration(msOrSec: number) {
  if (!msOrSec || msOrSec <= 0) return '00:00';
  const sec = msOrSec > 10000 ? Math.floor(msOrSec / 1000) : Math.floor(msOrSec);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PlayerDeck({
  player,
  streamMode,
  busyAction,
  onAction,
}: {
  player: PlayerSnapshot | null;
  streamMode: StreamMode;
  busyAction: string | null;
  onAction: (action: string, value?: number | string) => void;
}) {
  if (!player || (!player.isPlaying && !player.currentTrack)) {
    return (
      <StateEmpty
        title="No active playback session"
        description="Join a voice channel in Discord and use /play or .play to start streaming."
      />
    );
  }

  const nextLoop =
    player.loopMode === 'off' ? 'track' : player.loopMode === 'track' ? 'queue' : 'off';

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Now Playing</CardTitle>
          <StatusBadge
            status={streamMode === 'sse' ? 'live' : streamMode === 'polling' ? 'degraded' : 'idle'}
            label={
              streamMode === 'sse'
                ? 'Live SSE Stream'
                : streamMode === 'polling'
                  ? 'REST Polling Fallback'
                  : 'Disconnected'
            }
          />
        </CardHeader>
        <CardContent className="space-y-5">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={player.currentTrack?.title || 'unknown-track'}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_SMOOTH }}
              className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-4">
                {player.currentTrack?.thumbnail ? (
                  <img
                    src={player.currentTrack.thumbnail}
                    alt={player.currentTrack.title}
                    className="h-16 w-16 shrink-0 rounded-md border border-[#242430] object-cover"
                  />
                ) : null}
                <div className="min-w-0">
                  <h3 className="truncate font-display text-lg font-semibold text-[#F4F4F6]">
                    {player.currentTrack?.title || 'Unknown Track'}
                  </h3>
                  <p className="truncate text-sm text-[#A1A1B3]">
                    {player.currentTrack?.author || 'Unknown Artist'}
                  </p>
                </div>
              </div>
              <Badge variant="default" className="w-fit font-mono tabular-nums">
                {formatDuration(player.currentTrack?.duration || 0)}
              </Badge>
            </motion.div>
          </AnimatePresence>

          <div className="flex flex-wrap items-center gap-2 border-t border-[#242430] pt-4">
            <Button
              size="sm"
              disabled={busyAction !== null}
              onClick={() => onAction('togglePause')}
            >
              {player.isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              {player.isPaused ? 'Resume' : 'Pause'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => onAction('skip')}
            >
              <SkipForward className="h-4 w-4" />
              Skip
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => onAction('loop', nextLoop)}
            >
              <Repeat className="h-4 w-4" />
              Loop: {player.loopMode}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => onAction('shuffle')}
            >
              <Shuffle className="h-4 w-4" />
              Shuffle
            </Button>
            <Button
              size="sm"
              variant={player.autoplay ? 'default' : 'secondary'}
              disabled={busyAction !== null}
              onClick={() => onAction('autoplay')}
            >
              <Sparkles className="h-4 w-4" />
              Autoplay: {player.autoplay ? 'On' : 'Off'}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busyAction !== null}
              onClick={() => onAction('stop')}
            >
              <Square className="h-4 w-4" />
              Stop
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#242430] pt-4">
            <Volume2 className="h-4 w-4 text-[#A1A1B3]" aria-hidden="true" />
            <span className="font-mono text-xs text-[#A1A1B3] tabular-nums">
              Volume: {player.volume}%
            </span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#1F1D29]" aria-hidden="true">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]"
                initial={false}
                animate={{ width: `${Math.max(0, Math.min(100, player.volume))}%` }}
                transition={{ duration: 0.25, ease: EASE_SMOOTH }}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[25, 50, 75, 100].map((v) => (
                <Button
                  key={v}
                  size="sm"
                  variant={player.volume === v ? 'default' : 'outline'}
                  disabled={busyAction !== null}
                  onClick={() => onAction('volume', v)}
                  className="font-mono text-xs"
                >
                  {v}%
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Upcoming Queue</CardTitle>
          <span className="font-mono text-xs text-[#717182] tabular-nums">
            {player.queueCount} queued
          </span>
        </CardHeader>
        <CardContent className="p-0">
          {player.queuePreview.length === 0 ? (
            <p className="p-5 text-sm text-[#717182]">Queue is currently empty.</p>
          ) : (
            <div className="divide-y divide-[#242430]">
              <AnimatePresence initial={false}>
                {player.queuePreview.map((track, idx) => (
                  <motion.div
                    key={`${track.title}:${idx}`}
                    layout
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 8 }}
                    transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                    className="flex items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-mono text-xs text-[#717182] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[#F4F4F6]">{track.title}</div>
                        <div className="truncate text-xs text-[#717182]">{track.author}</div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[#A1A1B3] tabular-nums">
                      {formatDuration(track.duration)}
                    </span>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
