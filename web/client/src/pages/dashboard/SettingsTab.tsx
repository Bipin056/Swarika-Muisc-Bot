import { useState } from 'react';
import { LogOut, RotateCcw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function SettingsTab() {
  const { user, logout, refresh } = useAuth();
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleResetProfile = async () => {
    setResetting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/me/music-profile/reset', { method: 'POST' });
      setNotice(res.message || 'Autoplay 3.0 music profile reset.');
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to reset music profile.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242430] pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Account Settings</h2>
        <p className="mt-1 text-sm text-[#A1A1B3]">
          Manage your Discord OAuth2 session and personal listening profile.
        </p>
      </div>

      {notice ? (
        <div className="rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-3 text-sm text-[#6EE7B7]">
          {notice}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Discord Connection</CardTitle>
          <CardDescription>Signed in via signed HTTP-only OAuth2 session cookie</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="text-sm font-medium text-[#F4F4F6]">{user?.globalName || user?.username}</div>
            <div className="font-mono text-xs text-[#717182]">ID: {user?.id}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" asChild>
              <a href="/auth/discord">Refresh Discord Permissions</a>
            </Button>
            <Button variant="destructive" onClick={() => void logout()}>
              <LogOut className="h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Privacy &amp; Autoplay 3.0 Profile</CardTitle>
          <CardDescription>
            Clear your stored artist, genre, language, and recent playback history used for Autoplay recommendations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" disabled={resetting} onClick={() => void handleResetProfile()}>
            <RotateCcw className="h-4 w-4" />
            {resetting ? 'Resetting...' : 'Reset Music Taste Profile'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
