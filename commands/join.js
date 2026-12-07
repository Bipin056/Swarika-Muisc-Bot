const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const MusicPlayer = require('../src/MusicPlayer');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('join')
        .setDescription('Make the bot join your current voice channel without starting music'),

    async execute(interaction, client) {
        try {
            const member = interaction.member;
            const guild = interaction.guild;
            const voiceChannel = member?.voice?.channel;

            if (!voiceChannel) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Voice Channel Required',
                    message: 'Join a voice channel first, then use `/join`.',
                    ephemeral: true
                }));
            }

            const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
            const currentBotChannel = botMember?.voice?.channel;

            if (currentBotChannel && currentBotChannel.id === voiceChannel.id) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.music,
                    title: 'Already Connected',
                    message: `I am already connected to **${currentBotChannel.name}**.`,
                    ephemeral: true
                }));
            }

            if (currentBotChannel && currentBotChannel.id !== voiceChannel.id) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Voice Channel In Use',
                    message: `I am currently connected to **${currentBotChannel.name}**.`,
                    ephemeral: true
                }));
            }

            const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
            if (permissions && (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak))) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Missing Permissions',
                    message: 'I do not have permission to connect and speak in your voice channel.',
                    ephemeral: true
                }));
            }

            if (!client.players) client.players = new Map();
            let player = client.players.get(guild.id);
            if (!player) {
                player = new MusicPlayer(guild, interaction.channel, voiceChannel);
                client.players.set(guild.id, player);
            } else {
                player.voiceChannel = voiceChannel;
                player.textChannel = interaction.channel;
            }

            await interaction.reply(ui.createLoadingContainerPayload({
                title: 'Connecting',
                message: `Connecting to **${voiceChannel.name}**...`
            }));

            try {
                if (!player.connection && !player.lavalinkPlayer) {
                    await player.connect();
                }
            } catch (connErr) {
                console.error('[Join Slash] Failed to connect to voice channel:', connErr);
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Connection Failed',
                    message: 'Could not connect to the voice channel.'
                }));
            }

            await interaction.editReply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.music,
                title: 'Joined Voice Channel',
                message: `Connected to **${voiceChannel.name}**.`,
                thumbnailUrl: ui.resolveThumbnail({ guild, client })
            }));
        } catch (error) {
            console.error('Error in /join slash command:', error);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Join Error',
                    message: 'An unexpected error occurred while joining the voice channel.',
                    ephemeral: true
                })).catch(() => {});
            }
        }
    }
};
