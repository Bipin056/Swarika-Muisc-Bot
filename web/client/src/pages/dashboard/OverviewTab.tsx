import { ShieldCheck, Sparkles, Server, PlayCircle } from 'lucide-react';
import { useAuth, type GuildSummary } from '@/context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/domain/StateViews';

export default function OverviewTab({
  selectedGuild,
  onNavigate,
}: {
  selectedGuild: GuildSummary | null;
  onNavigate: (tabId: string) => void;
}) {
  const { user, guilds, inSupportServer, individualNoPrefix, userStats } = useAuth();
  const manageableCount = guilds.filter((g) => g.canManage).length;
  const botPresentCount = guilds.filter((g) => g.isBotInGuild).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#242430] pb-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">
            Welcome back, {user?.globalName || user?.username}
          </h2>
          <p className="mt-1 text-sm text-[#A1A1B3]">
            Discord ID: <code className="font-mono text-xs text-[#F4F4F6]">{user?.id}</code>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={inSupportServer ? 'operational' : 'idle'}
            label={inSupportServer ? 'Support Server Member' : 'Not in Support Server'}
          />
          {individualNoPrefix?.active ? (
            <Badge variant="accent">No-Prefix Active</Badge>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-[#717182]">
              <span>Accessible Servers</span>
              <Server className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums">
              {guilds.length}
            </div>
            <div className="mt-1 text-xs text-[#A1A1B3]">
              {manageableCount} manageable • {botPresentCount} with Swarika
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-[#717182]">
              <span>Tracks Played</span>
              <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#F4F4F6] tabular-nums">
              {(userStats?.totalPlays ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-[#A1A1B3]">
              {userStats?.totalCompletions ?? 0} completions • {userStats?.likedCount ?? 0} liked
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-[#717182]">
              <span>No-Prefix Access</span>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="mt-2 font-display text-lg font-semibold text-[#F4F4F6]">
              {individualNoPrefix?.active ? 'Enabled' : 'Standard Prefix'}
            </div>
            <div className="mt-1 text-xs text-[#A1A1B3]">
              {individualNoPrefix?.expiresAt
                ? `Expires ${new Date(individualNoPrefix.expiresAt).toLocaleDateString()}`
                : individualNoPrefix?.active
                  ? 'Lifetime entitlement'
                  : 'Use server prefix'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-[#717182]">
              <span>Selected Server</span>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="mt-2 truncate font-display text-base font-semibold text-[#F4F4F6]">
              {selectedGuild ? selectedGuild.name : 'None selected'}
            </div>
            <div className="mt-1 text-xs text-[#A1A1B3]">
              {selectedGuild
                ? selectedGuild.canManage
                  ? 'Manager verified'
                  : 'Read-only access'
                : 'Choose a server in My Servers'}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Quick Actions</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => onNavigate('servers')}>
            Select Server
          </Button>
          <Button variant="secondary" onClick={() => onNavigate('config')} disabled={!selectedGuild?.canManage}>
            Configure Music
          </Button>
          <Button variant="secondary" onClick={() => onNavigate('playback')} disabled={!selectedGuild?.canManage}>
            Open Live Playback
          </Button>
          <Button variant="outline" onClick={() => onNavigate('activity')}>
            View Listening Activity
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
