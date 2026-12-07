/**
 * Swarika™ — Command & Control Debouncer
 * Prevents rapid-fire command/button spam from causing queue corruption,
 * audio desync, or Lavalink/Discord API rate-limit errors.
 */

class CommandDebouncer {
    constructor() {
        this.timestamps = new Map();
        // Periodic cleanup of stale entries every 5 minutes
        this.cleanupInterval = setInterval(() => {
            const now = Date.now();
            for (const [key, exp] of this.timestamps.entries()) {
                if (now > exp) this.timestamps.delete(key);
            }
        }, 5 * 60 * 1000);
        if (this.cleanupInterval.unref) this.cleanupInterval.unref();
    }

    /**
     * Checks if an action is allowed for a guild/user key.
     * @param {string} scope - e.g. 'skip', 'seek', 'filter', 'button'
     * @param {string} id - guildId or `${guildId}:${userId}`
     * @param {number} [cooldownMs=750]
     * @returns {{ allowed: boolean, retryAfterMs: number }}
     */
    check(scope, id, cooldownMs = 750) {
        const key = `${scope}:${id}`;
        const now = Date.now();
        const expiresAt = this.timestamps.get(key) || 0;

        if (now < expiresAt) {
            return { allowed: false, retryAfterMs: expiresAt - now };
        }

        this.timestamps.set(key, now + cooldownMs);
        return { allowed: true, retryAfterMs: 0 };
    }
}

module.exports = new CommandDebouncer();
