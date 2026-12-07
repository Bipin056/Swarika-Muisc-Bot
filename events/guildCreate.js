/**
 * Swarika — Official Music Bot
 * Guild Join (guildCreate) Event Handler
 * 
 * Handles:
 * - Initialize & synchronize guild data in PlatformDatabase
 * - Initialize entitlement & custom branding state
 * - Attempt to DM server owner with professional Swarika welcome message
 * - Safe error handling (DMs closed, rate limits) without blocking onboarding
 * - Deduplication protection to prevent spamming server owners
 */

const { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const chalk = require('chalk');
const config = require('../config');
const db = require('../src/PlatformDatabase');
const entitlementManager = require('../src/EntitlementManager');
const brandingManager = require('../src/CustomBrandingManager');

module.exports = {
    name: Events.GuildCreate,
    async execute(guild) {
        if (!guild || !guild.id) return;

        const botState = require('../utils/botState');
        if (botState.isBlacklistedGuild(guild.id)) {
            console.warn(chalk.yellow(`[GuildJoin] Blacklisted guild ${guild.id} (${guild.name}) — leaving immediately.`));
            await guild.leave().catch(() => {});
            return;
        }

        try {
            console.log(chalk.cyan(`[GuildJoin] Swarika joined new guild: ${guild.name} (${guild.id}) with ${guild.memberCount} members.`));

            const gId = String(guild.id);

            // 1. Save / Sync guild data in PlatformDatabase
            if (!db.data.guilds[gId]) {
                db.data.guilds[gId] = {
                    id: gId,
                    name: guild.name,
                    ownerId: guild.ownerId || null,
                    joinedAt: Date.now(),
                    branding: brandingManager.getDefaultBranding(),
                    settings: {},
                    ownerNotified: false
                };
            } else {
                db.data.guilds[gId].name = guild.name;
                db.data.guilds[gId].ownerId = guild.ownerId || db.data.guilds[gId].ownerId;
            }

            // 2. Initialize entitlement state
            entitlementManager.getGuildPremium(gId);

            // 3. Initialize custom branding state
            brandingManager.getBranding(gId);

            db.save();

            // 4. Send Owner Welcome DM (with deduplication check)
            const guildRecord = db.data.guilds[gId];
            if (!guildRecord.ownerNotified) {
                try {
                    let owner = null;
                    if (guild.ownerId) {
                        owner = await guild.fetchOwner().catch(() => null);
                    }

                    if (owner && typeof owner.send === 'function') {
                        const welcomeMessage = 
                            `✨ Thank you for choosing **Swarika**!\n\n` +
                            `**Swarika** has been successfully added to **${guild.name}**.\n\n` +
                            `🎵 Music • ⚡ Fast Search • 📋 Playlists • 🎛️ Controls • 💎 Premium\n\n` +
                            `Need help? Visit our **Support Server** or explore our **Commands**.`;

                        const supportUrl = config.bot?.supportServer || 'https://discord.gg/HmF4ysfae4';
                        const commandsUrl = `${config.bot?.website || 'https://swarika.app'}/commands`;

                        const actionRow = new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setLabel('Support Server ↗')
                                .setStyle(ButtonStyle.Link)
                                .setURL(supportUrl),
                            new ButtonBuilder()
                                .setLabel('Commands ↗')
                                .setStyle(ButtonStyle.Link)
                                .setURL(commandsUrl)
                        );

                        await owner.send({
                            content: welcomeMessage,
                            components: [actionRow]
                        });

                        guildRecord.ownerNotified = true;
                        db.save();
                        console.log(chalk.green(`[GuildJoin] Successfully sent Swarika onboarding DM to owner of ${guild.name} (${owner.user?.tag || owner.id})`));
                    }
                } catch (dmErr) {
                    console.warn(chalk.yellow(`[GuildJoin] Safe DM notice: Could not DM owner of guild ${guild.name} (${guild.id}): ${dmErr.message}`));
                    // Mark notified so we do not attempt repeatedly if DMs are disabled
                    guildRecord.ownerNotified = true;
                    db.save();
                }
            }

            console.log(chalk.green(`[GuildJoin] Onboarding completed for guild: ${guild.name} (${gId})`));

        } catch (error) {
            console.error(chalk.red(`[GuildJoin] Error handling guild join for ${guild.id}:`), error.message || error);
        }
    }
};
