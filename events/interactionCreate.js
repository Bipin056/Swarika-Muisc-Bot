/**
 * Swarika Music Bot — Unified InteractionCreate Event Handler
 * Single authoritative listener for chat input commands, buttons, and modals/selects.
 */

const { Events, MessageFlags } = require('discord.js');
const chalk = require('chalk');
const buttonHandler = require('./buttonHandler');
const modalHandler = require('./modalHandler');

module.exports = {
    name: Events.InteractionCreate,
    async execute(interaction) {
        try {
            const botState = require('../utils/botState');
            const access = require('../utils/access');
            const ui = require('../ui/components');

            if (botState.isBlacklistedUser(interaction.user?.id) || botState.isBlacklistedGuild(interaction.guild?.id)) {
                if (interaction.isAutocomplete()) {
                    return await interaction.respond([]).catch(() => {});
                }
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Access Restricted',
                    message: 'You or this server are currently blacklisted from using this bot.',
                    ephemeral: true
                })).catch(() => {});
            }

            if (botState.isMaintenanceMode() && !access.isTeam(interaction.user?.id)) {
                if (interaction.isAutocomplete()) {
                    return await interaction.respond([]).catch(() => {});
                }
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Maintenance Mode',
                    message: 'The bot is currently in maintenance mode. Please try again later.',
                    ephemeral: true
                })).catch(() => {});
            }

            // 0. Autocomplete interactions
            if (interaction.isAutocomplete()) {
                const command = interaction.client.commands.get(interaction.commandName);
                if (command && typeof command.autocomplete === 'function') {
                    await command.autocomplete(interaction, interaction.client).catch(() => {});
                }
                return;
            }

            // 1. Chat input (slash commands)
            if (interaction.isChatInputCommand()) {
                const CommandDebouncer = require('../src/utils/CommandDebouncer');
                const ui = require('../ui/components');
                const rateCheck = CommandDebouncer.check('slash', interaction.user.id, 700);
                if (!rateCheck.allowed) {
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'warning',
                        title: 'Rate Limited',
                        message: 'Please wait a moment before running another command.',
                        ephemeral: true
                    })).catch(() => {});
                }

                const command = interaction.client.commands.get(interaction.commandName);
                if (!command) {
                    const Logger = require('../src/utils/Logger');
                    Logger.warn('Interaction', `Unknown slash command received: /${interaction.commandName}`);
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'warning',
                        title: 'Unknown Command',
                        message: `Command \`/${interaction.commandName}\` is no longer available. Try redeploying commands.`,
                        ephemeral: true
                    })).catch(() => {});
                }
                try {
                    await command.execute(interaction, interaction.client);
                } catch (error) {
                    console.error(chalk.red(`❌ Error executing ${interaction.commandName}:`), error);
                    const errorPayload = ui.createStatusContainerPayload({
                        state: 'error',
                        title: 'Command Error',
                        message: 'An error occurred while executing this command.',
                        ephemeral: true
                    });
                    if (interaction.replied || interaction.deferred) {
                        await interaction.followUp(errorPayload).catch(() => {});
                    } else {
                        await interaction.reply(errorPayload).catch(() => {});
                    }
                }
                return;
            }

            // 2. Button interactions
            if (interaction.isButton()) {
                await buttonHandler.execute(interaction);
                return;
            }

            // 3. Modal Submissions & Select Menus
            if (interaction.isModalSubmit() || interaction.isStringSelectMenu() || (typeof interaction.isAnySelectMenu === 'function' && interaction.isAnySelectMenu())) {
                await modalHandler.execute(interaction);
                return;
            }
        } catch (err) {
            console.error(chalk.red('❌ Error handling interaction:'), err);
        }
    }
};
