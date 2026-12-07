/**
 * Swarika — Centralized Team & Developer Directory
 * Single Source of Truth for Team Members, Roles, Bios, and Discord Profiles.
 * 
 * Complies with Spec 26-32:
 * - Core Developer: 100000000000000001
 * - Contributor: 1029788826106859572 (Adi)
 * - Discord is PRIMARY identity (Avatar & Display Name)
 * - GitHub only shown if explicitly configured
 * - Safe caching and offline fallback to prevent rate limits or outages
 */

class TeamManager {
    constructor() {
        this.cache = null;
        this.cacheExpiry = 0;
        this.CACHE_TTL = 60 * 60 * 1000; // 1 Hour

        // Canonical Team Definitions (loaded from .env OWNER_ID / OWNER_NAME)
        const primaryOwner = process.env.OWNER_ID || process.env.BOT_OWNER_ID || '';
        this.teamDefinitions = primaryOwner ? [
            {
                discordId: primaryOwner,
                defaultName: process.env.OWNER_NAME || 'Bot Owner',
                role: 'Developer • Core',
                description: 'Project maintainer and bot operator.',
                discordUrl: `https://discord.com/users/${primaryOwner}`,
                githubUrl: process.env.DEV_GITHUB_URL || null,
                fallbackAvatar: null
            }
        ] : [];
    }

    /**
     * Resolves live Discord profile data or returns cached/fallback data.
     * @param {import('discord.js').Client} [discordClient]
     * @returns {Promise<Array<object>>}
     */
    async getTeamMembers(discordClient = null) {
        const now = Date.now();
        if (this.cache && this.cacheExpiry > now) {
            return this.cache;
        }

        const members = await Promise.race([
            Promise.all(this.teamDefinitions.map(async (def) => {
                let name = def.defaultName;
                let username = def.defaultName;
                let avatarUrl = def.fallbackAvatar;

                if (discordClient?.users?.fetch) {
                    try {
                        const user = await discordClient.users.fetch(def.discordId);
                        if (user) {
                            name = user.globalName || user.displayName || user.username || def.defaultName;
                            username = user.username;
                            avatarUrl = user.displayAvatarURL ? user.displayAvatarURL({ dynamic: true, size: 256 }) : def.fallbackAvatar;
                        }
                    } catch (err) {
                        // Silent fallback to cached or static data
                    }
                }

                return {
                    discordId: def.discordId,
                    name,
                    displayName: name,
                    username,
                    avatarUrl,
                    role: def.role,
                    description: def.description,
                    discordUrl: def.discordUrl,
                    githubUrl: def.githubUrl || null
                };
            })),
            new Promise((resolve) => setTimeout(() => {
                resolve(this.teamDefinitions.map(def => ({
                    discordId: def.discordId,
                    name: def.defaultName,
                    displayName: def.defaultName,
                    username: def.defaultName,
                    avatarUrl: def.fallbackAvatar,
                    role: def.role,
                    description: def.description,
                    discordUrl: def.discordUrl,
                    githubUrl: def.githubUrl || null
                })));
            }, 3000))
        ]);

        this.cache = members;
        this.cacheExpiry = now + this.CACHE_TTL;
        return members;
    }
}

module.exports = new TeamManager();
