const { SlashCommandBuilder } = require('discord.js');
const screens = require('../ui/screens');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Shows the current music queue')
        .addIntegerOption(option =>
            option.setName('page')
                .setDescription('Queue page number')
                .setMinValue(1)
                .setRequired(false)
        ),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            if (!guild) {
                return await CommandGuards.replyError(interaction, 'Server Only', 'This command can only be used in a server.');
            }

            const player = client.players?.get(guild.id) || { guild, queue: [] };
            const page = interaction.options.getInteger('page') || 1;
            const { payload, currentPage } = screens.createQueuePayload(player, page, { ownerId: interaction.user.id });
            const replyRes = await interaction.reply({ ...payload, withResponse: true });
            const msgObj = replyRes?.resource?.message || replyRes;
            if (msgObj?.id && client.players?.get(guild.id)) {
                QueueService.registerOpenQueueMessage({
                    guildId: guild.id,
                    message: msgObj,
                    client,
                    ownerId: interaction.user.id,
                    page: currentPage
                });
            }
        } catch (error) {
            console.error('[Command:Queue] Error:', error);
            await CommandGuards.replyError(interaction, 'Queue Error', 'Could not display the music queue.');
        }
    }
};
