import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { DashboardShell, type ShellNavItem } from '@/components/layout/DashboardShell';
import type { GuildDetailResponse } from '@/pages/dashboard/types';
import OverviewTab from '@/pages/dashboard/OverviewTab';
import ServersTab from '@/pages/dashboard/ServersTab';
import MusicConfigTab from '@/pages/dashboard/MusicConfigTab';
import PlaybackTab from '@/pages/dashboard/PlaybackTab';
import PremiumTab from '@/pages/dashboard/PremiumTab';
import ActivityTab from '@/pages/dashboard/ActivityTab';
import SettingsTab from '@/pages/dashboard/SettingsTab';

const NAV_ITEMS: ShellNavItem[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'servers', label: 'My Servers' },
  { id: 'config', label: 'Music Configuration' },
  { id: 'playback', label: 'Playback' },
  { id: 'premium', label: 'Premium' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];

export default function DashboardPage() {
  const { guilds } = useAuth();
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('swarika_selected_guild');
    } catch {
      return null;
    }
  });
  const [detail, setDetail] = useState<GuildDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Auto-select first manageable server if none selected or stored ID missing
  useEffect(() => {
    if (guilds.length === 0) return;
    const valid = guilds.some((g) => g.id === selectedGuildId);
    if (!valid) {
      const preferred = guilds.find((g) => g.canManage && g.isBotInGuild) || guilds.find((g) => g.canManage) || guilds[0];
      if (preferred) setSelectedGuildId(preferred.id);
    }
  }, [guilds, selectedGuildId]);

  const handleSelectGuild = (guildId: string) => {
    setSelectedGuildId(guildId);
    try {
      localStorage.setItem('swarika_selected_guild', guildId);
    } catch {
      // Ignore storage failures
    }
  };

  const selectedGuild = useMemo(
    () => guilds.find((g) => g.id === selectedGuildId) || null,
    [guilds, selectedGuildId]
  );

  const loadGuildDetail = useCallback(async () => {
    if (!selectedGuild || !selectedGuild.canManage) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await apiFetch<GuildDetailResponse>(`/api/guilds/${selectedGuild.id}`);
      setDetail(res);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Failed to load server details.');
    } finally {
      setDetailLoading(false);
    }
  }, [selectedGuild]);

  useEffect(() => {
    void loadGuildDetail();
  }, [loadGuildDetail]);

  return (
    <DashboardShell
      title="Customer Dashboard"
      subtitle={selectedGuild ? selectedGuild.name : 'Select a server'}
      navItems={NAV_ITEMS}
      activeId={activeTab}
      onSelect={setActiveTab}
    >
      {activeTab === 'overview' ? (
        <OverviewTab selectedGuild={selectedGuild} onNavigate={setActiveTab} />
      ) : activeTab === 'servers' ? (
        <ServersTab
          selectedGuildId={selectedGuildId}
          onSelectGuild={handleSelectGuild}
          onOpenConfig={() => setActiveTab('config')}
        />
      ) : activeTab === 'config' ? (
        <MusicConfigTab
          selectedGuild={selectedGuild}
          detail={detail}
          loading={detailLoading}
          error={detailError}
          onReload={loadGuildDetail}
        />
      ) : activeTab === 'playback' ? (
        <PlaybackTab selectedGuild={selectedGuild} initialPlayer={detail?.player || null} />
      ) : activeTab === 'premium' ? (
        <PremiumTab selectedGuild={selectedGuild} />
      ) : activeTab === 'activity' ? (
        <ActivityTab />
      ) : (
        <SettingsTab />
      )}
    </DashboardShell>
  );
}
