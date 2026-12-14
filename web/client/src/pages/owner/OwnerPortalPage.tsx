import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { EASE_SMOOTH, fadeUpItem, staggerContainer } from '@/lib/motion';
import { DashboardShell, type ShellNavItem } from '@/components/layout/DashboardShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StateEmpty, StateError, StateLoading, StatusBadge } from '@/components/domain/StateViews';

interface OwnerTelemetry {
  bot: {
    ready: boolean;
    tag: string | null;
    pingMs: number;
    guildsCount: number;
    usersCount: number;
    activePlayersCount: number;
    shardCount: number;
    uptimeSec: number;
    memoryRssMb: number;
  };
  lavalink: {
    configured: boolean;
    initialized: boolean;
    ready: boolean;
    state: string;
    nodeCount: number;
    nodeName: string | null;
    nodeState: string;
    nodes: Array<{
      name: string;
      state: number | string | null;
      latencyMs: number | null;
      health: { ok?: boolean; statusCode?: number; reason?: string; latencyMs?: number } | null;
      stats: { players?: number; playingPlayers?: number; cpu?: { lavalinkLoad?: number }; memory?: { used?: number } } | null;
    }>;
  };
  logs: {
    auditLogs: Array<{ ts?: number; action?: string; actor?: string; details?: string }>;
    errorLogs: Array<{ ts?: number; source?: string; message?: string }>;
  };
  updatedAt: number;
}

interface OwnerAnalytics {
  activeGuilds: number;
  activeNoPrefixUsers: number;
  totalOrders: number;
  totalRevenue: number;
  products: Record<string, { id: string; name: string; type: string; duration: string; price: number; currency?: string }>;
  staff: Record<string, { userId: string; permissions?: string[]; active?: boolean }>;
  promoCodes: Record<string, { code: string; discountType: string; amount: number; currentUses?: number; maxUses?: number | null }>;
  auditLogs: Array<{ action?: string; actorId?: string; targetId?: string; timestamp?: number }>;
}

interface GuildLookupResult {
  guildId: string;
  isPremium: boolean;
  isBotInGuild: boolean;
  settings: { prefix: string; defaultVolume: number; defaultLoop: string; defaultAutoplay: boolean };
  dj: { djMode: boolean; twentyFourSeven: boolean };
  language: string;
  player: { isPlaying: boolean; queueCount: number } | null;
}

const NAV_ITEMS: ShellNavItem[] = [
  { id: 'bot', label: 'Bot Operations' },
  { id: 'audio', label: 'Audio Infrastructure' },
  { id: 'guilds', label: 'Guild Management' },
  { id: 'premium', label: 'Premium Management' },
  { id: 'monitoring', label: 'Monitoring' },
];

