const { SlashCommandBuilder } = require('discord.js');
const { performance } = require('perf_hooks');
const PingService = require('../src/services/PingService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('Checks Swarika bot latency and system status'),

    async execute(interaction, client) {
        try {
            const start = performance.now();
            const botClient = client || interaction.client;
            const wsPing = Math.round(botClient?.ws?.ping ?? -1);
            const lavalink = PingService.getLavalinkStatus();
            const LavalinkManager = require('../src/LavalinkManager');
            const node = LavalinkManager.getNode();
            const nodeLat = node?.name && LavalinkManager.nodeLatencies?.has(node.name)
                ? `${LavalinkManager.nodeLatencies.get(node.name)}ms`
                : 'N/A';
            const uptime = PingService.getUptimeString(botClient);
            const thumb = ui.resolveThumbnail({ guild: interaction.guild, client: botClient });

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.ping,
                title: 'Pong!',
                message: `**Gateway Ping:** \`${wsPing >= 0 ? wsPing + 'ms' : 'N/A'}\`\n**Response:** \`Measuring...\`\n**Lavalink:** \`${lavalink.statusText || 'Checking'}\` (\`${nodeLat}\`) • **Uptime:** \`${uptime}\``,
                thumbnailUrl: thumb
            }));

            const responseMs = Math.round(performance.now() - start);
            await interaction.editReply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.ping,
                title: 'Pong!',
                message: `**Gateway Ping:** \`${wsPing >= 0 ? wsPing + 'ms' : 'N/A'}\`\n**Response:** \`${responseMs}ms\`\n**Lavalink:** \`${lavalink.statusText || 'Offline'}\` (\`${nodeLat}\`) • **Uptime:** \`${uptime}\``,
                thumbnailUrl: thumb
            })).catch(() => {});
        } catch (error) {
            console.error('[Command:Ping] Error in /ping slash command:', error);
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Ping Error',
                message: 'An error occurred while calculating system latency.',
                ephemeral: true
            });
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(errPayload).catch(() => {});
            } else {
                await interaction.reply(errPayload).catch(() => {});
            }
        }
    }
};
