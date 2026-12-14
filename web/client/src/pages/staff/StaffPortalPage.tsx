import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { EASE_SMOOTH, tabContentVariants } from '@/lib/motion';
import { DashboardShell, type ShellNavItem } from '@/components/layout/DashboardShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StateEmpty, StateError, StateLoading, StatusBadge } from '@/components/domain/StateViews';

interface StaffSession {
  isOwner: boolean;
  preset: string;
  groups: string[];
}

interface StaffOverview {
  health: {
    ready: boolean;
    pingMs: number;
    uptimeSec: number;
    memoryRssMb: number;
    lavalinkState: string;
    lavalinkReady: boolean;
  };
  counts: {
    servers: number;
    users: number;
    activePlayers: number;
    noprefixUsers: number;
    blacklistedUsers: number;
    blacklistedServers: number;
  };
  recentErrors: Array<{ ts?: number; source?: string; message?: string }>;
  auditLogs: Array<{ ts?: number; action?: string; actor?: string; details?: string }>;
}

interface NoPrefixGrant {
  userId: string;
  duration?: string;
  grantedBy?: string;
  expiresAt?: number | null;
}

const NAV_ITEMS: ShellNavItem[] = [
  { id: 'overview', label: 'Staff Overview' },
  { id: 'noprefix', label: 'No-Prefix Grants' },
  { id: 'blacklist', label: 'Blacklist' },
  { id: 'users', label: 'User Lookup' },
  { id: 'guilds', label: 'Servers' },
  { id: 'players', label: 'Active Players' },
  { id: 'logs', label: 'Audit & Error Logs' },
];

