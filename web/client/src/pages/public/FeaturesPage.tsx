import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { AudioLines, Globe2, Layers, Lock, Radio, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fadeUpItem, scrollReveal, staggerContainer } from '@/lib/motion';

const CAPABILITIES = [
  {
    icon: Radio,
    title: 'Lavalink v4 + Multi-Source Fallback',
    desc: 'Streams via Shoukaku Lavalink nodes with ordered fallback resolution across YouTube, Spotify metadata, SoundCloud, and direct links.',
    tag: 'Audio Engine',
  },
  {
    icon: Layers,
    title: 'Instant Playlist & Queue Engine',
    desc: 'Extracts flat playlist metadata, resolves track #1 immediately, and preloads up to 2 upcoming tracks with generation-token cancellation.',
    tag: 'Performance',
  },
  {
    icon: AudioLines,
    title: 'Components V2 Queue & Track Controls',
    desc: 'Interactive Discord pagination, stable track UIDs, Play Now, Move Up/Down, Move to Top, and ephemeral permission-checked controls.',
    tag: 'Discord UI',
  },
  {
    icon: Sparkles,
    title: 'Autoplay 3.0 Taste Engine',
    desc: 'Learns server and personal listening affinity from completions, likes, and skips without blocking playback.',
    tag: 'Discovery',
  },
  {
    icon: Lock,
    title: 'Server-Verified Web Controls',
    desc: 'Live Discord permission verification (Manage Server / Administrator), allowed & restricted channels, default autoplay/loop, and DJ roles.',
    tag: 'Security',
  },
  {
    icon: Globe2,
    title: 'Multi-Language & Custom Branding',
    desc: '23 loaded server languages plus Server Premium custom bot name, avatar, banner, and accent personalization.',
    tag: 'Localization',
  },
];

export default function FeaturesPage() {
  return (
    <div className="space-y-12">
      <motion.div
        variants={staggerContainer(0.06, 0.04)}
        initial="hidden"
        animate="visible"
        className="max-w-3xl space-y-4"
      >
        <motion.div variants={fadeUpItem}>
          <Badge variant="accent">Capabilities</Badge>
        </motion.div>
        <motion.h1 variants={fadeUpItem} className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Engineered for uninterrupted Discord audio
        </motion.h1>
        <motion.p variants={fadeUpItem} className="text-base text-[#A1A1B3]">
          Every feature in Swarika maps directly to production audio, queue, localization, and
          permission subsystems running in the bot today.
        </motion.p>
      </motion.div>

      <motion.div
        variants={staggerContainer(0.055, 0.06)}
        initial="hidden"
        animate="visible"
        className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
      >
        {CAPABILITIES.map((cap) => {
          const Icon = cap.icon;
          return (
            <motion.div key={cap.title} variants={fadeUpItem} whileHover={{ y: -3 }} className="flex">
              <Card className="flex w-full flex-col justify-between transition-colors duration-200 hover:border-[#8B5CF6]/45">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                    <Badge variant="default" className="font-mono text-[10px]">
                      {cap.tag}
                    </Badge>
                  </div>
                  <CardTitle className="pt-2 text-base">{cap.title}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-[#A1A1B3]">
                  {cap.desc}
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </motion.div>

      <motion.div variants={fadeUpItem} {...scrollReveal}>
        <Card className="bg-[#121218] border-[#26232F]">
          <CardContent className="flex flex-col items-start justify-between gap-4 py-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">
                Ready to configure your server?
              </h2>
              <p className="text-sm text-[#A1A1B3]">
                Invite Swarika or sign in with Discord to manage prefix, volume, DJ mode, and channels.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button asChild>
                <a href="/invite" target="_blank" rel="noopener noreferrer">
                  Add to Discord
                </a>
              </Button>
              <Button variant="secondary" asChild>
                <Link to="/commands">Command Reference</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
