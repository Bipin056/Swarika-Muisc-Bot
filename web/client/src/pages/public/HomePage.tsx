import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ChevronDown,
  Disc3,
  Layers,
  Radio,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/domain/StateViews';
import { AudioEqualizer } from '@/components/domain/AudioEqualizer';

interface PublicStatusSummary {
  bot?: {
    status: string;
    ready: boolean;
    guilds: number;
    users: number;
    activePlayers: number;
    commandCount: number;
    languageCount: number;
    pingMs: number;
  };
  lavalink?: {
    state: string;
    ready: boolean;
  };
  services?: Array<{ name: string; status: string; desc: string }>;
}

const DISCORD_EXAMPLES = [
  {
    id: 'play',
    cmd: '/play kesariya',
    label: 'Instant Playlist & Stream',
    title: 'First-Track Resolution + Preload Buffer',
    lines: [
      'Now Playing: Kesariya — Pritam, Arijit Singh (04:28)',
      'Backend: Lavalink v4 • Buffer: 2 upcoming tracks preloaded',
      'Controls: Previous | Pause/Resume | Skip | Loop | Autoplay',
    ],
  },
  {
    id: 'queue',
    cmd: '/queue',
    label: 'Components V2 Queue',
    title: 'Queue: 5 Tracks Per Page + Track Controls',
    lines: [
      '01. Track #1 — Stable UID q:track:guildId:uid',
      '02. Track #2 — Ephemeral Panel: Play Now, Move Up/Down, Top, Remove',
      'Footer: Loop: off | Autoplay: off | Volume: 100%',
    ],
  },
  {
    id: 'dj',
    cmd: '.dj mode on',
    label: 'DJ & Channel Rules',
    title: 'Server-Verified Permissions & Channel Gates',
    lines: [
      'DJ Mode: Enabled • Allowed Channels & Restricted Channels enforced',
      'Web Dashboard: Synchronized over live SSE (/api/guilds/:id/stream)',
      'Access Gate: Owner / Administrator / Manage Server verified live',
    ],
  },
];

const SOURCES = [
  { name: 'YouTube', detail: 'Direct & multi-client yt-dlp fallback resolution' },
  { name: 'Spotify Metadata', detail: 'Track, album & playlist resolution into audio streams' },
  { name: 'SoundCloud', detail: 'Native stream & cross-source mirror fallback' },
  { name: 'Direct Audio URLs', detail: 'MP3, FLAC, OGG & radio streams via Lavalink' },
];

const FAQS = [
  {
    q: 'How does Swarika start large playlists so quickly?',
    a: 'Swarika extracts lightweight playlist metadata first, resolves only track #1 to begin playback immediately, and prepares the next 2 upcoming tracks sequentially in the background.',
  },
  {
    q: 'Who can change server settings or control playback from the web dashboard?',
    a: 'Every dashboard read, SSE stream, and mutation endpoint verifies server-side that you are the Discord guild owner, hold Administrator or Manage Server permissions, or are a verified Bot Owner.',
  },
  {
    q: 'How are Premium and No-Prefix entitlements activated?',
    a: 'Swarika does not use fake checkout forms. Active plans are loaded from the live product catalog and fulfilled through the Official Support Server or staff/owner grants.',
  },
  {
    q: 'What happens if Lavalink goes offline temporarily?',
    a: 'Swarika monitors node health and falls back gracefully without crashing active guild players or losing persisted DJ and prefix configuration.',
  },
];

const EASE = [0.16, 1, 0.3, 1] as const;

