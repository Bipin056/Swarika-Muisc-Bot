import { ExternalLink, Lock, Check } from 'lucide-react';
import { useAuth, type GuildSummary } from '@/context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StateEmpty, StatusBadge } from '@/components/domain/StateViews';

export default function ServersTab({
  selectedGuildId,
  onSelectGuild,
  onOpenConfig,
}: {
  selectedGuildId: string | null;
  onSelectGuild: (guildId: string) => void;
  onOpenConfig: () => void;
}) {
  const { guilds } = useAuth();

  if (guilds.length === 0) {
    return (
      <StateEmpty
        title="No Discord servers found"
        description="Join or create a Discord server and re-authenticate if your guild list looks outdated."
        action={
          <Button asChild>
            <a href="/auth/discord">Refresh Discord Guilds</a>
          </Button>
        }
      />
    );
  }

  // Sort manageable + bot-installed servers first
  const sorted = [...guilds].sort((a, b) => {
    const score = (g: GuildSummary) => (g.canManage ? 2 : 0) + (g.isBotInGuild ? 1 : 0);
    return score(b) - score(a);
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242430] pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">My Servers</h2>
        <p className="mt-1 text-sm text-[#A1A1B3]">
          Select a server where you hold <code className="text-[#F4F4F6]">Manage Server</code> or{' '}
          <code className="text-[#F4F4F6]">Administrator</code> permission to configure Swarika.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {sorted.map((guild) => {
          const isSelected = guild.id === selectedGuildId;
          return (
            <Card
              key={guild.id}
              className={isSelected ? 'border-[#8B5CF6]/70 bg-[#181820]/70' : undefined}
            >
              <CardContent className="flex flex-col justify-between gap-4 p-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-base font-semibold text-[#F4F4F6]" title={guild.name}>
                        {guild.name}
                      </h3>
                      <p className="font-mono text-xs text-[#717182]">{guild.id}</p>
                    </div>
                    {guild.hasPremium ? <Badge variant="accent">Premium</Badge> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <StatusBadge
                      status={guild.isBotInGuild ? (guild.isPlaying ? 'live' : 'operational') : 'idle'}
                      label={
                        guild.isBotInGuild
                          ? guild.isPlaying
                            ? 'Playing Audio'
                            : 'Bot Installed'
                          : 'Bot Not Installed'
                      }
                    />
                    {guild.canManage ? (
                      <Badge variant="default">Manager Access</Badge>
                    ) : (
                      <Badge variant="warn">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        No Manage Perms
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#242430] pt-3">
                  {guild.canManage ? (
                    <Button
                      size="sm"
                      variant={isSelected ? 'default' : 'secondary'}
                      onClick={() => {
                        onSelectGuild(guild.id);
                        if (!isSelected) return;
                        onOpenConfig();
                      }}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Selected — Configure
                        </>
                      ) : (
                        'Select Server'
                      )}
                    </Button>
                  ) : (
                    <span className="text-xs text-[#717182]">
                      Requires Manage Server or Administrator role in Discord.
                    </span>
                  )}

                  {!guild.isBotInGuild ? (
                    <Button size="sm" variant="outline" asChild>
                      <a href="/invite" target="_blank" rel="noopener noreferrer">
                        Invite Swarika
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
