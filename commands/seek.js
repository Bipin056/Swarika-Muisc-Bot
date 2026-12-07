const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const Formatters = require('../src/designSystem/formatters');
const ui = require('../ui/components');

function parseTimeInput(raw) {
    const str = String(raw || '').trim();
    if (/^\d+$/.test(str)) return parseInt(str, 10);
    const parts = str.split(':').map(n => Number(n));
    if (parts.some(n => !Number.isFinite(n) || n < 0)) return NaN;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return NaN;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('seek')
        .setDescription('Seek to a timestamp in the current track (e.g. 90 or 1:30)')
        .addStringOption(option =>
            option.setName('position')
                .setDescription('Target time in seconds or mm:ss')
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const raw = interaction.options.getString('position', true);
            const seconds = parseTimeInput(raw);
            const maxDuration = Number(player.currentTrack?.duration) || 0;

            if (!Number.isFinite(seconds) || seconds < 0) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Invalid Timestamp',
                    message: 'Use seconds (e.g. `90`) or `mm:ss` (e.g. `1:30`).',
                    ephemeral: true
                }));
            }

            if (maxDuration > 0 && seconds >= maxDuration) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Out of Range',
                    message: `Track duration is \`${Formatters.formatDuration(maxDuration)}\`.`,
                    ephemeral: true
                }));
            }

            await player.seek(seconds);
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.music,
                title: 'Seeked Playback',
                message: `Jumped to \`${Formatters.formatDuration(seconds)}\`.`
            }));
        } catch (error) {
            console.error('[Command:Seek] Error:', error);
            await CommandGuards.replyError(interaction, 'Seek Error', 'Could not seek in the current track.');
        }
    }
};