export default function StaffPortalPage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [session, setSession] = useState<StaffSession | null>(null);
  const [overview, setOverview] = useState<StaffOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Tool states
  const [npSearch, setNpSearch] = useState('');
  const [npList, setNpList] = useState<NoPrefixGrant[]>([]);
  const [npUserId, setNpUserId] = useState('');
  const [npDuration, setNpDuration] = useState('lifetime');

  const [blUsers, setBlUsers] = useState<Array<{ id: string; reason?: string }>>([]);
  const [blServers, setBlServers] = useState<Array<{ id: string; reason?: string }>>([]);
  const [blType, setBlType] = useState<'user' | 'server'>('user');
  const [blTargetId, setBlTargetId] = useState('');
  const [blReason, setBlReason] = useState('');

  const [lookupUid, setLookupUid] = useState('');
  const [lookupResult, setLookupResult] = useState<{
    user: { id: string; username?: string; globalName?: string };
    noPrefix: boolean;
    staffLevel: string;
    totalPlays: number;
    badges: string[];
  } | null>(null);

  const [guildsList, setGuildsList] = useState<Array<{ id: string; name: string; memberCount: number; isPlaying: boolean }>>([]);
  const [playersList, setPlayersList] = useState<Array<{ guildId: string; guildName: string; track: string; queueCount: number }>>([]);
  const [logsData, setLogsData] = useState<{
    auditLogs: Array<{ action?: string; actor?: string; details?: string }>;
    errorLogs: Array<{ source?: string; message?: string }>;
  } | null>(null);

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sess, ov] = await Promise.all([
        apiFetch<StaffSession>('/api/staff/session'),
        apiFetch<StaffOverview>('/api/staff/overview'),
      ]);
      setSession(sess);
      setOverview(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff portal.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  const hasGroup = (g: string) => Boolean(session?.isOwner || session?.groups?.includes(g));

  const loadTab = useCallback(async (tab: string) => {
    setNotice(null);
    try {
      if (tab === 'noprefix') {
        const res = await apiFetch<{ items: NoPrefixGrant[] }>(`/api/staff/noprefix?search=${encodeURIComponent(npSearch)}`);
        setNpList(res.items || []);
      } else if (tab === 'blacklist') {
        const res = await apiFetch<{ users: Array<{ id: string; reason?: string }>; servers: Array<{ id: string; reason?: string }> }>('/api/staff/blacklist');
        setBlUsers(res.users || []);
        setBlServers(res.servers || []);
      } else if (tab === 'guilds') {
        const res = await apiFetch<{ items: Array<{ id: string; name: string; memberCount: number; isPlaying: boolean }> }>('/api/staff/guilds');
        setGuildsList(res.items || []);
      } else if (tab === 'players') {
        const res = await apiFetch<{ players: Array<{ guildId: string; guildName: string; track: string; queueCount: number }> }>('/api/staff/players');
        setPlayersList(res.players || []);
      } else if (tab === 'logs') {
        const res = await apiFetch<{
          auditLogs: Array<{ action?: string; actor?: string; details?: string }>;
          errorLogs: Array<{ source?: string; message?: string }>;
        }>('/api/staff/logs');
        setLogsData(res);
      }
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Permission denied or request failed.' });
    }
  }, [npSearch]);

  useEffect(() => {
    if (activeTab !== 'overview' && activeTab !== 'users') {
      void loadTab(activeTab);
    }
  }, [activeTab, loadTab]);

  const handleNpAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch('/api/staff/noprefix/add', {
        method: 'POST',
        body: JSON.stringify({ userId: npUserId.trim(), duration: npDuration.trim() || 'lifetime' }),
      });
      setNpUserId('');
      setNotice({ type: 'ok', msg: 'No-Prefix grant added.' });
      await loadTab('noprefix');
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to grant No-Prefix.' });
    }
  };

  const handleNpRevoke = async (userId: string) => {
    setNotice(null);
    try {
      await apiFetch('/api/staff/noprefix/revoke', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setNotice({ type: 'ok', msg: `Revoked No-Prefix from ${userId}.` });
      await loadTab('noprefix');
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to revoke.' });
    }
  };

  const handleBlAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiFetch('/api/staff/blacklist/add', {
        method: 'POST',
        body: JSON.stringify({ type: blType, targetId: blTargetId.trim(), reason: blReason.trim() || 'Staff action' }),
      });
      setBlTargetId('');
      setBlReason('');
      setNotice({ type: 'ok', msg: 'Blacklist entry added.' });
      await loadTab('blacklist');
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to blacklist.' });
    }
  };

  const handleUserLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiFetch<typeof lookupResult>(`/api/staff/users/${lookupUid.trim()}`);
      setLookupResult(res);
    } catch (err) {
      setLookupResult(null);
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'User lookup failed.' });
    }
  };

  const handleStopPlayer = async (guildId: string) => {
    setNotice(null);
    try {
      await apiFetch(`/api/staff/players/${guildId}/stop`, { method: 'POST' });
      setNotice({ type: 'ok', msg: `Stopped player in ${guildId}.` });
      await loadTab('players');
    } catch (err) {
      setNotice({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to stop player.' });
    }
  };

  return (
    <DashboardShell
      title="Staff Portal"
      subtitle={session ? `Preset: ${session.preset}` : 'Team Operations'}
      navItems={NAV_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#242430] pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Staff Operations</h2>
            <p className="mt-1 text-sm text-[#A1A1B3]">
              Scoped to <code className="text-[#F4F4F6]">/api/staff/*</code> permissions ({session?.groups?.join(', ') || session?.preset || 'team'}).
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadBase()}>
            <RefreshCw className="h-3.5 w-3.5" />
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

        {loading && !overview ? (
          <StateLoading label="Loading staff overview..." />
        ) : error ? (
          <StateError title="Staff Portal Error" message={error} onRetry={() => void loadBase()} />
        ) : activeTab === 'overview' && overview ? (
          <motion.div variants={tabContentVariants} initial="initial" animate="animate" className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="p-5">
                  <div className="text-xs text-[#717182]">Bot &amp; Audio</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <StatusBadge status={overview.health.ready ? 'operational' : 'offline'} label={overview.health.ready ? 'Bot Ready' : 'Offline'} />
                    <StatusBadge status={overview.health.lavalinkReady ? 'live' : 'degraded'} label={overview.health.lavalinkState} />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="text-xs text-[#717182]">Servers &amp; Players</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                    {overview.counts.servers}
                  </div>
                  <div className="text-xs text-[#A1A1B3]">{overview.counts.activePlayers} active players</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="text-xs text-[#717182]">No-Prefix Grants</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                    {overview.counts.noprefixUsers}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <div className="text-xs text-[#717182]">Blacklisted</div>
                  <div className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                    {overview.counts.blacklistedUsers + overview.counts.blacklistedServers}
                  </div>
                  <div className="text-xs text-[#A1A1B3]">
                    {overview.counts.blacklistedUsers} users • {overview.counts.blacklistedServers} servers
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Team Audit Activity</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-[#242430] p-0">
                {overview.auditLogs.length === 0 ? (
                  <p className="p-5 text-sm text-[#717182]">No recent audit logs.</p>
                ) : (
                  overview.auditLogs.slice(0, 10).map((log, idx) => (
                    <div key={idx} className="flex flex-col justify-between gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center">
                      <span className="font-mono text-xs text-[#F4F4F6]">{log.action}</span>
                      <span className="truncate text-xs text-[#A1A1B3]">{log.details}</span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </motion.div>
        ) : activeTab === 'noprefix' ? (
          !hasGroup('np_manage') ? (
            <StateError title="Permission Required" message="Your staff role does not include np_manage." />
          ) : (
            <div className="space-y-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Grant No-Prefix</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void handleNpAdd(e)} className="grid gap-3 sm:grid-cols-3">
                    <Input value={npUserId} onChange={(e) => setNpUserId(e.target.value)} placeholder="Discord User ID" required />
                    <Input value={npDuration} onChange={(e) => setNpDuration(e.target.value)} placeholder="Duration (e.g. 30d, lifetime)" />
                    <Button type="submit">Grant No-Prefix</Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle className="text-base">Active Grants ({npList.length})</CardTitle>
                  <Input
                    value={npSearch}
                    onChange={(e) => setNpSearch(e.target.value)}
                    placeholder="Filter ID..."
                    className="max-w-xs"
                  />
                </CardHeader>
                <CardContent className="divide-y divide-[#242430] p-0">
                  {npList.length === 0 ? (
                    <p className="p-5 text-sm text-[#717182]">No matching grants.</p>
                  ) : (
                    npList.map((g) => (
                      <div key={g.userId} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div>
                          <div className="font-mono text-sm text-[#F4F4F6]">{g.userId}</div>
                          <div className="text-xs text-[#717182]">
                            {g.expiresAt ? `Expires ${new Date(g.expiresAt).toLocaleDateString()}` : 'Lifetime'}
                          </div>
                        </div>
                        <Button size="sm" variant="destructive" onClick={() => void handleNpRevoke(g.userId)}>
                          Revoke
                        </Button>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )
        ) : activeTab === 'blacklist' ? (
          !hasGroup('blacklist_manage') ? (
            <StateError title="Permission Required" message="Your staff role does not include blacklist_manage." />
          ) : (
            <div className="space-y-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Add Blacklist Entry</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void handleBlAdd(e)} className="grid gap-3 sm:grid-cols-4">
                    <div className="flex gap-2">
                      <Button type="button" variant={blType === 'user' ? 'default' : 'outline'} size="sm" onClick={() => setBlType('user')}>User</Button>
                      <Button type="button" variant={blType === 'server' ? 'default' : 'outline'} size="sm" onClick={() => setBlType('server')}>Server</Button>
                    </div>
                    <Input value={blTargetId} onChange={(e) => setBlTargetId(e.target.value)} placeholder="Target Snowflake ID" required />
                    <Input value={blReason} onChange={(e) => setBlReason(e.target.value)} placeholder="Reason" />
                    <Button type="submit" variant="destructive">Blacklist</Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Entries ({blUsers.length} users, {blServers.length} servers)</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {blUsers.length === 0 && blServers.length === 0 ? (
                    <StateEmpty title="Blacklist is empty" description="No users or servers are currently blacklisted." />
                  ) : (
                    [...blUsers.map((u) => ({ ...u, kind: 'user' })), ...blServers.map((s) => ({ ...s, kind: 'server' }))].map((item) => (
                      <div key={`${item.kind}:${item.id}`} className="flex items-center justify-between border-b border-[#242430] py-2">
                        <div>
                          <Badge variant="default" className="mr-2">{item.kind}</Badge>
                          <span className="font-mono text-[#F4F4F6]">{item.id}</span>
                          <span className="ml-2 text-xs text-[#717182]">{item.reason}</span>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )
        ) : activeTab === 'users' ? (
          !hasGroup('user_tools') ? (
            <StateError title="Permission Required" message="Your staff role does not include user_tools." />
          ) : (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleUserLookup(e)} className="flex gap-3">
                <Input value={lookupUid} onChange={(e) => setLookupUid(e.target.value)} placeholder="Discord User ID" required />
                <Button type="submit">Lookup User</Button>
              </form>
              {lookupResult ? (
                <Card>
                  <CardContent className="space-y-2 p-5 text-sm">
                    <div className="font-display text-base font-semibold text-[#F4F4F6]">
                      {lookupResult.user.globalName || lookupResult.user.username || lookupResult.user.id}
                    </div>
                    <div className="text-xs text-[#A1A1B3]">
                      Staff Level: <Badge variant="default">{lookupResult.staffLevel}</Badge> • No-Prefix:{' '}
                      <Badge variant={lookupResult.noPrefix ? 'live' : 'default'}>{lookupResult.noPrefix ? 'Yes' : 'No'}</Badge> • Plays: {lookupResult.totalPlays}
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )
        ) : activeTab === 'guilds' ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Connected Servers ({guildsList.length})</CardTitle></CardHeader>
            <CardContent className="divide-y divide-[#242430] p-0">
              {guildsList.slice(0, 25).map((g) => (
                <div key={g.id} className="flex items-center justify-between px-5 py-3 text-sm">
                  <div>
                    <div className="font-medium text-[#F4F4F6]">{g.name}</div>
                    <div className="font-mono text-xs text-[#717182]">{g.id} • {g.memberCount} members</div>
                  </div>
                  <StatusBadge status={g.isPlaying ? 'live' : 'idle'} label={g.isPlaying ? 'Playing' : 'Idle'} />
                </div>
              ))}
            </CardContent>
          </Card>
        ) : activeTab === 'players' ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Active Players ({playersList.length})</CardTitle></CardHeader>
            <CardContent className="divide-y divide-[#242430] p-0">
              {playersList.length === 0 ? (
                <p className="p-5 text-sm text-[#717182]">No active players right now.</p>
              ) : (
                playersList.map((p) => (
                  <div key={p.guildId} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#F4F4F6]">{p.guildName}</div>
                      <div className="truncate text-xs text-[#717182]">{p.track} ({p.queueCount} queued)</div>
                    </div>
                    <Button size="sm" variant="destructive" onClick={() => void handleStopPlayer(p.guildId)}>Force Stop</Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader><CardTitle className="text-base">Recent Error &amp; Audit Logs</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-xs">
              {(logsData?.errorLogs || []).slice(0, 15).map((err, i) => (
                <div key={i} className="rounded border border-[#EF4444]/30 bg-[#EF4444]/5 p-2.5 font-mono text-[#FCA5A5]">
                  [{err.source || 'runtime'}] {err.message}
                </div>
              ))}
              {(logsData?.errorLogs || []).length === 0 ? (
                <p className="text-sm text-[#717182]">No recent runtime errors logged.</p>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
