const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { JsonDB } = require('node-json-db');
const fs = require('fs');
const path = require('path');
const LanguageManager = require('../src/LanguageManager');
const ui = require('../ui/components');

const db = new JsonDB('database/languages', true, true, '/');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('language')
        .setDescription('Changes server language')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction, client) {
        try {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Permission Denied',
                    message: 'You need the **Manage Server** permission to change the language.',
                    ephemeral: true
                }));
            }

            const guildId = interaction.guild.id;
            let currentLang = 'en';
            try {
                currentLang = await db.getData(`/servers/${guildId}/language`);
            } catch (_) {}

            const languagesPath = path.join(__dirname, '..', 'languages');
            const languageFiles = fs.readdirSync(languagesPath).filter(file => file.endsWith('.json')).sort();

            const languages = [];
            for (const file of languageFiles) {
                const langData = JSON.parse(fs.readFileSync(path.join(languagesPath, file), 'utf8'));
                if (langData?.language?.code) {
                    languages.push({
                        code: langData.language.code,
                        name: langData.language.name,
                        flag: langData.language.flag || '🌐'
                    });
                }
            }

            const currentLangData = languages.find(l => l.code === currentLang) || { name: 'English', flag: '🇬🇧' };
            const container = ui.createContainer(ui.uiConfig.colors.primary);
            container.addTextDisplayComponents(ui.createHeader('🌐', 'Language Settings'));
            const section = ui.createTrackSection(
                `Select the preferred language for bot messages.\n\n**Current Language:** ${currentLangData.flag} **${currentLangData.name}**`,
                ui.resolveThumbnail({ guild: interaction.guild, client: client || interaction.client })
            );
            if (typeof section.setThumbnailAccessory === 'function') {
                container.addSectionComponents(section);
            } else {
                container.addTextDisplayComponents(section);
            }

            const select = new ui.StringSelectMenuBuilder()
                .setCustomId('language_v2_select')
                .setPlaceholder('Choose a language...')
                .addOptions(
                    languages.slice(0, 25).map(l => ({
                        label: l.name.slice(0, 100),
                        value: l.code,
                        emoji: l.flag,
                        default: l.code === currentLang
                    }))
                );

            container.addActionRowComponents(ui.createButtonRow([select]));
            await interaction.reply(ui.buildV2Payload(container));
        } catch (error) {
            console.error('[Command:Language] Error:', error);
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Language Error',
                message: 'Failed to open language settings.',
                ephemeral: !(interaction.deferred || interaction.replied)
            });
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(errPayload).catch(() => {});
            } else {
                await interaction.reply(errPayload).catch(() => {});
            }
        }
    },

    async handleLanguageSelection(interaction, selectedLang) {
        try {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Permission Denied',
                    message: 'You need the **Manage Server** permission to update language settings.',
                    ephemeral: true
                }));
            }

            const guildId = interaction.guild.id;
            const success = await LanguageManager.setServerLanguage(guildId, selectedLang);
            if (!success) throw new Error('Failed to save language preference');

            const selectedLangData = await LanguageManager.getLanguageData(selectedLang);
            if (!selectedLangData) throw new Error('Invalid language selected');

            await interaction.update(ui.createStatusContainerPayload({
                state: 'success',
                emoji: selectedLangData.language.flag || '🌐',
                title: 'Language Updated',
                message: `Language changed to ${selectedLangData.language.flag} **${selectedLangData.language.name}**.`
            }));
        } catch (error) {
            await interaction.update(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Language Error',
                message: 'An error occurred while changing language.'
            })).catch(() => {});
        }
    },

    async handleLanguageButton(interaction) {
        const selectedLang = interaction.customId.replace('language_', '');
        return this.handleLanguageSelection(interaction, selectedLang);
    }
};
