import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import type { GuildSummary } from '@/context/AuthContext';
import type { GuildDetailResponse } from '@/pages/dashboard/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StateEmpty, StateError, StateLoading } from '@/components/domain/StateViews';

export default function MusicConfigTab({
  selectedGuild,
  detail,
  loading,
  error,
  onReload,
}: {
  selectedGuild: GuildSummary | null;
  detail: GuildDetailResponse | null;
  loading: boolean;
  error: string | null;
  onReload: () => Promise<void>;
}) {
  const [prefix, setPrefix] = useState('.');
  const [defaultVolume, setDefaultVolume] = useState(100);
  const [announceChannelId, setAnnounceChannelId] = useState<string>('none');
  const [djMode, setDjMode] = useState(false);
  const [djRoleId, setDjRoleId] = useState<string>('none');
  const [twentyFourSeven, setTwentyFourSeven] = useState(false);
  const [language, setLanguage] = useState('en');
  const [defaultAutoplay, setDefaultAutoplay] = useState(false);
  const [defaultLoop, setDefaultLoop] = useState<'off' | 'track' | 'queue'>('off');
  const [allowedInput, setAllowedInput] = useState('');
  const [restrictedInput, setRestrictedInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [toggling247, setToggling247] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    if (!detail) return;
    setPrefix(detail.settings.prefix || '.');
    setDefaultVolume(detail.settings.defaultVolume ?? 100);
    setAnnounceChannelId(detail.settings.announceChannelId || 'none');
    setDjMode(Boolean(detail.dj.djMode));
    setDjRoleId(detail.dj.djRoleId || 'none');
    setTwentyFourSeven(Boolean(detail.dj.twentyFourSeven));
    setLanguage(detail.language || 'en');
    setDefaultAutoplay(Boolean(detail.settings.defaultAutoplay));
    setDefaultLoop(detail.settings.defaultLoop || 'off');
    setAllowedInput((detail.settings.allowedChannels || []).join(', '));
    setRestrictedInput((detail.settings.restrictedChannels || []).join(', '));
  }, [detail]);

  const isDirty = Boolean(
    detail &&
      (prefix.trim() !== (detail.settings.prefix || '.') ||
        Number(defaultVolume) !== (detail.settings.defaultVolume ?? 100) ||
        (announceChannelId === 'none' ? null : announceChannelId) !== (detail.settings.announceChannelId || null) ||
        djMode !== Boolean(detail.dj.djMode) ||
        (djRoleId === 'none' ? null : djRoleId) !== (detail.dj.djRoleId || null) ||
        language !== (detail.language || 'en') ||
        defaultAutoplay !== Boolean(detail.settings.defaultAutoplay) ||
        defaultLoop !== (detail.settings.defaultLoop || 'off') ||
        allowedInput.trim() !== (detail.settings.allowedChannels || []).join(', ').trim() ||
        restrictedInput.trim() !== (detail.settings.restrictedChannels || []).join(', ').trim())
  );

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  if (!selectedGuild) {
    return (
      <StateEmpty
        title="No server selected"
        description="Choose a server in My Servers to edit its music configuration."
      />
    );
  }

  if (!selectedGuild.canManage) {
    return (
      <StateError
        title="Manager Permissions Required"
        message="You need Manage Server or Administrator permission in Discord to modify this server's settings."
      />
    );
  }

  if (loading && !detail) return <StateLoading label="Loading server configuration..." />;
  if (error) return <StateError title="Failed to load settings" message={error} onRetry={() => void onReload()} />;
  if (!detail) return null;

  const parseIds = (raw: string) =>
    raw
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/guilds/${selectedGuild.id}/settings`, {
        method: 'POST',
        body: JSON.stringify({
          prefix: prefix.trim(),
          defaultVolume: Number(defaultVolume),
          announceChannelId: announceChannelId === 'none' ? null : announceChannelId,
          djMode,
          djRoleId: djRoleId === 'none' ? null : djRoleId,
          allowedChannels: parseIds(allowedInput),
          restrictedChannels: parseIds(restrictedInput),
          defaultAutoplay,
          defaultLoop,
          language,
        }),
      });
      setFeedback({ type: 'ok', msg: 'Server configuration saved.' });
      await onReload();
    } catch (err) {
      const msg = err instanceof ApiError || err instanceof Error ? err.message : 'Save failed.';
      setFeedback({ type: 'err', msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle247 = async () => {
    const prev = twentyFourSeven;
    setTwentyFourSeven(!prev);
    setToggling247(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ enabled: boolean; message: string }>(`/api/guilds/${selectedGuild.id}/247`, {
        method: 'POST',
      });
      setTwentyFourSeven(res.enabled);
      setFeedback({ type: 'ok', msg: res.message });
    } catch (err) {
      setTwentyFourSeven(prev);
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Failed to toggle 24/7 mode.' });
    } finally {
      setToggling247(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-[#242430] pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#F4F4F6]">Music Configuration</h2>
          <p className="mt-1 text-sm text-[#A1A1B3]">
            Server: <span className="text-[#F4F4F6]">{selectedGuild.name}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty ? <Badge variant="warn">Unsaved Changes</Badge> : null}
          <Badge variant={detail.isPremium ? 'accent' : 'default'}>
            {detail.isPremium ? 'Server Premium' : 'Standard Tier'}
          </Badge>
        </div>
      </div>

      {feedback ? (
        <div
          className={`rounded-md border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
              : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
          }`}
        >
          {feedback.msg}
        </div>
      ) : null}

      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[#F4F4F6]">24/7 Voice Persistence</span>
              <Badge variant="default" className="text-[10px]">Saves Immediately</Badge>
            </div>
            <p className="mt-0.5 text-xs text-[#717182]">
              {toggling247
                ? 'Updating 24/7 voice persistence...'
                : 'Keep Swarika connected when the voice channel is idle (applied immediately on toggle).'}
            </p>
          </div>
          <Switch
            checked={twentyFourSeven}
            disabled={toggling247}
            onCheckedChange={() => void handleToggle247()}
            aria-label="24/7 Mode"
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">General &amp; Audio Defaults</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A1B3]" htmlFor="cfg-prefix">
                Command Prefix (1–5 chars)
              </label>
              <Input
                id="cfg-prefix"
                value={prefix}
                maxLength={5}
                onChange={(e) => setPrefix(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A1B3]" htmlFor="cfg-vol">
                Default Volume ({defaultVolume}%)
              </label>
              <Input
                id="cfg-vol"
                type="number"
                min={0}
                max={100}
                value={defaultVolume}
                onChange={(e) => setDefaultVolume(Number(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1B3]">Default Loop Mode</span>
              <Select value={defaultLoop} onValueChange={(v) => setDefaultLoop(v as 'off' | 'track' | 'queue')}>
                <SelectTrigger aria-label="Default loop mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="track">Track</SelectItem>
                  <SelectItem value="queue">Queue</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1B3]">Server Language</span>
              <Select value={language} onValueChange={setLanguage}>
                <SelectTrigger aria-label="Server language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(detail.availableLanguages.length ? detail.availableLanguages : ['en']).map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {lang}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between border-t border-[#242430] pt-3">
              <div>
                <div className="text-sm font-medium text-[#F4F4F6]">Default Autoplay</div>
                <div className="text-xs text-[#717182]">Enable Autoplay on new player sessions (Save required)</div>
              </div>
              <Switch checked={defaultAutoplay} onCheckedChange={setDefaultAutoplay} aria-label="Default Autoplay" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">DJ Mode &amp; Channel Access</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-[#F4F4F6]">DJ Mode</div>
                <div className="text-xs text-[#717182]">Restrict queue/skip controls to DJ role &amp; admins (Save required)</div>
              </div>
              <Switch checked={djMode} onCheckedChange={setDjMode} aria-label="DJ Mode" />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1B3]">DJ Role</span>
              <Select value={djRoleId} onValueChange={setDjRoleId}>
                <SelectTrigger aria-label="DJ Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Default (any role named DJ)</SelectItem>
                  {detail.roles.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      @{r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#A1A1B3]">Announcement Channel</span>
              <Select value={announceChannelId} onValueChange={setAnnounceChannelId}>
                <SelectTrigger aria-label="Announcement Channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Active command channel (default)</SelectItem>
                  {detail.channels.map((ch) => (
                    <SelectItem key={ch.id} value={ch.id}>
                      #{ch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A1B3]" htmlFor="cfg-allowed">
                Allowed Channel IDs (comma-separated)
              </label>
              <Input
                id="cfg-allowed"
                value={allowedInput}
                onChange={(e) => setAllowedInput(e.target.value)}
                placeholder="e.g. 123456789012345678"
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A1B3]" htmlFor="cfg-restricted">
                Restricted Channel IDs (comma-separated)
              </label>
              <Input
                id="cfg-restricted"
                value={restrictedInput}
                onChange={(e) => setRestrictedInput(e.target.value)}
                placeholder="e.g. 987654321098765432"
                className="font-mono text-xs"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </Button>
      </div>
    </form>
  );
}
