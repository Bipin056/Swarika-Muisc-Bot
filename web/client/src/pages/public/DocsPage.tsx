import { Link } from 'react-router-dom';
import { BookOpen, Shield, Sliders, Terminal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function DocsPage() {
  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-3">
        <Badge variant="accent">Documentation</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Setup, Playback &amp; Server Controls
        </h1>
        <p className="text-base text-[#A1A1B3]">
          Practical setup guide for server administrators and listeners using Swarika.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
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

        <Card>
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

        <Card>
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

        <Card>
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
      </div>
    </div>
  );
}
