/**
 * Swarika — Centralized Team & Developer Directory
 * Single Source of Truth for Team Members, Roles, Bios, and Discord Profiles.
 *
 * Complies with Spec 26-32:
 * - Discord is PRIMARY identity (Avatar & Display Name)
 * - GitHub only shown if explicitly configured
 * - Short-lived server cache + Discord event invalidation
 */

class TeamManager {
    constructor() {
        this.cache = null;
        this.cacheExpiry = 0;
        this.CACHE_TTL = 60 * 1000; // 60 seconds short-lived cache

        // Canonical Team Definitions (loaded from .env OWNER_ID / OWNER_NAME + Core Team)
        const primaryOwner = String(process.env.OWNER_ID || process.env.BOT_OWNER_ID || '').trim();
        const defs = [];
        defs.push({
            discordId: primaryOwner || null,
            defaultName: process.env.OWNER_NAME || '29.xo',
            role: 'Founder • Lead Developer',
            category: 'founder',
            description: 'Creator, lead architect, and primary operator of Swarika.',
            discordUrl: primaryOwner ? `https://discord.com/users/${primaryOwner}` : null,
            githubUrl: process.env.DEV_GITHUB_URL || 'https://github.com/Bipin056',
            fallbackAvatar: null
        });

        const coreMembers = [
            {
                discordId: '1029788826106859572',
                defaultName: 'soloxking_77',
                role: 'Core Team • Management & Support',
                category: 'operations',
                description: 'Community operations, server support, and quality assurance.',
                discordUrl: 'https://discord.com/users/1029788826106859572',
                githubUrl: null,
                fallbackAvatar: null
            },
            {
                discordId: '1531120866577092668',
                defaultName: 'waxxyy_01',
                role: 'Core Team • Community & Testing',
                category: 'operations',
                description: 'Feature testing, community moderation, and user assistance.',
                discordUrl: 'https://discord.com/users/1531120866577092668',
                githubUrl: null,
                fallbackAvatar: null
            }
        ];

        for (const m of coreMembers) {
            if (!defs.some(d => d.discordId === m.discordId)) {
                defs.push(m);
            }
        }
        this.teamDefinitions = defs;
    }

    /**
     * Invalidate cached team profiles when a team member updates their Discord user/member data.
     * @param {string} [userId]
     */
    invalidateCache(userId = null) {
        if (!userId || this.teamDefinitions.some(d => d.discordId === String(userId))) {
            this.cache = null;
            this.cacheExpiry = 0;
        }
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

        const hasLiveClient = Boolean(discordClient?.users?.fetch);

        const members = await Promise.race([
            Promise.all(this.teamDefinitions.map(async (def) => {
                const isValidId = Boolean(def.discordId && /^\d{15,22}$/.test(String(def.discordId)));
                let name = def.defaultName;
                let username = def.defaultName;
                let avatarUrl = def.fallbackAvatar;

                if (isValidId && hasLiveClient) {
                    try {
                        const user = await discordClient.users.fetch(def.discordId, { force: true });
                        if (user) {
                            name = user.globalName || user.displayName || user.username || def.defaultName;
                            username = user.username || def.defaultName;
                            if (typeof user.displayAvatarURL === 'function') {
                                // forceStatic: false returns animated .gif for a_ hashes with cache-safe hash URL
                                avatarUrl = user.displayAvatarURL({ forceStatic: false, size: 256 });
                            }
                        }
                    } catch (_) {
                        // Fall back cleanly to static metadata if Discord fetch fails
                    }
                }

                return {
                    id: def.discordId,
                    discordId: def.discordId,
                    needsConfig: !isValidId,
                    name,
                    displayName: name,
                    username,
                    avatar: avatarUrl,
                    avatarUrl,
                    role: def.role,
                    category: def.category,
                    description: def.description,
                    discordUrl: def.discordUrl,
                    githubUrl: def.githubUrl || null
                };
            })),
            new Promise((resolve) => setTimeout(() => {
                resolve(this.teamDefinitions.map(def => {
                    const isValidId = Boolean(def.discordId && /^\d{15,22}$/.test(String(def.discordId)));
                    return {
                        id: def.discordId,
                        discordId: def.discordId,
                        needsConfig: !isValidId,
                        name: def.defaultName,
                        displayName: def.defaultName,
                        username: def.defaultName,
                        avatar: def.fallbackAvatar,
                        avatarUrl: def.fallbackAvatar,
                        role: def.role,
                        category: def.category,
                        description: def.description,
                        discordUrl: def.discordUrl,
                        githubUrl: def.githubUrl || null
                    };
                }));
            }, 3000))
        ]);

        // Only cache when a live Discord client was available to avoid poisoning cache during startup
        if (hasLiveClient) {
            this.cache = members;
            this.cacheExpiry = now + this.CACHE_TTL;
        }
        return members;
    }
}

module.exports = new TeamManager();
