/**
 * Swarika Music Bot — High-Performance Ping & Diagnostic Service
 * 
 * Provides:
 * 1. Discord WebSocket latency (client.ws.ping)
 * 2. Real Bot response latency via performance.now()
 * 3. Status classification (0-99ms: Excellent, 100-199ms: Good, 200-299ms: Fair, 300-499ms: High, 500ms+: Very High)
 * 4. Safe Lavalink connection status (does not throw when Lavalink is offline)
 * 5. Clean, professional non-music diagnostic embed
 */

const { EmbedBuilder } = require('discord.js');
const { performance } = require('perf_hooks');
const config = require('../../config');
const LavalinkManager = require('../LavalinkManager');

class PingService {
    /**
     * Status classification per specification:
     * 0–99ms:   🟢 Excellent
     * 100–199ms: 🟢 Good
     * 200–299ms: 🟡 Fair
     * 300–499ms: 🟠 High
     * 500ms+:    🔴 Very High
     * 
     * @param {number} latencyMs
     * @returns {{ text: string, emoji: string, label: string }}
     */
    getStatus(latencyMs) {
        if (typeof latencyMs !== 'number' || isNaN(latencyMs) || latencyMs < 0) {
            return { text: '🟢 Excellent', emoji: '🟢', label: 'Excellent' };
        }
        if (latencyMs < 100) return { text: '🟢 Excellent', emoji: '🟢', label: 'Excellent' };
        if (latencyMs < 200) return { text: '🟢 Good', emoji: '🟢', label: 'Good' };
        if (latencyMs < 300) return { text: '🟡 Fair', emoji: '🟡', label: 'Fair' };
        if (latencyMs < 500) return { text: '🟠 High', emoji: '🟠', label: 'High' };
        return { text: '🔴 Very High', emoji: '🔴', label: 'Very High' };
    }

    /**
     * Formats bot uptime into human-readable format.
     * @param {import('discord.js').Client} [client]
     * @returns {string}
     */
    getUptimeString(client = null) {
        const uptimeSeconds = Math.floor(process.uptime());
        const days = Math.floor(uptimeSeconds / 86400);
        const hours = Math.floor((uptimeSeconds % 86400) / 3600);
        const minutes = Math.floor((uptimeSeconds % 3600) / 60);
        const seconds = uptimeSeconds % 60;

        if (days > 0) return `${days}d ${hours}h ${minutes}m`;
        if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
        if (minutes > 0) return `${minutes}m ${seconds}s`;
        return `${seconds}s`;
    }

    /**
     * Safely probes Lavalink status without making expensive network calls.
     * Guarantees ping command will never fail when Lavalink is offline.
     * @returns {{ online: boolean, text: string, players: number }}
     */
    getLavalinkStatus() {
        try {
            if (LavalinkManager && typeof LavalinkManager.isNodeReady === 'function' && LavalinkManager.isNodeReady()) {
                const node = LavalinkManager.getNode ? LavalinkManager.getNode() : null;
                const stats = node?.stats;
                return {
                    online: true,
                    text: '🟢 Connected',
                    players: stats?.players || 0
                };
            }
        } catch (_) {}
        return {
            online: false,
            text: '🔴 Offline',
            players: 0
        };
    }

    /**
     * Builds the professional compact Swarika-style Ping embed.
     * 
     * @param {object} params
     * @param {number} params.wsPing WebSocket ping in ms
     * @param {number|null} [params.responseMs] Measured response time in ms
     * @param {object} [params.lavalink] Lavalink status object
     * @param {string} [params.uptime] Uptime string
     * @returns {EmbedBuilder}
     */
    createPingEmbed({ wsPing, responseMs = null, lavalink = null, uptime = null }) {
        const safeWsPing = typeof wsPing === 'number' && !isNaN(wsPing) ? Math.round(wsPing) : -1;
        const repLatency = safeWsPing >= 0 ? Math.max(safeWsPing, responseMs || 0) : (responseMs || 0);
        const status = this.getStatus(repLatency);

        const wsDisplay = safeWsPing >= 0 ? `${safeWsPing}ms` : 'Connecting...';
        const responseDisplay = responseMs !== null && responseMs !== undefined ? `${responseMs}ms` : 'Measuring...';
        const lavalinkDisplay = lavalink?.text || '🔴 Offline';
        const uptimeDisplay = uptime || this.getUptimeString();

        const embed = new EmbedBuilder()
            .setTitle('🏓 Pong!')
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .setDescription(
                `**WebSocket:** \`${wsDisplay}\`\n` +
                `**Response:** \`${responseDisplay}\`\n` +
                `**Lavalink:** ${lavalinkDisplay}\n` +
                `**Uptime:** \`${uptimeDisplay}\`\n\n` +
                `**Status:** ${status.text}`
            )
            .setFooter({ text: 'Swarika • System Latency' })
            .setTimestamp();

        return embed;
    }
}

// Export singleton instance
module.exports = new PingService();