export default function OwnerPortalPage() {
  const [activeTab, setActiveTab] = useState('bot');
  const [telemetry, setTelemetry] = useState<OwnerTelemetry | null>(null);
  const [analytics, setAnalytics] = useState<OwnerAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Guild lookup
  const [guildQuery, setGuildQuery] = useState('');
  const [guildResult, setGuildResult] = useState<GuildLookupResult | null>(null);

  // Entitlement grant
  const [grantTargetId, setGrantTargetId] = useState('');
  const [grantType, setGrantType] = useState<'guild' | 'user'>('guild');
  const [grantDuration, setGrantDuration] = useState('30d');

  // Promo creation
  const [promoCode, setPromoCode] = useState('');
  const [promoAmount, setPromoAmount] = useState('20');

  const loadOwnerData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tel, ana] = await Promise.all([
        apiFetch<OwnerTelemetry>('/api/owner/telemetry'),
        apiFetch<OwnerAnalytics>('/api/owner/analytics'),
      ]);
      setTelemetry(tel);
      setAnalytics(ana);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load owner operations telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOwnerData();
  }, [loadOwnerData]);

  const handleGuildLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiFetch<GuildLookupResult>(`/api/guilds/${guildQuery.trim()}`);
      setGuildResult(res);
    } catch (err) {
      setGuildResult(null);
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Guild lookup failed.' });
    }
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiFetch<{ success?: boolean; message?: string }>('/api/owner/grant', {
        method: 'POST',
        body: JSON.stringify({ targetId: grantTargetId.trim(), type: grantType, duration: grantDuration.trim() }),
      });
      setGrantTargetId('');
      setNotice({ type: 'ok', msg: res.message || 'Entitlement granted.' });
      await loadOwnerData();
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to grant entitlement.' });
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiFetch<{ message?: string }>('/api/owner/promo', {
        method: 'POST',
        body: JSON.stringify({ code: promoCode.trim(), discountType: 'percentage', amount: Number(promoAmount) }),
      });
      setPromoCode('');
      setNotice({ type: 'ok', msg: res.message || 'Promo code created.' });
      await loadOwnerData();
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to create promo.' });
    }
  };

  return (
    <DashboardShell
      title="Owner Operations"
      subtitle="Primary Bot Owner Console"
      navItems={NAV_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#242430] pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Infrastructure &amp; Operations</h2>
            <p className="mt-1 text-sm text-[#A1A1B3]">
              Live runtime telemetry, Lavalink node diagnostics, and entitlement auditing.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadOwnerData()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        <AnimatePresence>
          {notice ? (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_SMOOTH }}
              className={`rounded-md border px-4 py-3 text-sm ${
                notice.type === 'ok'
                  ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
              }`}
            >
              {notice.msg}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {loading && !telemetry ? (
          <StateLoading label="Loading owner telemetry..." />
        ) : error ? (
          <StateError title="Owner Telemetry Error" message={error} onRetry={() => void loadOwnerData()} />
        ) : telemetry ? (
          activeTab === 'bot' ? (
            <motion.div
              variants={staggerContainer(0.05, 0.02)}
              initial="hidden"
              animate="visible"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Bot Connection</div>
                    <div className="mt-2">
                      <StatusBadge status={telemetry.bot.ready ? 'operational' : 'offline'} label={telemetry.bot.ready ? 'Connected' : 'Offline'} />
                    </div>
                    <div className="mt-2 font-mono text-xs text-[#A1A1B3]">Tag: {telemetry.bot.tag || 'N/A'}</div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Gateway Latency &amp; Shards</div>
                    <motion.div
                      key={telemetry.bot.pingMs}
                      initial={{ opacity: 0.5 }}
                      animate={{ opacity: 1 }}
                      className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      {telemetry.bot.pingMs >= 0 ? `${telemetry.bot.pingMs}ms` : 'N/A'}
                    </motion.div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1B3]">Shards: {telemetry.bot.shardCount}</div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Guilds &amp; Players</div>
                    <motion.div
                      key={telemetry.bot.guildsCount}
                      initial={{ opacity: 0.5 }}
                      animate={{ opacity: 1 }}
                      className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      {telemetry.bot.guildsCount.toLocaleString()}
                    </motion.div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1B3]">
                      Active Players: {telemetry.bot.activePlayersCount}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
              <motion.div variants={fadeUpItem}>
                <Card className="h-full transition-colors hover:border-[#8B5CF6]/40">
                  <CardContent className="p-5">
                    <div className="text-xs text-[#717182]">Process Uptime &amp; RSS</div>
                    <motion.div
                      key={telemetry.bot.uptimeSec}
                      initial={{ opacity: 0.5 }}
                      animate={{ opacity: 1 }}
                      className="mt-2 font-mono text-xl font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      {telemetry.bot.uptimeSec}s
                    </motion.div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1B3]">RSS: {telemetry.bot.memoryRssMb} MB</div>
                  </CardContent>
                </Card>
              </motion.div>
            </motion.div>
          ) : activeTab === 'audio' ? (
            <div className="space-y-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-base">Lavalink Cluster</CardTitle>
                  <StatusBadge status={telemetry.lavalink.ready ? 'operational' : 'degraded'} label={telemetry.lavalink.state} />
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="font-mono text-xs text-[#A1A1B3]">
                    Primary Node: {telemetry.lavalink.nodeName || 'None'} ({telemetry.lavalink.nodeState}) • Nodes: {telemetry.lavalink.nodeCount}
                  </div>
                  {telemetry.lavalink.nodes.length === 0 ? (
                    <StateEmpty title="No active Lavalink nodes" description="Lavalink is unavailable or running on fallback backend." />
                  ) : (
                    <div className="divide-y divide-[#242430] rounded-md border border-[#242430]">
                      {telemetry.lavalink.nodes.map((n) => (
                        <div key={n.name} className="flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center">
                          <div>
                            <div className="font-mono text-sm font-semibold text-[#F4F4F6]">{n.name}</div>
                            <div className="font-mono text-xs text-[#717182]">
                              Players: {n.stats?.playingPlayers ?? 0}/{n.stats?.players ?? 0} • Ping: {n.latencyMs ?? 'N/A'}ms
                            </div>
                          </div>
                          <StatusBadge status={n.health?.ok === false ? 'degraded' : 'operational'} label={n.health?.ok === false ? 'Degraded' : 'Healthy'} />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : activeTab === 'guilds' ? (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleGuildLookup(e)} className="flex gap-3">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#717182]" aria-hidden="true" />
                  <Input
                    value={guildQuery}
                    onChange={(e) => setGuildQuery(e.target.value)}
                    placeholder="Enter Discord Guild ID (15–22 digits)"
                    className="pl-9 font-mono"
                    required
                  />
                </div>
                <Button type="submit">Inspect Guild</Button>
              </form>
              {guildResult ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="font-mono text-base">Guild {guildResult.guildId}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>Installed: <Badge variant={guildResult.isBotInGuild ? 'live' : 'default'}>{guildResult.isBotInGuild ? 'Yes' : 'No'}</Badge></div>
                    <div>Premium: <Badge variant={guildResult.isPremium ? 'accent' : 'default'}>{guildResult.isPremium ? 'Active' : 'Free'}</Badge></div>
                    <div className="font-mono text-xs text-[#A1A1B3]">Prefix: {guildResult.settings.prefix} • Vol: {guildResult.settings.defaultVolume}%</div>
                    <div className="font-mono text-xs text-[#A1A1B3]">DJ Mode: {String(guildResult.dj.djMode)} • 24/7: {String(guildResult.dj.twentyFourSeven)}</div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : activeTab === 'premium' && analytics ? (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <Card><CardContent className="p-5"><div className="text-xs text-[#717182]">Active Server Premium</div><div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">{analytics.activeGuilds}</div></CardContent></Card>
                <Card><CardContent className="p-5"><div className="text-xs text-[#717182]">Active No-Prefix Users</div><div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">{analytics.activeNoPrefixUsers}</div></CardContent></Card>
                <Card><CardContent className="p-5"><div className="text-xs text-[#717182]">Completed Orders</div><div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">{analytics.totalOrders}</div></CardContent></Card>
              </div>

              <Card>
                <CardHeader><CardTitle className="text-base">Grant Entitlement</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void handleGrant(e)} className="grid gap-3 sm:grid-cols-4">
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant={grantType === 'guild' ? 'default' : 'outline'} onClick={() => setGrantType('guild')}>Guild</Button>
                      <Button type="button" size="sm" variant={grantType === 'user' ? 'default' : 'outline'} onClick={() => setGrantType('user')}>User</Button>
                    </div>
                    <Input value={grantTargetId} onChange={(e) => setGrantTargetId(e.target.value)} placeholder="Target Snowflake ID" required />
                    <Input value={grantDuration} onChange={(e) => setGrantDuration(e.target.value)} placeholder="Duration (30d, lifetime)" required />
                    <Button type="submit">Grant Entitlement</Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-base">Create Promo Code</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void handleCreatePromo(e)} className="grid gap-3 sm:grid-cols-3">
                    <Input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} placeholder="CODE20" required />
                    <Input type="number" min={1} max={100} value={promoAmount} onChange={(e) => setPromoAmount(e.target.value)} placeholder="Discount %" required />
                    <Button type="submit" variant="secondary">Create Promo</Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="space-y-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Runtime Error Logs ({telemetry.logs.errorLogs.length})</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {telemetry.logs.errorLogs.length === 0 ? (
                    <p className="text-sm text-[#717182]">No runtime errors recorded.</p>
                  ) : (
                    telemetry.logs.errorLogs.slice(0, 20).map((err, i) => (
                      <div key={i} className="rounded border border-[#EF4444]/30 bg-[#EF4444]/5 p-2.5 font-mono text-[#FCA5A5]">
                        [{err.source || 'bot'}] {err.message}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Audit Logs ({telemetry.logs.auditLogs.length})</CardTitle></CardHeader>
                <CardContent className="divide-y divide-[#242430] p-0">
                  {telemetry.logs.auditLogs.slice(0, 20).map((a, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs">
                      <span className="font-mono text-[#F4F4F6]">{a.action}</span>
                      <span className="truncate text-[#A1A1B3]">{a.details}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )
        ) : null}
      </div>
    </DashboardShell>
  );
}
