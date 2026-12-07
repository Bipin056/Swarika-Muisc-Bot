const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const config = require('../config.js');
const YouTube = require('../src/YouTube.js');
const SpotifyManager = require('../src/SpotifyManager.js');
const LanguageManager = require('../src/LanguageManager');
const MusicEmbedManager = require('../src/MusicEmbedManager');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('search')
        .setDescription('Search music on Spotify (primary) or YouTube (fallback)')
        .addStringOption(option =>
            option.setName('query')
                .setDescription('Music name or artist to search')
                .setRequired(true)
        ),

    async execute(interaction) {
        const query = interaction.options.getString('query');
        const guildId = interaction.guild.id;
        const member = interaction.member;
        const guild = interaction.guild;

        try {
            const ui = require('../ui/components');
            const screens = require('../ui/screens');
            const Formatters = require('../src/designSystem/formatters');

            await interaction.reply(ui.createLoadingContainerPayload({
                title: 'Searching...',
                message: `Looking for \`${Formatters.escapeMarkdown(query, 100)}\``,
                requesterId: member?.id || interaction.user?.id
            }));

            const validationResult = await this.validateRequest(member, guild);
            if (!validationResult.success) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: validationResult.title || 'Playback Blocked',
                    message: validationResult.message || 'Cannot search right now.'
                }));
            }

            const SearchRouter = require('../src/services/SearchRouter');
            const searchResult = await Promise.race([
                SearchRouter.search(query, { guildId, limit: 9 }),
                new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
            ]);
            const results = (searchResult && searchResult.success) ? (searchResult.tracks || []) : [];

            if (!results || results.length === 0) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: ui.uiConfig.emojis.search,
                    title: 'Could Not Find Track',
                    message: searchResult?.timedOut
                        ? `Search timed out for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                        : `No tracks found for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                }));
            }

            if (!global.searchResults) global.searchResults = new Map();
            const savedAt = Date.now();
            global.searchResults.set(interaction.user.id, { query, results, timestamp: savedAt });
            setTimeout(() => {
                const current = global.searchResults?.get(interaction.user.id);
                if (current && current.timestamp === savedAt) global.searchResults.delete(interaction.user.id);
            }, 5 * 60 * 1000);

            await interaction.editReply(screens.createSearchPayload(results, query, guild, interaction.client));

        } catch (error) {
            console.error('[Search] execute error:', error);
            const ui = require('../ui/components');
            await interaction.editReply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Search Error',
                message: 'Failed to search for tracks.'
            })).catch(() => {});
        }
    },

    async executeMessage(message, query, client) {
        const guildId = message.guild.id;
        const member = message.member;
        const guild = message.guild;
        const ui = require('../ui/components');
        const screens = require('../ui/screens');
        const Formatters = require('../src/designSystem/formatters');

        try {
            const validationResult = await this.validateRequest(member, guild);
            if (!validationResult.success) {
                return await message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: validationResult.title || 'Playback Blocked',
                    message: validationResult.message || 'Cannot search right now.'
                }));
            }

            const searchMsg = await message.reply(ui.createLoadingContainerPayload({
                title: 'Searching...',
                message: `Looking for \`${Formatters.escapeMarkdown(query, 100)}\``,
                requesterId: member?.id
            }));

            const SearchRouter = require('../src/services/SearchRouter');
            const searchResult = await Promise.race([
                SearchRouter.search(query, { guildId, limit: 9 }),
                new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
            ]);
            const results = (searchResult && searchResult.success) ? (searchResult.tracks || []) : [];

            if (!results || results.length === 0) {
                return await searchMsg.edit(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: ui.uiConfig.emojis.search,
                    title: 'Could Not Find Track',
                    message: searchResult?.timedOut
                        ? `Search timed out for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                        : `No tracks found for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                }));
            }

            if (!global.searchResults) global.searchResults = new Map();
            const savedAt = Date.now();
            global.searchResults.set(member.user.id, { query, results, timestamp: savedAt });
            setTimeout(() => {
                const current = global.searchResults?.get(member.user.id);
                if (current && current.timestamp === savedAt) global.searchResults.delete(member.user.id);
            }, 5 * 60 * 1000);

            await searchMsg.edit(screens.createSearchPayload(results, query, guild, client));

        } catch (error) {
            console.error('[Search] executeMessage error:', error);
            await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Search Error',
                message: 'An error occurred during search.'
            })).catch(() => {});
        }
    },

    async validateRequest(member, guild) {
        if (!member.voice.channel) {
            return { success: false, title: 'Voice Channel Required', message: 'Join a voice channel first to search and play music.' };
        }
        const permissions = member.voice.channel.permissionsFor(guild.members.me);
        if (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak)) {
            return { success: false, title: 'Missing Permissions', message: 'I do not have permission to join or speak in your voice channel.' };
        }
        const botVoiceChannel = guild.members.me.voice.channel;
        if (botVoiceChannel && botVoiceChannel.id !== member.voice.channel.id) {
            return { success: false, title: 'Different Voice Channel', message: 'You must be in the same voice channel as the bot.' };
        }
        return { success: true };
    },

    async createSearchMenuPayload(userId, results, query, guildId) {
        const ui = require('../ui/components');
        const Formatters = require('../src/designSystem/formatters');
        const appEmojis = require('../config/emojis');
        const unknownTitle = await LanguageManager.getTranslation(guildId, 'commands.search.unknown_title');
        const unknownChannel = await LanguageManager.getTranslation(guildId, 'commands.search.unknown_channel');
        const unknownDuration = await LanguageManager.getTranslation(guildId, 'commands.search.unknown_duration');

        const container = ui.createContainer(ui.uiConfig.colors.primary);
        container.addTextDisplayComponents(ui.createHeader('🔎', `Search Results: ${Formatters.escapeMarkdown(query, 60)}`));

        const maxResults = Math.min(results.length, 9);
        const lines = [];
        for (let index = 0; index < maxResults; index++) {
            const result = results[index];
            const title = Formatters.escapeMarkdown(result.title || unknownTitle, 70);
            const uploader = Formatters.escapeMarkdown(result.artist || result.uploader || unknownChannel, 40);
            const duration = this.formatDuration(result?.duration, unknownDuration);
            const platformEmoji = appEmojis.getSourceEmoji(result);
            lines.push(`\`${index + 1}.\` ${platformEmoji} **${title}** • ${uploader} (\`${duration}\`)`);
        }
        container.addTextDisplayComponents(new ui.TextDisplayBuilder().setContent(ui.createBlockquoteList(lines)));

        const row1 = new ActionRowBuilder();
        const row2 = new ActionRowBuilder();
        let hasSecondRow = false;

        for (let i = 0; i < maxResults; i++) {
            const button = new ButtonBuilder()
                .setCustomId(`search_select_${i}`)
                .setLabel(`${i + 1}`)
                .setStyle(ButtonStyle.Secondary);

            if (i < 4) row1.addComponents(button);
            else if (i < 9) { row2.addComponents(button); hasSecondRow = true; }
        }

        const cancelButtonLabel = await LanguageManager.getTranslation(guildId, 'commands.search.button_cancel');
        row1.addComponents(new ButtonBuilder()
            .setCustomId('search_cancel')
            .setLabel(cancelButtonLabel || 'Cancel')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('❌'));

        container.addActionRowComponents(row1);
        if (hasSecondRow && row2.components.length > 0) {
            container.addActionRowComponents(row2);
        }
        container.addSeparatorComponents(ui.createSeparator());
        container.addTextDisplayComponents(ui.createFooter());

        if (!global.searchResults) global.searchResults = new Map();
        const savedAt = Date.now();
        global.searchResults.set(userId, { query, results, timestamp: savedAt });
        setTimeout(() => {
            const current = global.searchResults?.get(userId);
            if (current && current.timestamp === savedAt) global.searchResults.delete(userId);
        }, 5 * 60 * 1000);

        return ui.buildV2Payload(container);
    },

    async showSearchMenu(interaction, results, query, guildId) {
        const payload = await this.createSearchMenuPayload(interaction.user.id, results, query, guildId);
        await interaction.editReply(payload);
    },

    formatDuration(seconds, unknownLabel = 'Unknown') {
        if (!seconds || seconds === 0) return unknownLabel;

        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);

        if (hours > 0) {
            return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        } else {
            return `${minutes}:${secs.toString().padStart(2, '0')}`;
        }
    }
};