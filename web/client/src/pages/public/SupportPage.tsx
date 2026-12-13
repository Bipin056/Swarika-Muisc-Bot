import { Link } from 'react-router-dom';
import { ExternalLink, LifeBuoy, MessageSquare, Wrench } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function SupportPage() {
  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-3">
        <Badge variant="accent">Support</Badge>
        <h1 className="font-display text-3xl font-semibold text-[#F4F4F6] sm:text-4xl">
          Community &amp; Technical Support
        </h1>
        <p className="text-base text-[#A1A1B3]">
          Get help with server setup, playback troubleshooting, or Server Premium entitlements.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Official Support Server
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
            <p>
              Join our Discord community for live troubleshooting, announcements, and Server Premium
              or No-Prefix activation.
            </p>
            <Button className="w-full" asChild>
              <a href="https://discord.gg/HmF4ysfae4" target="_blank" rel="noopener noreferrer">
                Join Discord Server
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <LifeBuoy className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Web Support Tickets
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#A1A1B3]">
            <p>
              Sign in with Discord to open and track support tickets directly from the Activity
              section of your Customer Dashboard.
            </p>
            <Button variant="secondary" className="w-full" asChild>
              <Link to="/dashboard">Open Dashboard</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Wrench className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              Quick Diagnostics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-[#A1A1B3]">
            <p>Before opening a ticket, check:</p>
            <ul className="list-disc space-y-1 pl-4 text-xs">
              <li>Swarika has Connect &amp; Speak permissions in your voice channel.</li>
              <li>Check live node health on the Status page.</li>
              <li>Verify DJ Mode / Allowed Channel restrictions in Dashboard.</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
