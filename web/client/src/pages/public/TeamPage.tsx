import { useCallback, useEffect, useState } from 'react';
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

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Badge variant="accent">Operations Team</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Swarika Team
        </h1>
        <p className="text-sm text-[#A1A1B3]">
          Verified owners and staff members from the live team directory.
        </p>
      </div>

      {loading ? (
        <StateLoading label="Loading team directory..." />
      ) : error ? (
        <StateError title="Unable to load team" message={error} onRetry={() => void loadTeam()} />
      ) : team.length === 0 ? (
        <StateEmpty title="No team members listed" description="Team roster is currently empty." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {team.map((member) => (
            <Card key={member.id}>
              <CardContent className="flex items-center gap-4 p-5">
                {member.avatar ? (
                  <img
                    src={member.avatar}
                    alt={member.displayName || member.globalName || member.username || member.id}
                    className="h-12 w-12 rounded-full border border-[#242430] object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#242430] bg-[#181820] font-mono text-xs text-[#A1A1B3]">
                    SW
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate font-display text-base font-medium text-[#F4F4F6]">
                    {member.displayName || member.globalName || member.username || member.id}
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <Badge variant="default">{member.role || member.title || 'Team'}</Badge>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
