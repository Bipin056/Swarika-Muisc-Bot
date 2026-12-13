import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Disc3, Headphones, Radio, ShieldCheck, Sliders, Terminal } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/domain/StateViews';

interface PublicStatusSummary {
  bot?: {
    status: string;
    ready: boolean;
    guilds: number;
    activePlayers: number;
    commandCount: number;
    languageCount: number;
    pingMs: number;
  };
  lavalink?: {
    state: string;
    ready: boolean;
  };
}

export default function HomePage() {
  const [status, setStatus] = useState<PublicStatusSummary | null>(null);

  useEffect(() => {
    let mounted = true;
    apiFetch<PublicStatusSummary>('/api/status')
      .then((res) => {
        if (mounted) setStatus(res);
      })
      .catch(() => {
        // Non-blocking on public homepage; status badge degrades gracefully
      });
    return () => {
      mounted = false;
    };
  }, []);

  const botReady = Boolean(status?.bot?.ready);
  const lavalinkReady = Boolean(status?.lavalink?.ready);

  return (
    <div className="space-y-20">
      {/* Editorial Hero + Authentic Console Preview */}
      <section className="grid gap-10 lg:grid-cols-12 lg:items-center">
        <div className="min-w-0 space-y-6 lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge
              status={status ? (botReady ? 'operational' : 'degraded') : 'idle'}
              label={status ? (botReady ? 'Gateway Operational' : 'Gateway Standby') : 'Checking Telemetry'}
            />
            <Badge variant="default" className="font-mono">
              Lavalink v4 • Discord v14
            </Badge>
          </div>

          <h1 className="font-display text-4xl font-semibold tracking-tight text-[#F4F4F6] sm:text-5xl">
            Precision music playback engineered for Discord communities.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-[#A1A1B3]">
            Swarika pairs a resilient Lavalink v4 audio pipeline and automatic stream fallback with
            Components V2 queue controls, server-verified web configuration, and granular DJ permissions.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button size="lg" asChild>
              <a href="/invite" target="_blank" rel="noopener noreferrer">
                Add to Discord
                <ArrowRight className="h-4 w-4" />
              </a>
            </Button>
            <Button variant="secondary" size="lg" asChild>
              <Link to="/dashboard">Open Dashboard</Link>
            </Button>
            <Button variant="ghost" size="lg" asChild>
              <Link to="/commands">Browse Commands</Link>
            </Button>
          </div>

          {/* Live verified runtime figures (no fabricated metrics) */}
          <div className="grid grid-cols-2 gap-4 border-t border-[#242430] pt-6 sm:grid-cols-4">
            <div>
              <div className="font-mono text-lg font-semibold text-[#F4F4F6] tabular-nums">
                {status?.bot ? status.bot.guilds.toLocaleString() : '—'}
              </div>
              <div className="text-xs text-[#717182]">Active Servers</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-[#F4F4F6] tabular-nums">
                {status?.bot ? status.bot.commandCount : '—'}
              </div>
              <div className="text-xs text-[#717182]">Commands</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-[#F4F4F6] tabular-nums">
                {status?.bot ? status.bot.languageCount : '—'}
              </div>
              <div className="text-xs text-[#717182]">Languages</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-[#F4F4F6] tabular-nums">
                {status?.bot && status.bot.pingMs >= 0 ? `${status.bot.pingMs}ms` : '—'}
              </div>
              <div className="text-xs text-[#717182]">Gateway Ping</div>
            </div>
          </div>
        </div>

        {/* Genuine Product Interface Preview — Studio Mastering Console */}
        <div className="min-w-0 lg:col-span-6">
          <Card className="overflow-hidden border-[#242430] bg-[#121218]">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 bg-[#181820]/60 py-3">
              <div className="flex items-center gap-2">
                <Disc3 className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                <span className="font-mono text-xs text-[#F4F4F6]">swarika.console / playback</span>
              </div>
              <Badge variant={lavalinkReady ? 'live' : 'default'} className="font-mono text-[11px]">
                {lavalinkReady ? 'NODE READY' : status?.lavalink?.state || 'STANDBY'}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              <div className="rounded-md border border-[#242430] bg-[#0B0B0F] p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#717182]">
                      Now Playing
                    </div>
                    <div className="mt-1 truncate font-display text-base font-medium text-[#F4F4F6]">
                      High-Fidelity Stream Pipeline
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[#A1A1B3]">
                      YouTube • Spotify Metadata • SoundCloud Fallback
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-[#242430] bg-[#121218] px-2 py-1 font-mono text-xs text-[#A1A1B3] tabular-nums">
                    03:42
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#242430] pt-3 font-mono text-xs text-[#A1A1B3]">
                  <span className="rounded bg-[#181820] px-2 py-1">Volume: 100%</span>
                  <span className="rounded bg-[#181820] px-2 py-1">Loop: Queue</span>
                  <span className="rounded bg-[#181820] px-2 py-1">Autoplay 3.0: On</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#717182]">
                  <span>Queue Pipeline (Preload Buffer: 2 Tracks)</span>
                  <span className="font-mono">Components V2 + Web SSE</span>
                </div>
                <div className="divide-y divide-[#242430] rounded-md border border-[#242430] bg-[#0B0B0F]">
                  {[
                    { pos: '01', title: 'Instant First-Track Resolution', meta: 'Flat playlist metadata • 0 upfront block' },
                    { pos: '02', title: 'Background Stream Preparation', meta: 'Bounded concurrency • Auto-cleanup' },
                    { pos: '03', title: 'Server-Verified DJ & Channel Rules', meta: 'MANAGE_GUILD • Allowed/Restricted Channels' },
                  ].map((row) => (
                    <div key={row.pos} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="font-mono text-xs text-[#717182] tabular-nums">{row.pos}</span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-[#F4F4F6]">{row.title}</div>
                          <div className="truncate text-xs text-[#717182]">{row.meta}</div>
                        </div>
                      </div>
                      <Badge variant="default" className="shrink-0 font-mono text-[10px]">
                        READY
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Core Engineering Architecture */}
      <section className="space-y-6 border-t border-[#242430] pt-14">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">
              Built for deterministic voice reliability
            </h2>
            <p className="mt-1 text-sm text-[#A1A1B3]">
              Every subsystem is engineered for low memory footprint and zero silent playback stalls.
            </p>
          </div>
          <Link to="/features" className="text-sm font-medium text-[#8B5CF6] hover:text-[#C4B5FD]">
            Explore full capabilities →
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Radio className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                Dual-Backend Audio Engine
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[#A1A1B3]">
              Primary Lavalink v4 streaming via Shoukaku paired with multi-layer track resolution
              and automatic fallback recovery.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                Live Dashboard &amp; SSE Sync
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[#A1A1B3]">
              Real-time queue snapshots, volume, loop, DJ mode, channel restrictions, and 24/7 persistence
              protected by live Discord permission checks.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                Granular Access Control
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[#A1A1B3]">
              Server Manager verification (<code className="text-[#F4F4F6]">MANAGE_GUILD</code> /{' '}
              <code className="text-[#F4F4F6]">ADMINISTRATOR</code>), DJ role gates, and isolated staff &amp; owner operations.
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Premium & Support Callout */}
      <section className="grid gap-6 border-t border-[#242430] pt-14 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Headphones className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Server &amp; Individual Upgrades
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
            <p>
              Unlock 24/7 voice persistence, custom bot branding, audio filters, and global no-prefix
              entitlements managed cleanly through our Official Support Server.
            </p>
            <ul className="space-y-2 text-xs text-[#F4F4F6]">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                Transparent plans backed by live catalog data
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                Instant server entitlement activation via Support &amp; Promo codes
              </li>
            </ul>
            <Button variant="secondary" asChild>
              <Link to="/premium">View Premium Plans</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Documentation &amp; Community Support
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
            <p>
              Search every prefix and slash command generated straight from the live command catalog,
              check real-time Lavalink node status, or open a support ticket.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <Button variant="secondary" asChild>
                <Link to="/docs">Read Documentation</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/support">Get Support</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
