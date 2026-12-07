const { SlashCommandBuilder, version: djsVersion } = require('discord.js');
const LavalinkManager = require('../src/LavalinkManager');
const PingService = require('../src/services/PingService');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('Shows bot performance, Lavalink status, and system statistics'),

    async execute(interaction, client) {
        try {
            const botClient = client || interaction.client;
            const memMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
            const activePlayers = botClient.players ? botClient.players.size : 0;
            const guilds = botClient.guilds?.cache?.size || 0;
            const wsPing = Math.round(botClient.ws?.ping ?? -1);
            const uptime = PingService.getUptimeString(botClient);
            const lavalinkStatus = LavalinkManager.getState();
            const node = LavalinkManager.getNode();
            const nodeStats = node?.stats;
            const nodeLoad = nodeStats?.cpu?.lavalinkLoad !== undefined
                ? `${(nodeStats.cpu.lavalinkLoad * 100).toFixed(1)}%`
                : 'N/A';
            const nodeLat = node?.name && LavalinkManager.nodeLatencies?.has(node.name)
                ? `${LavalinkManager.nodeLatencies.get(node.name)}ms`
                : 'N/A';
            const healthList = LavalinkManager.getNodeHealthSummary?.() || [];
            const nodeReason = healthList[0] && !healthList[0].ok ? ` (${healthList[0].reason})` : '';
            const maint = require('../utils/botState').isMaintenanceMode() ? '🛠️ ON' : '🟢 OFF';
            const ytdlpInfo = require('../src/YouTube').getHealthStatus();
            const ytdlpLabel = ytdlpInfo.version
                ? `${ytdlpInfo.version}${ytdlpInfo.outdated ? ' ⚠️' : ''}`
                : 'N/A';

            const message = [
                `**Servers:** \`${guilds}\` • **Active Players:** \`${activePlayers}\` • **Maintenance:** \`${maint}\``,
                `**Gateway Ping:** \`${wsPing >= 0 ? wsPing + 'ms' : 'N/A'}\` • **Uptime:** \`${uptime}\``,
                `**Lavalink Node:** \`${lavalinkStatus}${nodeReason}\` • **Load:** \`${nodeLoad}\` • **Latency:** \`${nodeLat}\``,
                `**yt-dlp:** \`${ytdlpLabel}\` • **JS Runtime:** \`${ytdlpInfo.jsRuntime || 'Missing'}\``,
                `**Memory (RSS):** \`${memMb} MB\` • **Node:** \`${process.version}\` • **djs:** \`v${djsVersion}\``
            ].join('\n');

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.stats,
                title: 'System Statistics',
                message,
                thumbnailUrl: ui.resolveThumbnail({ guild: interaction.guild, client: botClient })
            }));
        } catch (error) {
            console.error('[Command:Stats] Error:', error);
            await CommandGuards.replyError(interaction, 'Stats Error', 'Could not retrieve bot statistics.');
        }
    }
};
