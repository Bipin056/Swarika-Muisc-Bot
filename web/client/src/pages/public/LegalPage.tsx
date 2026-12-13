import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export default function LegalPage({ mode }: { mode: 'privacy' | 'terms' }) {
  const isPrivacy = mode === 'privacy';
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Badge variant="default">Legal</Badge>
      <h1 className="font-display text-3xl font-semibold text-[#F4F4F6]">
        {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
      </h1>
      <Card>
        <CardContent className="space-y-4 p-6 text-sm leading-relaxed text-[#A1A1B3]">
          {isPrivacy ? (
            <>
              <p>
                Swarika stores only the minimum Discord account and server configuration data required
                to operate playback, DJ permissions, custom prefixes, and entitlements.
              </p>
              <p>
                Web dashboard sessions use signed HTTP-only cookies storing your Discord User ID.
                You can reset your Autoplay 3.0 listening profile or sign out at any time from your
                Customer Dashboard Settings.
              </p>
            </>
          ) : (
            <>
              <p>
                By inviting Swarika or signing into the web platform, you agree to use Swarika in
                compliance with Discord&apos;s Terms of Service and Community Guidelines.
              </p>
              <p>
                Server configuration and playback controls are restricted to authorized server
                managers. Automated abuse or attempts to bypass authorization may result in service restriction.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
