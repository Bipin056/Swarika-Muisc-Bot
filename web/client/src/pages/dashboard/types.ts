import type { PlayerSnapshot } from '@/lib/api';

export interface GuildChannelItem {
  id: string;
  name: string;
  type: number;
}

export interface GuildRoleItem {
  id: string;
  name: string;
}

export interface GuildDetailResponse {
  guildId: string;
  isPremium: boolean;
  isBotInGuild: boolean;
  branding?: Record<string, unknown>;
  channels: GuildChannelItem[];
  roles: GuildRoleItem[];
  settings: {
    prefix: string;
    defaultVolume: number;
    announceChannelId: string | null;
    allowedChannels: string[];
    restrictedChannels: string[];
    defaultAutoplay: boolean;
    defaultLoop: 'off' | 'track' | 'queue';
  };
  dj: {
    djMode: boolean;
    twentyFourSeven: boolean;
    djRoleId: string | null;
  };
  language: string;
  availableLanguages: string[];
  player: PlayerSnapshot | null;
}
