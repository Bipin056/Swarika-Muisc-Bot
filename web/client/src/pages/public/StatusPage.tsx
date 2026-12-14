import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StateError, StateLoading, StatusBadge } from '@/components/domain/StateViews';
import { EASE_SMOOTH, fadeUpItem, staggerContainer } from '@/lib/motion';

interface StatusResponse {
  bot: {
    status: string;
    ready: boolean;
    tag: string;
    pingMs: number;
    guilds: number;
    users: number;
    activePlayers: number;
    uptimeSec: number;
    memoryRssMb: number;
  };
  lavalink: {
    state: string;
    ready: boolean;
  };
  services: Array<{
    name: string;
    status: 'operational' | 'degraded' | 'offline';
    desc: string;
  }>;
  updatedAt: number;
}

function formatUptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

export default function StatusPage() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StatusResponse>('/api/status');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <Badge variant="accent">Live Telemetry</Badge>
          <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
            System Status
          </h1>
          <p className="text-sm text-[#A1A1B3]">
            Real-time health metrics reported directly by the Discord gateway, Lavalink, and Express API.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void loadStatus()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <AnimatePresence mode="wait">
        {loading && !data ? (
          <StateLoading key="status-loading" label="Fetching live runtime status..." />
        ) : error ? (
          <StateError key="status-error" title="Telemetry Unavailable" message={error} onRetry={() => void loadStatus()} />
        ) : data ? (
          <motion.div
            key="status-data"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25, ease: EASE_SMOOTH }}
            className="space-y-6"
          >
            <motion.div
              variants={staggerContainer(0.05, 0.02)}
              initial="hidden"
              animate="visible"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Discord Gateway</div>
                    <div className="mt-2">
                      <StatusBadge
                        status={data.bot.ready ? 'operational' : 'offline'}
                        label={data.bot.ready ? 'Operational' : 'Offline'}
                      />
                    </div>
                    <div className="mt-2 font-mono text-xs text-[#A1A1B3] tabular-nums">
                      Ping: {data.bot.pingMs >= 0 ? `${data.bot.pingMs}ms` : 'N/A'}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Lavalink Audio</div>
                    <div className="mt-2">
                      <StatusBadge
                        status={data.lavalink.ready ? 'operational' : 'degraded'}
                        label={data.lavalink.ready ? 'Node Ready' : data.lavalink.state}
                      />
                    </div>
                    <div className="mt-2 font-mono text-xs text-[#A1A1B3] tabular-nums">
                      Active Players: {data.bot.activePlayers}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Servers &amp; Reach</div>
                    <motion.div
                      key={data.bot.guilds}
                      initial={{ opacity: 0.4, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      {data.bot.guilds.toLocaleString()}
                    </motion.div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1B3] tabular-nums">
                      {data.bot.users.toLocaleString()} cached users
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Process Uptime &amp; RSS</div>
                    <motion.div
                      key={data.bot.uptimeSec}
                      initial={{ opacity: 0.5 }}
                      animate={{ opacity: 1 }}
                      className="mt-2 font-mono text-lg font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      {formatUptime(data.bot.uptimeSec)}
                    </motion.div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1B3] tabular-nums">
                      Memory: {data.bot.memoryRssMb} MB
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </motion.div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Component Health Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-[#242430] p-0">
                {data.services.map((svc, idx) => (
                  <motion.div
                    key={svc.name}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.04, ease: EASE_SMOOTH }}
                    className="flex flex-col justify-between gap-2 px-5 py-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="text-sm font-medium text-[#F4F4F6]">{svc.name}</div>
                      <div className="text-xs text-[#A1A1B3]">{svc.desc}</div>
                    </div>
                    <StatusBadge
                      status={svc.status}
                      label={svc.status === 'operational' ? 'Operational' : 'Degraded'}
                    />
                  </motion.div>
                ))}
              </CardContent>
            </Card>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
