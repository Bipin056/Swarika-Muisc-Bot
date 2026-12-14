import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EASE_SMOOTH, tabContentVariants } from '@/lib/motion';

const ERROR_MESSAGES: Record<string, string> = {
  missing_code: 'Discord authorization code was missing. Please try signing in again.',
  oauth_not_configured: 'Discord OAuth2 client secret is not configured on this server.',
  oauth_failed: 'Discord authentication failed. Please try again shortly.',
};

export default function LoginPage() {
  const { loggedIn, user, isStaff, isOwner, logout } = useAuth();
  const [params] = useSearchParams();
  const errorKey = params.get('error') || '';
  const errorText = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, errorKey)
    ? ERROR_MESSAGES[errorKey]
    : undefined;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: EASE_SMOOTH }}
      className="mx-auto max-w-lg py-10"
    >
      <Card className="border-[#26232F] bg-[#121117]/95 shadow-xl">
        <CardHeader>
          <Badge variant="accent" className="w-fit">Discord OAuth2</Badge>
          <CardTitle className="pt-2 font-display text-2xl">
            {loggedIn ? `Signed in as ${user?.globalName || user?.username}` : 'Sign in to Swarika'}
          </CardTitle>
          <CardDescription>
            {loggedIn
              ? 'Your Discord identity and server permissions are verified server-side.'
              : 'Authenticate securely via Discord OAuth2 to manage servers where you hold Manage Server or Administrator permissions.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <AnimatePresence>
            {errorText ? (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                className="flex items-start gap-2.5 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-sm text-[#FCA5A5]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorText}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            {loggedIn ? (
              <motion.div
                key="logged-in"
                variants={tabContentVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-3"
              >
                <Button className="w-full" asChild>
                  <Link to="/dashboard">
                    Open Customer Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                {isStaff ? (
                  <Button variant="secondary" className="w-full" asChild>
                    <Link to="/staff">Open Staff Portal</Link>
                  </Button>
                ) : null}
                {isOwner ? (
                  <Button variant="secondary" className="w-full" asChild>
                    <Link to="/owner">Open Owner Operations Portal</Link>
                  </Button>
                ) : null}
                <Button variant="outline" className="w-full" onClick={() => void logout()}>
                  Sign out
                </Button>
              </motion.div>
            ) : (
              <motion.div
                key="logged-out"
                variants={tabContentVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <Button className="w-full" size="lg" asChild>
                  <a href="/auth/discord">
                    Continue with Discord
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </Button>
                <div className="flex items-start gap-2 rounded-md border border-[#242430] bg-[#0B0B0F] p-3 text-xs text-[#A1A1B3]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" aria-hidden="true" />
                  <span>
                    Requests <code className="text-[#F4F4F6]">identify</code> and{' '}
                    <code className="text-[#F4F4F6]">guilds</code> scopes only via signed HTTP-only cookies.
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </CardContent>
      </Card>
    </motion.div>
  );
}
