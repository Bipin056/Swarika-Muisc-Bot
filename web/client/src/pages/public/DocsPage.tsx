import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { BookOpen, Shield, Sliders, Terminal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fadeUpItem, staggerContainer } from '@/lib/motion';

const DOC_ANCHORS = [
  { id: 'quick-start', label: '1. Quick Start' },
  { id: 'queue-controls', label: '2. Queue Controls' },
  { id: 'permissions', label: '3. Permissions' },
  { id: 'catalog', label: '4. Command Catalog' },
];

export default function DocsPage() {
  const [activeAnchor, setActiveAnchor] = useState('quick-start');

  const jumpTo = (id: string) => {
    setActiveAnchor(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-10">
      <motion.div
        variants={staggerContainer(0.06, 0.03)}
        initial="hidden"
        animate="visible"
        className="max-w-3xl space-y-3"
      >
        <motion.div variants={fadeUpItem}>
          <Badge variant="accent">Documentation</Badge>
        </motion.div>
        <motion.h1 variants={fadeUpItem} className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Setup, Playback &amp; Server Controls
        </motion.h1>
        <motion.p variants={fadeUpItem} className="text-base text-[#A1A1B3]">
          Practical setup guide for server administrators and listeners using Swarika.
        </motion.p>
        <motion.div variants={fadeUpItem} className="flex flex-wrap gap-1.5 pt-2" role="navigation" aria-label="Documentation sections">
          {DOC_ANCHORS.map((item) => {
            const active = activeAnchor === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpTo(item.id)}
                className={`relative rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#F4F4F6]' : 'text-[#A1A1B3] hover:text-[#F4F4F6]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="docs-anchor-pill"
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    className="absolute inset-0 rounded-full border border-[#8B5CF6]/45 bg-[#8B5CF6]/15"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </motion.div>
      </motion.div>

      <motion.div
        variants={staggerContainer(0.06, 0.06)}
        initial="hidden"
        animate="visible"
        className="grid gap-6 md:grid-cols-2"
      >
        <motion.div id="quick-start" variants={fadeUpItem} whileHover={{ y: -2 }}>
          <Card className="h-full transition-colors duration-200 hover:border-[#8B5CF6]/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Terminal className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                1. Quick Start &amp; Playback
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-[#A1A1B3]">
              <p>
                Invite Swarika to your server, join a voice channel, and run{' '}
                <code className="text-[#F4F4F6]">/play</code> or <code className="text-[#F4F4F6]">.play &lt;query or URL&gt;</code>.
              </p>
              <p>
                Playlists immediately resolve track #1 so playback starts without waiting for all entries,
                while upcoming tracks are prepared smoothly in the background.
              </p>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div id="queue-controls" variants={fadeUpItem} whileHover={{ y: -2 }}>
          <Card className="h-full transition-colors duration-200 hover:border-[#8B5CF6]/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                2. Queue &amp; Track Controls
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-[#A1A1B3]">
              <p>
                Use <code className="text-[#F4F4F6]">/queue</code> to browse 5 tracks per page with stable track
                control buttons (<code className="text-[#F4F4F6]">Play Now</code>,{' '}
                <code className="text-[#F4F4F6]">Move Up/Down</code>,{' '}
                <code className="text-[#F4F4F6]">Move to Top</code>, and{' '}
                <code className="text-[#F4F4F6]">Remove</code>).
              </p>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div id="permissions" variants={fadeUpItem} whileHover={{ y: -2 }}>
          <Card className="h-full transition-colors duration-200 hover:border-[#8B5CF6]/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                3. Web Dashboard Permissions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-[#A1A1B3]">
              <p>
                Server settings and live playback actions in the Web Dashboard require Discord{' '}
                <code className="text-[#F4F4F6]">Manage Server</code> or{' '}
                <code className="text-[#F4F4F6]">Administrator</code> permission (verified live on the server).
              </p>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div id="catalog" variants={fadeUpItem} whileHover={{ y: -2 }}>
          <Card className="h-full transition-colors duration-200 hover:border-[#8B5CF6]/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BookOpen className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
                4. Full Command Catalog
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
              <p>
                Browse every public prefix and slash command, alias, syntax, and permission level in
                the searchable catalog.
              </p>
              <Button variant="secondary" asChild>
                <Link to="/commands">Open Command Catalog</Link>
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>
    </div>
  );
}
