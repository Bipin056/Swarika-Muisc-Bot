import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

export interface DiscordUser {
  id: string;
  username: string;
  globalName?: string;
  avatar?: string | null;
}

export interface GuildSummary {
  id: string;
  name: string;
  icon?: string | null;
  owner: boolean;
  permissions: string;
  canManage: boolean;
  hasPremium: boolean;
  isBotInGuild: boolean;
  isPlaying: boolean;
  prefix: string;
  twentyFourSeven: boolean;
}

export interface AuthState {
  loading: boolean;
  loggedIn: boolean;
  user: DiscordUser | null;
  guilds: GuildSummary[];
  isOwner: boolean;
  isStaff: boolean;
  inSupportServer: boolean;
  individualNoPrefix: {
    active: boolean;
    expiresAt: number | null;
    type: string | null;
    selfEnabled: boolean;
  } | null;
  userStats: {
    totalPlays: number;
    totalCompletions: number;
    totalSkips: number;
    likedCount: number;
    ordersCount: number;
  } | null;
  error: string | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [user, setUser] = useState<DiscordUser | null>(null);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [isStaff, setIsStaff] = useState(false);
  const [inSupportServer, setInSupportServer] = useState(false);
  const [individualNoPrefix, setIndividualNoPrefix] = useState<AuthState['individualNoPrefix']>(null);
  const [userStats, setUserStats] = useState<AuthState['userStats']>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{
        loggedIn: boolean;
        user: DiscordUser | null;
        guilds?: GuildSummary[];
        isOwner?: boolean;
        isStaff?: boolean;
        inSupportServer?: boolean;
        individualNoPrefix?: AuthState['individualNoPrefix'];
        userStats?: AuthState['userStats'];
      }>('/api/me');

      setLoggedIn(Boolean(data.loggedIn && data.user));
      setUser(data.user || null);
      setGuilds(data.guilds || []);
      setIsOwner(Boolean(data.isOwner));
      setIsStaff(Boolean(data.isStaff));
      setInSupportServer(Boolean(data.inSupportServer));
      setIndividualNoPrefix(data.individualNoPrefix || null);
      setUserStats(data.userStats || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load session.');
      setLoggedIn(false);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setLoggedIn(false);
      setUser(null);
      setGuilds([]);
      setIsOwner(false);
      setIsStaff(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <AuthContext.Provider
      value={{
        loading,
        loggedIn,
        user,
        guilds,
        isOwner,
        isStaff,
        inSupportServer,
        individualNoPrefix,
        userStats,
        error,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
