import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Shield, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';

interface TeamMember {
  id: string;
  username?: string;
  globalName?: string;
  displayName?: string;
  avatar?: string | null;
  role?: string;
  title?: string;
  badge?: string;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export default function TeamPage() {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ team?: TeamMember[] }>('/api/team');
      setTeam(Array.isArray(res.team) ? res.team : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const isOwnerRole = (m: TeamMember) => {
    const label = `${m.role || ''} ${m.title || ''} ${m.badge || ''}`.toLowerCase();
    return label.includes('owner') || label.includes('founder') || label.includes('lead');
  };

  const leadership = team.filter(isOwnerRole);
  const operations = team.filter((m) => !isOwnerRole(m));

  const renderMemberCard = (member: TeamMember, featured: boolean, index: number) => {
    const name = member.displayName || member.globalName || member.username || member.id;
    return (
      <motion.div
        key={member.id}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: index * 0.05, ease: EASE }}
        whileHover={{ y: -2 }}
      >
        <Card
          className={`h-full transition-colors ${
            featured
              ? 'border-[#EC4899]/40 bg-[#121117] hover:border-[#EC4899]/70'
              : 'border-[#26232F] bg-[#121117] hover:border-[#3A3548]'
          }`}
        >
          <CardContent className="flex items-center gap-4 p-5">
            {member.avatar ? (
              <img
                src={member.avatar}
                alt={name}
                className={`h-14 w-14 shrink-0 rounded-full object-cover border-2 ${
                  featured ? 'border-[#EC4899]/70' : 'border-[#8B5CF6]/40'
                }`}
              />
            ) : (
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 bg-[#1A1720] font-mono text-xs text-[#F4F4F6] ${
                  featured ? 'border-[#EC4899]/70' : 'border-[#26232F]'
                }`}
              >
                {name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate font-display text-base font-semibold text-[#F4F4F6]">
                {name}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Badge variant={featured ? 'accent' : 'default'}>
                  {member.role || member.title || 'Team'}
                </Badge>
                {member.badge ? (
                  <span className="font-mono text-[11px] text-[#717182]">{member.badge}</span>
                ) : null}
              </div>
              <div className="mt-1.5 truncate font-mono text-[11px] text-[#717182]">
                {member.id}
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    );
  };

  return (
    <div className="space-y-12">
      <div className="mx-auto max-w-3xl space-y-3 text-center">
        <Badge variant="accent" className="rounded-full">Operations &amp; Engineering</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-5xl">
          The Team Behind Swarika
        </h1>
        <p className="text-sm leading-relaxed text-[#A1A1B3] sm:text-base">
          Verified owners, developers, and staff members loaded directly from Swarika&apos;s live
          team directory.
        </p>
      </div>

      {loading ? (
        <StateLoading label="Loading live team directory..." />
      ) : error ? (
        <StateError title="Unable to load team" message={error} onRetry={() => void loadTeam()} />
      ) : team.length === 0 ? (
        <StateEmpty title="No team members listed" description="Team roster is currently empty." />
      ) : (
        <div className="space-y-10">
          {leadership.length > 0 ? (
            <section className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#26232F] pb-3">
                <Shield className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                  Core Ownership &amp; Engineering
                </h2>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {leadership.map((m, idx) => renderMemberCard(m, true, idx))}
              </div>
            </section>
          ) : null}

          {operations.length > 0 ? (
            <section className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#26232F] pb-3">
                <Users className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                  Staff &amp; Community Operations
                </h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {operations.map((m, idx) => renderMemberCard(m, false, idx))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
