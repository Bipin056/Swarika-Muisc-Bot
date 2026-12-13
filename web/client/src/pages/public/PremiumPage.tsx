import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';

interface ProductRecord {
  id: string;
  name: string;
  type: string;
  duration: string;
  price: number;
  currency: string;
  description: string;
  features?: string[];
  active?: boolean;
  displayOrder?: number;
}

export default function PremiumPage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<Record<string, ProductRecord>>('/api/products');
      const list = Object.values(data || {})
        .filter((p) => p && p.active !== false)
        .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
      setProducts(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-3">
        <Badge variant="accent">Swarika Premium</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Transparent plans for servers and individual listeners
        </h1>
        <p className="text-base text-[#A1A1B3]">
          All plans shown below are loaded directly from Swarika&apos;s active product catalog.
          Upgrades and promo redemptions are fulfilled through our Official Support Server.
        </p>
      </div>

      {loading ? (
        <StateLoading label="Loading active Premium plans..." />
      ) : error ? (
        <StateError title="Unable to load plans" message={error} onRetry={() => void loadProducts()} />
      ) : products.length === 0 ? (
        <StateEmpty
          title="No active plans available"
          description="Check back later or join the Official Support Server for current entitlement options."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <Card key={product.id} className="flex flex-col justify-between">
              <div>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={product.type === 'SERVER_PREMIUM' ? 'accent' : 'default'}>
                      {product.type === 'SERVER_PREMIUM' ? 'Server Plan' : 'User Plan'}
                    </Badge>
                    <span className="font-mono text-xs text-[#717182]">{product.duration}</span>
                  </div>
                  <CardTitle className="pt-2 font-display text-lg">{product.name}</CardTitle>
                  <CardDescription>{product.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="font-display text-3xl font-semibold text-[#F4F4F6] tabular-nums">
                    ${Number(product.price).toFixed(2)}{' '}
                    <span className="font-mono text-xs font-normal text-[#717182]">
                      {product.currency || 'USD'}
                    </span>
                  </div>
                  <ul className="space-y-2 text-sm text-[#A1A1B3]">
                    {(product.features || []).map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </div>
              <div className="border-t border-[#242430] p-5">
                <Button className="w-full" variant="secondary" asChild>
                  <a href="https://discord.gg/HmF4ysfae4" target="_blank" rel="noopener noreferrer">
                    Request in Support Server
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
