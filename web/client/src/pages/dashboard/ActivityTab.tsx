import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';

interface MusicProfileResponse {
  stats: {
    totalPlays: number;
    totalCompletions: number;
    totalSkips: number;
    likedCount: number;
  };
  topArtists: Array<{ name: string; score: number }>;
  recentHistory: Array<{ title?: string; author?: string; playedAt?: number }>;
}

interface OrderRecord {
  id?: string;
  productId?: string;
  status?: string;
  amount?: number;
  createdAt?: number;
}

interface TicketRecord {
  id: string;
  subject: string;
  status: string;
  type: string;
  createdAt?: number;
}

export default function ActivityTab() {
  const [profile, setProfile] = useState<MusicProfileResponse | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, o, t] = await Promise.all([
        apiFetch<MusicProfileResponse>('/api/me/music-profile'),
        apiFetch<OrderRecord[]>('/api/orders'),
        apiFetch<TicketRecord[]>('/api/tickets'),
      ]);
      setProfile(p);
      setOrders(Array.isArray(o) ? o : []);
      setTickets(Array.isArray(t) ? t : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load activity.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({ type: 'support', subject: subject.trim(), message: message.trim() }),
      });
      setSubject('');
      setMessage('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <StateLoading label="Loading activity and tickets..." />;
  if (error) return <StateError title="Unable to load activity" message={error} onRetry={() => void loadAll()} />;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242430] pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Activity &amp; Support</h2>
        <p className="mt-1 text-sm text-[#A1A1B3]">
          Your Autoplay 3.0 listening history, order records, and support tickets.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Tracks</CardTitle>
          </CardHeader>
          <CardContent>
            {profile?.recentHistory?.length ? (
              <div className="divide-y divide-[#242430]">
                {profile.recentHistory.slice(0, 6).map((h, i) => (
                  <div key={`${h.title || 't'}:${i}`} className="py-2.5 text-sm">
                    <div className="truncate font-medium text-[#F4F4F6]">{h.title || 'Unknown Track'}</div>
                    <div className="truncate text-xs text-[#717182]">{h.author || 'Unknown Artist'}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#717182]">No listening history recorded yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top Artists (Autoplay 3.0)</CardTitle>
          </CardHeader>
          <CardContent>
            {profile?.topArtists?.length ? (
              <div className="flex flex-wrap gap-2">
                {profile.topArtists.map((a) => (
                  <Badge key={a.name} variant="default">
                    {a.name} <span className="font-mono text-[#717182]">({a.score})</span>
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#717182]">Play tracks in Discord to build your taste profile.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Support Tickets ({tickets.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={(e) => void handleCreateTicket(e)} className="grid gap-3 sm:grid-cols-3">
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ticket subject"
              required
            />
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe your question or issue"
              required
            />
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Open Ticket'}
            </Button>
          </form>

          {tickets.length === 0 ? (
            <StateEmpty
              title="No support tickets"
              description="Open a ticket above or reach out in the Official Support Server."
            />
          ) : (
            <div className="divide-y divide-[#242430] rounded-md border border-[#242430]">
              {tickets.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#F4F4F6]">{t.subject}</div>
                    <div className="font-mono text-xs text-[#717182]">{t.id}</div>
                  </div>
                  <Badge variant="default">{t.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {orders.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Order Records ({orders.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-[#242430] p-0">
            {orders.map((o, idx) => (
              <div key={o.id || idx} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-mono text-xs text-[#F4F4F6]">{o.productId || o.id}</span>
                <Badge variant="default">{o.status || 'recorded'}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
