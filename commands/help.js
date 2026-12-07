const { SlashCommandBuilder } = require('discord.js');
const screens = require('../ui/screens');
const ui = require('../ui/components');
const GuildSettingsManager = require('../src/GuildSettingsManager');

const helpTimers = new Map();

function scheduleHelpExpiry(target, opts) {
    const msgId = target?.id || target?.interaction?.id;
    if (msgId && helpTimers.has(msgId)) {
        clearTimeout(helpTimers.get(msgId));
    }
    const timer = setTimeout(async () => {
        if (msgId) helpTimers.delete(msgId);
        try {
            const expiredPayload = screens.createHelpPayload({ ...opts, expired: true });
            if (typeof target?.edit === 'function') {
                await target.edit(expiredPayload).catch(() => {});
            } else if (typeof target?.editReply === 'function') {
                await target.editReply(expiredPayload).catch(() => {});
            }
        } catch (_) {}
    }, 2 * 60 * 1000);
    if (timer.unref) timer.unref();
    if (msgId) helpTimers.set(msgId, timer);
}

module.exports = {
    scheduleHelpExpiry,
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Shows Swarika bot commands, documentation, and features')
        .addStringOption(option =>
            option.setName('category')
                .setDescription('Command category to view')
                .setRequired(false)
                .addChoices(
                    { name: 'Music', value: 'music' },
                    { name: 'Queue', value: 'queue' },
                    { name: 'Playlists', value: 'playlists' },
                    { name: 'Favorites', value: 'favorites' },
                    { name: 'Filters', value: 'filters' },
                    { name: 'Autoplay & 24/7', value: 'autoplay247' },
                    { name: 'Premium', value: 'premium' },
                    { name: 'Settings', value: 'settings' },
                    { name: 'Info', value: 'info' }
                )
        )
        .addStringOption(option =>
            option.setName('command')
                .setDescription('Specific command or module to inspect')
                .setRequired(false)
        ),

    async execute(interaction, client) {
        try {
            const category = interaction.options?.getString('category') || 'home';
            const commandQuery = interaction.options?.getString('command') || null;
            const prefix = interaction.guild ? GuildSettingsManager.getPrefix(interaction.guild.id) : '.';
            const opts = {
                client: client || interaction.client,
                guild: interaction.guild,
                userId: interaction.user.id,
                prefix,
                category,
                commandQuery
            };

            await interaction.reply(screens.createHelpPayload(opts));
            scheduleHelpExpiry(interaction, opts);
        } catch (error) {
            console.error('❌ Error executing /help slash command:', error);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Help Error',
                    message: 'An error occurred while displaying help.',
                    ephemeral: true
                })).catch(() => {});
            }
        }
    }
};
