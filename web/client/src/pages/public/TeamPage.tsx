import { useCallback, useEffect, useState } from 'react';
import { Code2, Crown, RefreshCw, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AudioEqualizer } from '@/components/domain/AudioEqualizer';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';
import { TeamMemberCard, type TeamMemberRecord } from '@/components/domain/TeamMemberCard';

export default function TeamPage() {
  const [team, setTeam] = useState<TeamMemberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTeam = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ team?: TeamMemberRecord[] }>('/api/team');
      setTeam(Array.isArray(res.team) ? res.team : []);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load team directory.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Fetch on mount + revalidate every 60s ONLY while tab is visible
  useEffect(() => {
    void loadTeam(false);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadTeam(true);
      }
    }, 60000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadTeam(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [loadTeam]);

  const founders = team.filter(
    (m) => m.category === 'founder' || (m.role || '').toLowerCase().includes('founder')
  );
  const engineering = team.filter(
    (m) =>
      !founders.includes(m) &&
      (m.category === 'engineering' || (m.role || '').toLowerCase().includes('developer'))
  );
  const operations = team.filter((m) => !founders.includes(m) && !engineering.includes(m));

  return (
    <div className="space-y-14">
      {/* A. Team Introduction */}
      <section className="mx-auto max-w-3xl space-y-4 text-center">
        <div className="flex items-center justify-center gap-3">
          <Badge variant="accent" className="rounded-full">
            Verified Discord Directory
          </Badge>
          <AudioEqualizer active />
        </div>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-5xl">
          The Team Behind Swarika
        </h1>
        <p className="text-sm leading-relaxed text-[#A1A1B3] sm:text-base">
          Real Discord identities, avatars, and responsibilities resolved live from Swarika&apos;s
          team directory.
        </p>
        <div className="pt-1">
          <Button variant="secondary" size="sm" className="rounded-full" onClick={() => void loadTeam(false)} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Profiles
          </Button>
        </div>
      </section>

      {loading && team.length === 0 ? (
        <StateLoading label="Resolving live Discord team profiles..." />
      ) : error ? (
        <StateError title="Unable to load team" message={error} onRetry={() => void loadTeam(false)} />
      ) : team.length === 0 ? (
        <StateEmpty title="No team members listed" description="Team roster is currently empty." />
      ) : (
        <div className="space-y-12">
          {/* B. Founder & Core Ownership */}
          {founders.length > 0 ? (
            <section className="space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#26232F] pb-3">
                <Crown className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                  Founder &amp; Core Ownership
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {founders.map((m, idx) => (
                  <TeamMemberCard key={m.discordId || m.name || idx} member={m} featured index={idx} />
                ))}
              </div>
            </section>
          ) : null}

          {/* C. Engineering & Development */}
          {engineering.length > 0 ? (
            <section className="space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#26232F] pb-3">
                <Code2 className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                  Engineering &amp; Development
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {engineering.map((m, idx) => (
                  <TeamMemberCard key={m.discordId || m.name || idx} member={m} index={idx} />
                ))}
              </div>
            </section>
          ) : null}

          {/* D. Staff & Community Operations */}
          {operations.length > 0 ? (
            <section className="space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#26232F] pb-3">
                <Users className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                  Staff &amp; Community Operations
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {operations.map((m, idx) => (
                  <TeamMemberCard key={m.discordId || m.name || idx} member={m} index={idx} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
