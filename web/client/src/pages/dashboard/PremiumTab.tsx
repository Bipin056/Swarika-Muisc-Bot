import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth, type GuildSummary } from '@/context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StateEmpty, StateError, StateLoading, StatusBadge } from '@/components/domain/StateViews';

interface ProductItem {
  id: string;
  name: string;
  type: string;
  duration: string;
  price: number;
  currency: string;
  description: string;
  active?: boolean;
}

export default function PremiumTab({ selectedGuild }: { selectedGuild: GuildSummary | null }) {
  const { individualNoPrefix } = useAuth();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const map = await apiFetch<Record<string, ProductItem>>('/api/products');
      setProducts(Object.values(map || {}).filter((p) => p && p.active !== false));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Premium plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242430] pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Premium &amp; Entitlements</h2>
        <p className="mt-1 text-sm text-[#A1A1B3]">
          Verified entitlement status for your account and selected server.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Selected Server Entitlement</CardTitle>
            <CardDescription>{selectedGuild ? selectedGuild.name : 'No server selected'}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <StatusBadge
              status={selectedGuild?.hasPremium ? 'operational' : 'idle'}
              label={selectedGuild?.hasPremium ? 'Server Premium Active' : 'Standard Free Tier'}
            />
            <p className="text-xs text-[#A1A1B3]">
              Server Premium unlocks 24/7 persistence, Custom Bot Branding, and Server Owner No-Prefix.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Personal No-Prefix Entitlement</CardTitle>
            <CardDescription>Global Discord user privilege</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <StatusBadge
              status={individualNoPrefix?.active ? 'operational' : 'idle'}
              label={individualNoPrefix?.active ? 'No-Prefix Active' : 'Not Active'}
            />
            <p className="text-xs text-[#A1A1B3]">
              {individualNoPrefix?.expiresAt
                ? `Expires on ${new Date(individualNoPrefix.expiresAt).toLocaleDateString()}`
                : individualNoPrefix?.active
                  ? 'Active entitlement with no expiration.'
                  : 'Available through Official Support Server or staff grants.'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
            Available Plans &amp; Activation
          </CardTitle>
          <CardDescription>
            Automated web card billing is not enabled; all upgrades are activated through the Official Support Server.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <StateLoading label="Loading active Premium plans..." />
          ) : error ? (
            <StateError
              title="Unable to load Premium plans"
              message={error}
              onRetry={() => void loadProducts()}
            />
          ) : products.length === 0 ? (
            <StateEmpty
              title="No active plans listed"
              description="Join the Official Support Server for current entitlement availability."
            />
          ) : (
            <div className="divide-y divide-[#242430] rounded-md border border-[#242430] bg-[#0B0B0F]">
              {products.map((p) => (
                <div key={p.id} className="flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-sm font-medium text-[#F4F4F6]">{p.name}</div>
                    <div className="text-xs text-[#717182]">{p.description}</div>
                  </div>
                  <Badge variant="default" className="w-fit font-mono tabular-nums">
                    ${Number(p.price).toFixed(2)} {p.currency || 'USD'} / {p.duration}
                  </Badge>
                </div>
              ))}
            </div>
          )}

          <Button asChild>
            <a href="https://discord.gg/HmF4ysfae4" target="_blank" rel="noopener noreferrer">
              Upgrade via Support Server
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
