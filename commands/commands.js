const { SlashCommandBuilder } = require('discord.js');
const helpCommand = require('./help');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('commands')
        .setDescription('Shows all Swarika bot commands, documentation, and features')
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
        return helpCommand.execute(interaction, client);
    }
};