export default function HomePage() {
  const [status, setStatus] = useState<PublicStatusSummary | null>(null);
  const [activeExample, setActiveExample] = useState('play');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [eqActive, setEqActive] = useState(true);

  useEffect(() => {
    let mounted = true;
    apiFetch<PublicStatusSummary>('/api/status')
      .then((res) => {
        if (mounted) setStatus(res);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const botReady = Boolean(status?.bot?.ready);
  const lavalinkReady = Boolean(status?.lavalink?.ready);
  const currentExample = DISCORD_EXAMPLES.find((e) => e.id === activeExample) || DISCORD_EXAMPLES[0];

  const marqueeItems = [
    status?.bot ? `${status.bot.guilds.toLocaleString()} Active Servers` : 'Live Server Telemetry',
    status?.bot ? `${status.bot.commandCount} Verified Commands` : 'Prefix & Slash Commands',
    status?.bot ? `${status.bot.languageCount} Server Languages` : '23 Server Languages',
    lavalinkReady ? 'Lavalink v4 Node Ready' : 'Dual-Backend Audio Engine',
    'Components V2 Queue Controls',
    'Server-Verified Discord OAuth2',
    'Live SSE Playback Sync',
    '24/7 Voice Persistence',
  ];

  return (
    <div className="space-y-24 pb-8">
      {/* 1. Centered Editorial Hero */}
      <section className="mx-auto max-w-4xl pt-6 text-center sm:pt-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EASE }}
          className="flex flex-wrap items-center justify-center gap-2.5"
        >
          <StatusBadge
            status={status ? (botReady ? 'operational' : 'degraded') : 'idle'}
            label={status ? (botReady ? 'Gateway Operational' : 'Gateway Standby') : 'Checking Telemetry'}
          />
          <Badge variant="default" className="rounded-full border-[#26232F] bg-[#121117] font-mono">
            Obsidian Mastering Stage
          </Badge>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08, ease: EASE }}
          className="mt-7 font-display text-4xl font-semibold tracking-tight text-[#F4F4F6] sm:text-6xl sm:leading-[1.08]"
        >
          Precision{' '}
          <span className="relative inline-block text-[#EC4899]">
            Music Playback
            <svg
              viewBox="0 0 280 18"
              fill="none"
              className="pointer-events-none absolute -bottom-2 left-0 w-full"
              aria-hidden="true"
            >
              <motion.path
                d="M4 13C72 4 198 3 276 11"
                stroke="url(#swarikaUnderline)"
                strokeWidth="3.5"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.85, delay: 0.35, ease: EASE }}
              />
              <defs>
                <linearGradient id="swarikaUnderline" x1="0" y1="0" x2="280" y2="0" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#EC4899" />
                  <stop offset="1" stopColor="#8B5CF6" />
                </linearGradient>
              </defs>
            </svg>
          </span>{' '}
          for Discord
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.16, ease: EASE }}
          className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#A1A1B3] sm:text-lg"
        >
          Stream from <span className="text-[#F9A8D4]">YouTube</span>,{' '}
          <span className="text-[#C4B5FD]">Spotify metadata</span>, and SoundCloud with instant
          first-track playlist playback, Components V2 queue controls, and a live SSE web dashboard.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.24, ease: EASE }}
          className="mt-8 flex flex-wrap items-center justify-center gap-3.5"
        >
          <Button
            size="lg"
            className="rounded-full bg-[#EC4899] px-7 text-white hover:bg-[#DB2777]"
            asChild
          >
            <a href="/invite" target="_blank" rel="noopener noreferrer">
              Add to Discord
              <ArrowRight className="h-4 w-4" />
            </a>
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="rounded-full border-[#26232F] bg-[#121117] px-7 hover:bg-[#1A1720]"
            asChild
          >
            <Link to="/features">Explore Features</Link>
          </Button>
        </motion.div>
      </section>

      {/* 2. Interactive Music Console & Equalizer */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="mx-auto max-w-5xl"
      >
        <Card className="overflow-hidden border-[#26232F] bg-[#121117]">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 bg-[#1A1720]/70 py-3.5">
            <div className="flex items-center gap-2.5">
              <Disc3 className={`h-4 w-4 text-[#EC4899] ${eqActive ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} aria-hidden="true" />
              <span className="font-mono text-xs text-[#F4F4F6]">swarika.stage / mastering-console</span>
            </div>
            <div className="flex items-center gap-3">
              <AudioEqualizer active={eqActive} />
              <button
                type="button"
                onClick={() => setEqActive((v) => !v)}
                className="rounded-full border border-[#26232F] bg-[#09080C] px-3 py-1 font-mono text-[11px] text-[#A1A1B3] transition-colors hover:text-[#F4F4F6] cursor-pointer"
              >
                {eqActive ? 'Pause Visual' : 'Resume Visual'}
              </button>
            </div>
          </CardHeader>

          <CardContent className="grid gap-6 p-6 md:grid-cols-12">
            <div className="min-w-0 space-y-4 md:col-span-7">
              <div className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] uppercase tracking-wider text-[#EC4899]">
                      Live Audio Pipeline
                    </div>
                    <div className="mt-1 truncate font-display text-lg font-semibold text-[#F4F4F6]">
                      Lavalink v4 + Multi-Source Fallback
                    </div>
                    <div className="mt-0.5 text-xs text-[#A1A1B3]">
                      Instant track #1 playback • Bounded 2-track background preload
                    </div>
                  </div>
                  <Badge variant={lavalinkReady ? 'live' : 'default'} className="shrink-0 font-mono text-[10px]">
                    {lavalinkReady ? 'NODE READY' : status?.lavalink?.state || 'STANDBY'}
                  </Badge>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-[#26232F] pt-3 font-mono text-xs text-[#A1A1B3]">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#1A1720] px-2.5 py-1">
                    <Volume2 className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
                    Volume: 100%
                  </span>
                  <span className="rounded-md bg-[#1A1720] px-2.5 py-1">Loop: Queue</span>
                  <span className="rounded-md bg-[#1A1720] px-2.5 py-1">Autoplay 3.0</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 md:col-span-5">
              <div className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="text-xs text-[#717182]">Servers</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                  {status?.bot ? status.bot.guilds.toLocaleString() : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="text-xs text-[#717182]">Commands</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                  {status?.bot ? status.bot.commandCount : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="text-xs text-[#717182]">Languages</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                  {status?.bot ? status.bot.languageCount : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="text-xs text-[#717182]">Gateway Ping</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F6] tabular-nums">
                  {status?.bot && status.bot.pingMs >= 0 ? `${status.bot.pingMs}ms` : '—'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* 3. Genuine Capability & Telemetry Marquee */}
      <section className="space-y-4 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-[#717182]">
          Verified Runtime &amp; Platform Capabilities
        </p>
        <div className="swarika-marquee-wrap relative overflow-hidden border-y border-[#26232F] bg-[#121117]/60 py-3.5">
          <div className="swarika-marquee-track gap-4">
            {[...marqueeItems, ...marqueeItems].map((label, idx) => (
              <span
                key={`${label}:${idx}`}
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#26232F] bg-[#1A1720] px-4 py-1.5 font-mono text-xs text-[#F4F4F6]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#EC4899]" aria-hidden="true" />
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive Discord Playback Showcase */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="mx-auto max-w-5xl space-y-8"
      >
        <div className="text-center space-y-2">
          <Badge variant="accent" className="rounded-full">Discord Native</Badge>
          <h2 className="font-display text-3xl font-semibold text-[#F4F4F6]">
            Interactive Discord Playback &amp; Queue Controls
          </h2>
          <p className="mx-auto max-w-2xl text-sm text-[#A1A1B3]">
            Switch between live Discord command workflows built on Components V2.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-12">
          <div className="flex flex-col gap-2 md:col-span-4">
            {DISCORD_EXAMPLES.map((ex) => {
              const active = ex.id === activeExample;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => setActiveExample(ex.id)}
                  className={`rounded-lg border p-4 text-left transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                    active
                      ? 'border-[#EC4899]/60 bg-[#1A1720] text-[#F4F4F6]'
                      : 'border-[#26232F] bg-[#121117] text-[#A1A1B3] hover:border-[#3A3548]'
                  }`}
                >
                  <div className="font-mono text-xs text-[#EC4899]">{ex.cmd}</div>
                  <div className="mt-1 font-display text-sm font-semibold">{ex.label}</div>
                </button>
              );
            })}
          </div>

          <div className="min-w-0 md:col-span-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentExample.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: EASE }}
              >
                <Card className="border-[#26232F] bg-[#121117]">
                  <CardHeader>
                    <CardTitle className="font-display text-lg">{currentExample.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {currentExample.lines.map((line) => (
                      <div
                        key={line}
                        className="rounded-md border border-[#26232F] bg-[#09080C] px-4 py-3 font-mono text-xs text-[#F4F4F6]"
                      >
                        {line}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </motion.section>

      {/* 5. Supported Music Sources + Dashboard Preview */}
      <section className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-2">
        <Card className="border-[#26232F] bg-[#121117]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-display text-lg">
              <Radio className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
              Supported Audio Sources
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {SOURCES.map((src) => (
              <div key={src.name} className="rounded-lg border border-[#26232F] bg-[#09080C] p-4">
                <div className="font-display text-sm font-semibold text-[#F4F4F6]">{src.name}</div>
                <p className="mt-1 text-xs text-[#A1A1B3]">{src.detail}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between border-[#26232F] bg-[#121117]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-display text-lg">
              <Sliders className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Customer Dashboard &amp; Live SSE
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
            <p>
              Configure server prefix, default volume, DJ role, 24/7 mode, allowed &amp; restricted
              channels, and control live playback over Server-Sent Events.
            </p>
            <div className="grid grid-cols-2 gap-2 font-mono text-xs text-[#F4F4F6]">
              <div className="rounded border border-[#26232F] bg-[#09080C] px-3 py-2 flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                Live Manage Guild Gate
              </div>
              <div className="rounded border border-[#26232F] bg-[#09080C] px-3 py-2 flex items-center gap-2">
                <Layers className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
                7 Workspace Sections
              </div>
            </div>
            <Button className="rounded-full" asChild>
              <Link to="/dashboard">Open Dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* 6. FAQ Accordion */}
      <section className="mx-auto max-w-3xl space-y-6">
        <div className="text-center">
          <h2 className="font-display text-3xl font-semibold text-[#F4F4F6]">
            Frequently Asked Questions
          </h2>
        </div>
        <div className="space-y-2.5">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="rounded-lg border border-[#26232F] bg-[#121117]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-medium text-[#F4F4F6] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6]"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#A1A1B3] transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen ? (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: EASE }}
                      className="overflow-hidden"
                    >
                      <p className="border-t border-[#26232F] px-5 py-4 text-sm leading-relaxed text-[#A1A1B3]">
                        {item.a}
                      </p>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* 7. Final Conversion CTA */}
      <section className="mx-auto max-w-4xl">
        <Card className="border-[#26232F] bg-[#121117] text-center">
          <CardContent className="space-y-5 px-6 py-12">
            <Sparkles className="mx-auto h-6 w-6 text-[#EC4899]" aria-hidden="true" />
            <h2 className="font-display text-3xl font-semibold text-[#F4F4F6]">
              Ready to elevate your Discord server&apos;s audio?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-[#A1A1B3]">
              Invite Swarika in seconds or inspect the live command catalog and system status.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button size="lg" className="rounded-full bg-[#EC4899] px-7 hover:bg-[#DB2777]" asChild>
                <a href="/invite" target="_blank" rel="noopener noreferrer">
                  Add to Discord
                  <ArrowRight className="h-4 w-4" />
                </a>
              </Button>
              <Button size="lg" variant="secondary" className="rounded-full px-7" asChild>
                <Link to="/commands">View Commands</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
