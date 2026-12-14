import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { StateError, StateLoading } from '@/components/domain/StateViews';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function PortalGuard({
  requireStaff = false,
  requireOwner = false,
  children,
}: {
  requireStaff?: boolean;
  requireOwner?: boolean;
  children: React.ReactNode;
}) {
  const { loading, loggedIn, isStaff, isOwner, error, refresh } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <StateLoading label="Verifying Discord session..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <StateError title="Session Check Failed" message={error} onRetry={() => void refresh()} />
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20">
        <Card>
          <CardContent className="flex flex-col items-center py-10 text-center">
            <ShieldAlert className="mb-3 h-8 w-8 text-[#8B5CF6]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">Authentication Required</h2>
            <p className="mt-1.5 text-sm text-[#A1A1B3]">
              Sign in with your Discord account to access this workspace.
            </p>
            <div className="mt-6 flex gap-3">
              <Button asChild>
                <a href="/auth/discord">Sign in with Discord</a>
              </Button>
              <Button variant="secondary" asChild>
                <Link to="/">Home</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (requireOwner && !isOwner) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20">
        <Card className="border-[#EF4444]/40">
          <CardContent className="flex flex-col items-center py-10 text-center">
            <ShieldAlert className="mb-3 h-8 w-8 text-[#EF4444]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">403 — Owner Access Only</h2>
            <p className="mt-1.5 text-sm text-[#A1A1B3]">
              This operations portal is restricted strictly to verified Bot Owners.
            </p>
            <Button variant="secondary" className="mt-6" asChild>
              <Link to="/dashboard">Go to Customer Dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (requireStaff && !isStaff && !isOwner) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20">
        <Card className="border-[#EF4444]/40">
          <CardContent className="flex flex-col items-center py-10 text-center">
            <ShieldAlert className="mb-3 h-8 w-8 text-[#EF4444]" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-[#F4F4F6]">403 — Staff Access Required</h2>
            <p className="mt-1.5 text-sm text-[#A1A1B3]">
              You do not have team permissions to access the Staff Portal.
            </p>
            <Button variant="secondary" className="mt-6" asChild>
              <Link to="/dashboard">Go to Customer Dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
