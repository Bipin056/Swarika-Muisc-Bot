/**
 * Swarika — Production Ticket Manager
 * Single authoritative source of truth for:
 * - Panel configuration & deployment
 * - Category configuration & routing to Discord parent categories
 * - Private ticket channel creation with atomic deduplication
 * - Explicit Discord permission overwrites (Access Roles vs Ping Role)
 * - Category modal forms & submitted response preservation
 * - Button-only ticket workflow (Claim, Unclaim, Close, Add/Remove User, Info, Rename)
 * - Persistent transcripts, audit logging & restart recovery
 * - Inactivity auto-close engine
 */

const {
    PermissionsBitField,
    PermissionFlagsBits,
    ChannelType,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    EmbedBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const crypto = require('crypto');
const db = require('./PlatformDatabase');
const authManager = require('./AuthorizationManager');
const ticketEmbedBuilder = require('./ticket/TicketEmbedBuilder');
const ticketPanelBuilder = require('./ticket/TicketPanelBuilder');
const ticketTranscriptManager = require('./ticket/TicketTranscriptManager');

// Support Server & Role IDs (configured via .env)
const OFFICIAL_SUPPORT_GUILD_ID = process.env.OFFICIAL_GUILD_ID || '';
const DEFAULT_ACCESS_ROLE_TICKET_SUPPORT = process.env.TICKET_SUPPORT_ROLE_ID || '';
const DEFAULT_ACCESS_ROLE_STAFF = process.env.STAFF_ROLE_ID || '';
const DEFAULT_PING_ROLE_ID = process.env.TICKET_PING_ROLE_ID || '';

// 11 Default Categories per Specification
const DEFAULT_CATEGORIES = [
    {
        categoryId: 'premium_purchase',
        name: 'Premium Purchase',
        description: 'Payment, upgrades, or subscription purchases',
        emoji: '💎',
        enabled: true,
        position: 1,
        parentCategoryId: null,
        channelNameFormat: 'premium-{username}',
        ticketLimit: 1,
        cooldown: 60,
        formConfig: {
            enabled: true,
            title: '💎 Premium Purchase Request',
            questions: [
                { id: 'server_id', label: 'Discord Server ID to upgrade', placeholder: 'e.g. 123456789012345678', style: TextInputStyle.Short, required: true },
                { id: 'plan', label: 'Which plan or package are you looking for?', placeholder: 'e.g. 1 Month, 1 Year, Lifetime, No-Prefix', style: TextInputStyle.Short, required: true },
                { id: 'details', label: 'Payment method or questions', placeholder: 'PayPal, UPI, Card, Crypto...', style: TextInputStyle.Paragraph, required: false }
            ]
        }
    },
    {
        categoryId: 'payment_issue',
        name: 'Payment Issue',
        description: 'Payment problems, failed orders, or billing inquiries',
        emoji: '💳',
        enabled: true,
        position: 2,
        parentCategoryId: null,
        channelNameFormat: 'payment-{username}',
        ticketLimit: 1,
        cooldown: 60,
        formConfig: {
            enabled: true,
            title: '💳 Payment Assistance',
            questions: [
                { id: 'item', label: 'What are you trying to purchase?', placeholder: 'Server Premium, Individual No-Prefix...', style: TextInputStyle.Short, required: true },
                { id: 'order_id', label: 'Order / Transaction ID if available', placeholder: 'e.g. ord_..., PayPal Transaction ID', style: TextInputStyle.Short, required: false },
                { id: 'issue', label: 'What went wrong?', placeholder: 'Describe the payment issue or error encountered', style: TextInputStyle.Paragraph, required: true }
            ]
        }
    },
    {
        categoryId: 'subscription',
        name: 'Subscription',
        description: 'Manage renewal, cancellation, or plan changes',
        emoji: '📦',
        enabled: true,
        position: 3,
        parentCategoryId: null,
        channelNameFormat: 'sub-{username}',
        ticketLimit: 1,
        cooldown: 60,
        formConfig: {
            enabled: false
        }
    },
    {
        categoryId: 'music_bug',
        name: 'Music Bug',
        description: 'Audio playback, audio stream, or song loading issues',
        emoji: '🎵',
        enabled: true,
        position: 4,
        parentCategoryId: null,
        channelNameFormat: 'music-{username}',
        ticketLimit: 2,
        cooldown: 30,
        formConfig: {
            enabled: true,
            title: '🎵 Music Issue Report',
            questions: [
                { id: 'server_id', label: 'Server ID where issue happened', placeholder: 'e.g. 123456789012345678', style: TextInputStyle.Short, required: true },
                { id: 'command', label: 'Command used', placeholder: 'e.g. .play, .skip, .volume', style: TextInputStyle.Short, required: true },
                { id: 'song', label: 'Song URL or search query', placeholder: 'URL or track name', style: TextInputStyle.Short, required: false },
                { id: 'error', label: 'What happened or error message shown?', placeholder: 'Describe audio lag, skip, or error embed', style: TextInputStyle.Paragraph, required: true }
            ]
        }
    },
    {
        categoryId: 'playback_problem',
        name: 'Playback Problem',
        description: 'Choppy audio, voice connection disconnects, or lag',
        emoji: '▶️',
        enabled: true,
        position: 5,
        parentCategoryId: null,
        channelNameFormat: 'playback-{username}',
        ticketLimit: 2,
        cooldown: 30,
        formConfig: {
            enabled: false
        }
    },
    {
        categoryId: 'bot_issue',
        name: 'Bot Issue',
        description: 'Permissions, slash commands, or bot downtime',
        emoji: '🤖',
        enabled: true,
        position: 6,
        parentCategoryId: null,
        channelNameFormat: 'bot-{username}',
        ticketLimit: 2,
        cooldown: 30,
        formConfig: {
            enabled: false
        }
    },
    {
        categoryId: 'noprefix',
        name: 'No-Prefix',
        description: 'No-Prefix setup, inquiries, or trial issues',
        emoji: '⚡',
        enabled: true,
        position: 7,
        parentCategoryId: null,
        channelNameFormat: 'noprefix-{username}',
        ticketLimit: 1,
        cooldown: 60,
        formConfig: {
            enabled: true,
            title: '⚡ No-Prefix Support',
            questions: [
                { id: 'user_id', label: 'Your Discord User ID', placeholder: 'e.g. 123456789012345678', style: TextInputStyle.Short, required: true },
                { id: 'issue', label: 'What is the issue or question?', placeholder: 'Trial activation, global access, commands...', style: TextInputStyle.Paragraph, required: true }
            ]
        }
    },
    {
        categoryId: 'bug_report',
        name: 'Bug Report',
        description: 'Report a reproducible bug, glitch, or unexpected behavior',
        emoji: '🐛',
        enabled: true,
        position: 8,
        parentCategoryId: null,
        channelNameFormat: 'bug-{username}',
        ticketLimit: 2,
        cooldown: 60,
        formConfig: {
            enabled: true,
            title: '🐛 Bug Report Submission',
            questions: [
                { id: 'summary', label: 'Brief description of the bug', placeholder: 'What went wrong?', style: TextInputStyle.Short, required: true },
                { id: 'steps', label: 'Steps to reproduce the bug', placeholder: '1. Ran command...\n2. Clicked button...', style: TextInputStyle.Paragraph, required: true },
                { id: 'error_msg', label: 'Error message (if any)', placeholder: 'Exact text or code', style: TextInputStyle.Short, required: false }
            ]
        }
    },
    {
        categoryId: 'account',
        name: 'Account',
        description: 'Account recovery, ownership transfer, or credentials',
        emoji: '👤',
        enabled: true,
        position: 9,
        parentCategoryId: null,
        channelNameFormat: 'account-{username}',
        ticketLimit: 1,
        cooldown: 60,
        formConfig: {
            enabled: false
        }
    },
    {
        categoryId: 'general_support',
        name: 'General Support',
        description: 'General questions and guidance regarding Swarika',
        emoji: '📩',
        enabled: true,
        position: 10,
        parentCategoryId: null,
        channelNameFormat: 'support-{username}',
        ticketLimit: 3,
        cooldown: 30,
        formConfig: {
            enabled: true,
            title: '📩 General Support Request',
            questions: [
                { id: 'question', label: 'How can we help you today?', placeholder: 'Describe what you need assistance with...', style: TextInputStyle.Paragraph, required: true }
            ]
        }
    },
    {
        categoryId: 'other',
        name: 'Other',
        description: 'Any inquiries not covered by other categories',
        emoji: '📝',
        enabled: true,
        position: 11,
        parentCategoryId: null,
        channelNameFormat: 'ticket-{username}',
        ticketLimit: 2,
        cooldown: 30,
        formConfig: {
            enabled: false
        }
    }
];

class TicketManager {
    constructor() {
        this.db = db;
        this.authManager = authManager;
        this.embedBuilder = ticketEmbedBuilder;
        this.panelBuilder = ticketPanelBuilder;
        this.transcriptManager = ticketTranscriptManager;

        // In-flight atomic locks to prevent double-click race conditions
        // `${guildId}:${userId}` -> boolean
        this.creationLocks = new Set();

        // Claim locks: `${ticketId}` -> boolean
        this.claimLocks = new Set();

        // User cooldowns: `${guildId}:${userId}` -> timestamp
        this.userCooldowns = new Map();

        // Backward compatibility
        this.validTypes = DEFAULT_CATEGORIES.map(c => c.name);

        // Auto-close watcher
        this.autoCloseInterval = setInterval(() => this.scanAutoClose(), 5 * 60 * 1000);
        if (this.autoCloseInterval?.unref) this.autoCloseInterval.unref();
    }

    // =========================================================================
    // 1. GUILD CONFIGURATION MANAGEMENT
    // =========================================================================

    /**
     * Retrieves or initializes guild ticket configuration.
     * @param {string} guildId
     * @returns {object}
     */
    getGuildConfig(guildId) {
        if (!guildId) return null;
        const gId = String(guildId);

        if (!this.db.data.ticketConfig) this.db.data.ticketConfig = {};

        if (!this.db.data.ticketConfig[gId]) {
            this.db.data.ticketConfig[gId] = {
                guildId: gId,
                enabled: true,
                panelChannelId: null,
                transcriptChannelId: null,
                logChannelId: null,
                // Access Roles: Defaults to @Ticket Support and @Staff
                accessRoleIds: [DEFAULT_ACCESS_ROLE_TICKET_SUPPORT, DEFAULT_ACCESS_ROLE_STAFF],
                // Ping Role: Default to @Ticket Support (Can be set to Staff, custom, or 'none')
                pingRoleId: DEFAULT_PING_ROLE_ID,
                categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
                settings: {
                    maxGlobalOpenTickets: 3,
                    cooldownSeconds: 30,
                    autoCloseHours: 48,
                    warningHours: 24,
                    claimEnabled: true,
                    reopenEnabled: true,
                    deleteOnClose: false
                }
            };
            this.db.save();
        }

        const config = this.db.data.ticketConfig[gId];
        // Ensure categories list exists
        if (!Array.isArray(config.categories) || config.categories.length === 0) {
            config.categories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
            this.db.save();
        }

        return config;
    }

    /**
     * Updates ticket configuration for a guild.
     * @param {string} guildId
     * @param {object} updates
     * @returns {object}
     */
    updateGuildConfig(guildId, updates = {}) {
        const config = this.getGuildConfig(guildId);
        Object.assign(config, updates);
        this.db.save();
        return config;
    }

    // =========================================================================
    // 2. PANEL DEPLOYMENT & UPDATES
    // =========================================================================

    /**
     * Deploys or updates the public Ticket Panel in the configured Discord channel.
     * Persistent: Updates existing message if already deployed (Section 36 & 38).
     * @param {import('discord.js').Guild} guild
     * @param {string} [channelId]
     * @param {object} [panelEmbedConfig]
     * @returns {Promise<{ success: boolean, messageId?: string, channelId?: string, error?: string }>}
     */
    async deployPanel(guild, channelId = null, panelEmbedConfig = null) {
        if (!guild) return { success: false, error: 'Guild is required.' };
        const config = this.getGuildConfig(guild.id);

        const targetChannelId = channelId || config.panelChannelId;
        if (!targetChannelId) {
            return { success: false, error: 'No panel channel configured. Set one first using `.ticket setup`.' };
        }

        const channel = await guild.channels.fetch(targetChannelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return { success: false, error: `Configured panel channel (<#${targetChannelId}>) was not found or is not a text channel.` };
        }

        // Validate bot permissions in the target channel
        const permissions = channel.permissionsFor(guild.members.me);
        if (!permissions.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks
        ])) {
            return { success: false, error: `Bot lacks ViewChannel, SendMessages, or EmbedLinks permission in <#${targetChannelId}>.` };
        }

        // Build embed and category dropdowns
        const embed = this.embedBuilder.buildPanelEmbed(panelEmbedConfig || config.panelEmbed || {}, guild.client);
        const rows = this.panelBuilder.buildCategoryDropdowns(config.categories, config.dropdownPlaceholder || '🎫 Select a ticket category...');

        if (rows.length === 0) {
            return { success: false, error: 'No enabled ticket categories found. Please enable at least one category.' };
        }

        // Check if existing deployed panel message ID is stored
        const panelRecord = this.db.data.ticketPanels[guild.id];
        let sentMessage = null;

        if (panelRecord && panelRecord.messageId && panelRecord.channelId === targetChannelId) {
            try {
                const existingMsg = await channel.messages.fetch(panelRecord.messageId).catch(() => null);
                if (existingMsg) {
                    sentMessage = await existingMsg.edit({ embeds: [embed], components: rows });
                }
            } catch (_) {}
        }

        if (!sentMessage) {
            sentMessage = await channel.send({ embeds: [embed], components: rows });
        }

        // Save panel deployment record
        this.db.data.ticketPanels[guild.id] = {
            panelId: `panel_${guild.id}`,
            guildId: guild.id,
            channelId: targetChannelId,
            messageId: sentMessage.id,
            configVersion: 1,
            configuration: panelEmbedConfig || config.panelEmbed || {},
            enabled: true,
            deployedAt: Date.now(),
            updatedAt: Date.now()
        };

        config.panelChannelId = targetChannelId;
        this.db.save();

        this.db.addAuditLog('TICKET_PANEL_DEPLOYED', guild.client?.user?.id || 'Bot', guild.id, {
            channelId: targetChannelId,
            messageId: sentMessage.id
        });

        return { success: true, messageId: sentMessage.id, channelId: targetChannelId };
    }

    // =========================================================================
    // 3. TICKET CREATION & DISCORD CHANNEL ROUTING
    // =========================================================================

    /**
     * Handles ticket selection from public panel dropdown.
     * Shows modal form if category form enabled; otherwise creates channel immediately.
     * @param {import('discord.js').StringSelectMenuInteraction} interaction
     */
    async handleSelectMenuInteraction(interaction) {
        if (!interaction.isStringSelectMenu()) return;
        const selectedValue = interaction.values[0];
        if (!selectedValue || !selectedValue.startsWith('tkt_cat:')) return;

        const categoryId = selectedValue.replace('tkt_cat:', '').trim();
        const guild = interaction.guild;
        const member = interaction.member;

        if (!guild || !member) {
            return await interaction.reply({ content: '❌ Tickets can only be created inside the support server.', flags: [1 << 6] });
        }

        const config = this.getGuildConfig(guild.id);
        if (!config.enabled) {
            return await interaction.reply({ content: '⚠️ The ticket system is currently disabled by staff.', flags: [1 << 6] });
        }

        const category = config.categories.find(c => c.categoryId === categoryId);
        if (!category || category.enabled === false) {
            return await interaction.reply({ content: '❌ This ticket category is currently unavailable.', flags: [1 << 6] });
        }

        // Check active ticket limits for user
        const existingTickets = this.getUserTickets(member.id).filter(t => t.guildId === guild.id && ['open', 'in_progress', 'OPEN', 'CLAIMED'].includes(t.status));
        const maxGlobal = config.settings?.maxGlobalOpenTickets || 3;
        const maxCategory = category.ticketLimit || 1;

        if (existingTickets.length >= maxGlobal) {
            const channels = existingTickets.map(t => `<#${t.channelId}>`).join(', ');
            return await interaction.reply({
                content: `⚠️ You already have active support tickets (${channels}). Please use your existing tickets or wait until they are resolved.`,
                flags: [1 << 6]
            });
        }

        const categoryTickets = existingTickets.filter(t => t.categoryId === categoryId);
        if (categoryTickets.length >= maxCategory) {
            const existingChannel = categoryTickets[0]?.channelId ? `<#${categoryTickets[0].channelId}>` : 'your open ticket';
            return await interaction.reply({
                content: `⚠️ You already have an active ticket in **${category.name}** (${existingChannel}).`,
                flags: [1 << 6]
            });
        }

        // Cooldown check
        const cooldownKey = `${guild.id}:${member.id}`;
        const lastCreated = this.userCooldowns.get(cooldownKey) || 0;
        const cooldownSec = category.cooldown || config.settings?.cooldownSeconds || 30;
        if (Date.now() - lastCreated < cooldownSec * 1000) {
            const remaining = Math.ceil(((cooldownSec * 1000) - (Date.now() - lastCreated)) / 1000);
            return await interaction.reply({
                content: `⏳ Please wait ${remaining}s before opening another ticket.`,
                flags: [1 << 6]
            });
        }

        // If category has a Modal Form enabled, show modal
        if (category.formConfig && category.formConfig.enabled && Array.isArray(category.formConfig.questions) && category.formConfig.questions.length > 0) {
            const modal = new ModalBuilder()
                .setCustomId(`tkt_modal:${category.categoryId}`)
                .setTitle(String(category.formConfig.title || `${category.name} Details`).slice(0, 45));

            // Discord allows max 5 questions per modal
            const questions = category.formConfig.questions.slice(0, 5);
            for (const q of questions) {
                const input = new TextInputBuilder()
                    .setCustomId(`q_${q.id}`)
                    .setLabel(String(q.label || 'Details').slice(0, 45))
                    .setStyle(q.style === TextInputStyle.Short ? TextInputStyle.Short : TextInputStyle.Paragraph)
                    .setRequired(q.required !== false);

                if (q.placeholder) input.setPlaceholder(String(q.placeholder).slice(0, 100));
                modal.addComponents(new ActionRowBuilder().addComponents(input));
            }

            return await interaction.showModal(modal);
        }

        // If no modal form, create ticket immediately
        await interaction.deferReply({ flags: [1 << 6] });
        const res = await this.createTicketChannel({
            guild,
            member,
            category,
            formAnswers: {}
        });

        if (!res.success) {
            return await interaction.editReply({ content: `❌ Could not create ticket: ${res.error}` });
        }

        return await interaction.editReply({
            content: `✅ Your ticket has been created: <#${res.channel.id}>`
        });
    }

    /**
     * Handles modal submissions for category forms.
     * @param {import('discord.js').ModalSubmitInteraction} interaction
     */
    async handleModalSubmit(interaction) {
        if (!interaction.isModalSubmit()) return;
        if (!interaction.customId.startsWith('tkt_modal:')) return;

        const categoryId = interaction.customId.replace('tkt_modal:', '').trim();
        const guild = interaction.guild;
        const member = interaction.member;

        if (!guild || !member) {
            return await interaction.reply({ content: '❌ Must be submitted inside the server.', flags: [1 << 6] });
        }

        const config = this.getGuildConfig(guild.id);
        const category = config.categories.find(c => c.categoryId === categoryId);
        if (!category) {
            return await interaction.reply({ content: '❌ Category configuration not found.', flags: [1 << 6] });
        }

        // Collect answers
        const formAnswers = {};
        if (category.formConfig && Array.isArray(category.formConfig.questions)) {
            for (const q of category.formConfig.questions) {
                const rawVal = interaction.fields.getTextInputValue(`q_${q.id}`);
                formAnswers[q.label || q.id] = rawVal ? rawVal.trim() : '';
            }
        }

        await interaction.deferReply({ flags: [1 << 6] });

        const res = await this.createTicketChannel({
            guild,
            member,
            category,
            formAnswers
        });

        if (!res.success) {
            return await interaction.editReply({ content: `❌ Could not create ticket: ${res.error}` });
        }

        return await interaction.editReply({
            content: `✅ Your ticket has been created: <#${res.channel.id}>`
        });
    }

    /**
     * Creates a private Discord channel and stores the ticket atomically.
     * Prevents race conditions and double creation using atomic lock.
     * @param {object} params
     * @param {import('discord.js').Guild} params.guild
     * @param {import('discord.js').GuildMember} params.member
     * @param {object} params.category
     * @param {object} [params.formAnswers={}]
     * @returns {Promise<{ success: boolean, channel?: import('discord.js').TextChannel, ticket?: object, error?: string }>}
     */
    async createTicketChannel({ guild, member, category, formAnswers = {} }) {
        const lockKey = `${guild.id}:${member.id}`;
        if (this.creationLocks.has(lockKey)) {
            return { success: false, error: 'A ticket creation is already in progress for you. Please wait.' };
        }
        this.creationLocks.add(lockKey);

        let createdChannel = null;
        let ticketId = null;

        try {
            const config = this.getGuildConfig(guild.id);

            // 1. Verify Bot Permissions
            const me = guild.members.me;
            if (!me.permissions.has([
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.ManageRoles,
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.EmbedLinks,
                PermissionFlagsBits.AttachFiles,
                PermissionFlagsBits.ReadMessageHistory
            ])) {
                return {
                    success: false,
                    error: 'Bot is missing essential permissions (Manage Channels, Manage Roles, Embed Links).'
                };
            }

            // 2. Validate Parent Discord Category Routing (Section 11)
            let parentCategory = null;
            if (category.parentCategoryId) {
                parentCategory = await guild.channels.fetch(category.parentCategoryId).catch(() => null);
                if (!parentCategory || parentCategory.type !== ChannelType.GuildCategory) {
                    console.error(`[TicketManager] Configured parent category (${category.parentCategoryId}) not found for ${category.name}.`);
                    return {
                        success: false,
                        error: `The configured Discord parent category for **${category.name}** was not found. Please notify staff.`
                    };
                }
            }

            // 3. Resolve Channel Name (Section 17)
            const sanitizedUsername = member.user.username.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 15) || 'user';
            const catPrefix = (category.categoryId || 'ticket').slice(0, 10);
            let channelName = `${catPrefix}-${sanitizedUsername}`;
            if (category.channelNameFormat) {
                channelName = category.channelNameFormat
                    .replace('{username}', sanitizedUsername)
                    .replace('{category}', catPrefix)
                    .replace('{userId}', member.id.slice(-4));
            }
            channelName = channelName.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 95);

            // 4. Resolve Permission Overwrites (Section 16)
            // Default Access Roles: @Ticket Support and @Staff
            const accessRoleIds = (config.accessRoleIds && config.accessRoleIds.length > 0)
                ? config.accessRoleIds
                : [DEFAULT_ACCESS_ROLE_TICKET_SUPPORT, DEFAULT_ACCESS_ROLE_STAFF];

            const permissionOverwrites = [
                // Deny @everyone
                {
                    id: guild.roles.everyone.id,
                    deny: [PermissionFlagsBits.ViewChannel]
                },
                // Allow Ticket Creator
                {
                    id: member.id,
                    allow: [
                        PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory,
                        PermissionFlagsBits.AttachFiles,
                        PermissionFlagsBits.EmbedLinks
                    ]
                },
                // Allow Bot
                {
                    id: me.id,
                    allow: [
                        PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory,
                        PermissionFlagsBits.ManageChannels,
                        PermissionFlagsBits.ManageMessages,
                        PermissionFlagsBits.EmbedLinks,
                        PermissionFlagsBits.AttachFiles
                    ]
                }
            ];

            // Add Access Roles
            for (const rId of accessRoleIds) {
                const role = guild.roles.cache.get(rId);
                if (role) {
                    permissionOverwrites.push({
                        id: rId,
                        allow: [
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory,
                            PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks,
                            PermissionFlagsBits.ManageMessages
                        ]
                    });
                }
            }

            // 5. Generate Unique Ticket ID
            ticketId = `tkt_${Date.now().toString().slice(-6)}_${crypto.randomBytes(2).toString('hex')}`;

            // 6. Create Discord Channel
            createdChannel = await guild.channels.create({
                name: channelName,
                type: ChannelType.GuildText,
                parent: parentCategory ? parentCategory.id : undefined,
                permissionOverwrites,
                topic: `Swarika Ticket #${ticketId} | Creator: ${member.user.tag} (${member.id}) | Category: ${category.name}`
            });

            // 7. Store Ticket Record Atomically in DB
            const pingRoleId = config.pingRoleId || DEFAULT_PING_ROLE_ID;
            const autoCloseHours = category.autoCloseConfig?.timeoutHours || config.settings?.autoCloseHours || 48;
            const autoCloseAt = autoCloseHours > 0 ? Date.now() + (autoCloseHours * 60 * 60 * 1000) : null;

            const ticketRecord = {
                id: ticketId,
                ticketId,
                guildId: guild.id,
                channelId: createdChannel.id,
                creatorUserId: member.id,
                userId: member.id,
                creatorUsername: member.user.tag || member.user.username,
                username: member.user.tag || member.user.username,
                categoryId: category.categoryId,
                categoryName: category.name,
                type: category.name,
                subject: formAnswers['Brief description of the bug'] || formAnswers['How can we help you today?'] || `${category.name} Ticket`,
                status: 'OPEN',
                priority: ['premium_purchase', 'payment_issue'].includes(category.categoryId) ? 'high' : 'normal',
                createdAt: Date.now(),
                updatedAt: Date.now(),
                lastActivityAt: Date.now(),
                autoCloseAt,
                autoCloseWarned: false,
                closedAt: null,
                closedBy: null,
                claimedBy: null,
                claimedByName: null,
                claimedAt: null,
                parentCategoryId: parentCategory ? parentCategory.id : null,
                formAnswers,
                accessRoleIds,
                pingRoleId,
                channelName,
                participants: [member.id],
                messages: []
            };

            this.db.data.tickets[ticketId] = ticketRecord;
            this.db.save();

            // 8. Send Notification & Welcome Embed inside Channel
            // Ping Role Mention (Section 4 & 18)
            let pingContent = null;
            let pingMentionDisplay = 'none';

            if (pingRoleId && pingRoleId !== 'none') {
                const pRole = guild.roles.cache.get(pingRoleId);
                if (pRole) {
                    pingContent = `<@&${pingRoleId}>`;
                    pingMentionDisplay = `<@&${pingRoleId}>`;
                }
            }

            const welcomeEmbed = this.embedBuilder.buildWelcomeEmbed({
                ticketId,
                userId: member.id,
                categoryName: category.name,
                pingRoleMention: pingMentionDisplay,
                customConfig: category.welcomeEmbedConfig || {},
                client: guild.client
            });

            const controlRows = this.panelBuilder.buildTicketControlRows(ticketRecord);

            // Post ping and initial embeds
            if (pingContent) {
                await createdChannel.send({ content: `${pingContent} — New ticket opened by <@${member.id}>:` });
            }

            await createdChannel.send({
                embeds: [welcomeEmbed],
                components: controlRows
            });

            // Post Form Answers if submitted (Section 19)
            if (Object.keys(formAnswers).length > 0) {
                const formEmbed = this.embedBuilder.buildFormAnswersEmbed(formAnswers, category.name);
                if (formEmbed) {
                    await createdChannel.send({ embeds: [formEmbed] });
                }
            }

            // Log Audit
            this.db.addAuditLog('TICKET_CREATED', member.id, ticketId, {
                guildId: guild.id,
                channelId: createdChannel.id,
                category: category.name
            });

            this.userCooldowns.set(lockKey, Date.now());

            return { success: true, channel: createdChannel, ticket: ticketRecord };

        } catch (err) {
            console.error('[TicketManager] Ticket creation failed:', err);
            // Safe Rollback (Section 15 & 77)
            if (createdChannel && typeof createdChannel.delete === 'function') {
                await createdChannel.delete().catch(() => {});
            }
            if (ticketId && this.db.data.tickets[ticketId]) {
                delete this.db.data.tickets[ticketId];
                this.db.save();
            }
            return { success: false, error: err.message || 'Channel creation failed.' };
        } finally {
            this.creationLocks.delete(lockKey);
        }
    }

    // =========================================================================
    // 4. BUTTON INTERACTIONS (BUTTON-ONLY WORKFLOW)
    // =========================================================================

    /**
     * Centralized button interaction handler for all ticket control actions.
     * @param {import('discord.js').ButtonInteraction} interaction
     */
    async handleButtonInteraction(interaction) {
        if (!interaction.isButton()) return;
        const customId = interaction.customId;

        // Route Setup Wizard buttons
        if (customId.startsWith('tkt_setup:')) {
            return await this.handleSetupWizardButton(interaction);
        }

        if (!customId.startsWith('tkt_btn:')) return;

        const action = customId.replace('tkt_btn:', '').trim();
        const guild = interaction.guild;
        const member = interaction.member;
        const channel = interaction.channel;

        if (!guild || !member || !channel) return;

        // Find active ticket associated with this channel
        const ticket = Object.values(this.db.data.tickets).find(t => t.channelId === channel.id);
        if (!ticket) {
            return await interaction.reply({
                content: '❌ No active ticket record was found for this channel.',
                flags: [1 << 6]
            });
        }

        // Touch activity timestamp
        ticket.lastActivityAt = Date.now();
        ticket.autoCloseWarned = false;

        switch (action) {
            // =================================================================
            // 👤 CLAIM (Section 21: Button only, no command!)
            // =================================================================
            case 'claim': {
                // Verify staff permission
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({
                        content: '⛔ Only authorized support staff can claim tickets.',
                        flags: [1 << 6]
                    });
                }

                if (ticket.status === 'CLOSED' || ticket.status === 'closed') {
                    return await interaction.reply({ content: '❌ This ticket is closed.', flags: [1 << 6] });
                }

                // Race-condition lock (Section 21)
                if (this.claimLocks.has(ticket.id)) {
                    return await interaction.reply({ content: '⏳ Claim is being processed. Please wait.', flags: [1 << 6] });
                }
                this.claimLocks.add(ticket.id);

                try {
                    if (ticket.claimedBy) {
                        return await interaction.reply({
                            content: `❌ This ticket is already claimed by <@${ticket.claimedBy}>.`,
                            flags: [1 << 6]
                        });
                    }

                    ticket.claimedBy = member.id;
                    ticket.claimedByName = member.user.tag || member.user.username;
                    ticket.claimedAt = Date.now();
                    ticket.status = 'CLAIMED';
                    ticket.updatedAt = Date.now();
                    this.db.save();

                    // Update control buttons to show Unclaim enabled
                    const rows = this.panelBuilder.buildTicketControlRows(ticket);
                    if (interaction.message) {
                        await interaction.message.edit({ components: rows }).catch(() => {});
                    }

                    await channel.send({
                        content: `👤 **Ticket Claimed** by <@${member.id}> (${member.user.tag}). They will assist you with your request.`
                    });

                    await interaction.reply({ content: '✅ You have successfully claimed this ticket.', flags: [1 << 6] });

                    this.db.addAuditLog('TICKET_CLAIMED', member.id, ticket.id, { staffName: member.user.tag });
                } finally {
                    this.claimLocks.delete(ticket.id);
                }
                break;
            }

            // =================================================================
            // 🔓 UNCLAIM (Section 22)
            // =================================================================
            case 'unclaim': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({
                        content: '⛔ Only authorized support staff can unclaim tickets.',
                        flags: [1 << 6]
                    });
                }

                if (!ticket.claimedBy) {
                    return await interaction.reply({ content: '❌ This ticket is not currently claimed.', flags: [1 << 6] });
                }

                const previousClaimant = ticket.claimedBy;
                ticket.claimedBy = null;
                ticket.claimedByName = null;
                ticket.claimedAt = null;
                ticket.status = 'OPEN';
                ticket.updatedAt = Date.now();
                this.db.save();

                const rows = this.panelBuilder.buildTicketControlRows(ticket);
                if (interaction.message) {
                    await interaction.message.edit({ components: rows }).catch(() => {});
                }

                await channel.send({
                    content: `🔓 **Ticket Unclaimed** by <@${member.id}>. The ticket is now available for other staff.`
                });

                await interaction.reply({ content: '✅ Ticket unclaimed.', flags: [1 << 6] });

                this.db.addAuditLog('TICKET_UNCLAIMED', member.id, ticket.id, { previousClaimant });
                break;
            }

            // =================================================================
            // 🔒 CLOSE CONFIRMATION (Section 23)
            // =================================================================
            case 'close': {
                const isCreator = (ticket.creatorUserId || ticket.userId) === member.id;
                const isStaff = this.canStaffManageTickets(member, guild, ticket);

                if (!isCreator && !isStaff) {
                    return await interaction.reply({
                        content: '⛔ You do not have permission to close this ticket.',
                        flags: [1 << 6]
                    });
                }

                if (ticket.status === 'CLOSED' || ticket.status === 'closed') {
                    return await interaction.reply({ content: '⚠️ This ticket is already closed.', flags: [1 << 6] });
                }

                const confirmEmbed = this.embedBuilder.buildCloseConfirmationEmbed();
                const confirmRow = this.panelBuilder.buildCloseConfirmationRow();

                return await interaction.reply({
                    embeds: [confirmEmbed],
                    components: [confirmRow],
                    flags: [1 << 6]
                });
            }

            // =================================================================
            // ✅ CONFIRM CLOSE (Section 23 & 24)
            // =================================================================
            case 'close_confirm': {
                if (ticket.status === 'CLOSED' || ticket.status === 'closed') {
                    return await interaction.reply({ content: '⚠️ Ticket is already closed.', flags: [1 << 6] });
                }

                await interaction.deferUpdate();

                await this.executeTicketClose(ticket, channel, member.id);
                break;
            }

            case 'close_cancel': {
                return await interaction.reply({ content: 'Ticket closure cancelled.', flags: [1 << 6] });
            }

            // =================================================================
            // 🔓 REOPEN (Section 25)
            // =================================================================
            case 'reopen': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({
                        content: '⛔ Only authorized staff can reopen closed tickets.',
                        flags: [1 << 6]
                    });
                }

                ticket.status = 'OPEN';
                ticket.closedAt = null;
                ticket.closedBy = null;
                ticket.updatedAt = Date.now();
                ticket.lastActivityAt = Date.now();
                this.db.save();

                // Restore ticket creator permissions
                const creatorId = ticket.creatorUserId || ticket.userId;
                await channel.permissionOverwrites.edit(creatorId, {
                    ViewChannel: true,
                    SendMessages: true,
                    ReadMessageHistory: true,
                    AttachFiles: true,
                    EmbedLinks: true
                }).catch(() => {});

                // Re-send ticket control buttons
                const rows = this.panelBuilder.buildTicketControlRows(ticket);
                await channel.send({
                    content: `🔓 **Ticket Reopened** by <@${member.id}>. Conversation may now continue.`,
                    components: rows
                });

                this.db.addAuditLog('TICKET_REOPENED', member.id, ticket.id, {});
                break;
            }

            // =================================================================
            // 🗑️ DELETE (Section 24)
            // =================================================================
            case 'delete': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({
                        content: '⛔ Only authorized staff can delete tickets.',
                        flags: [1 << 6]
                    });
                }

                await interaction.reply({ content: '🗑️ Generating final transcript and deleting ticket in 5 seconds...', flags: [1 << 6] });

                // Ensure transcript exists before deletion
                try {
                    const transRes = await this.transcriptManager.generateTranscript(ticket, channel, { closedBy: member.id });
                    const config = this.getGuildConfig(guild.id);
                    if (config.transcriptChannelId) {
                        await this.transcriptManager.sendToTranscriptChannel(ticket, guild, config.transcriptChannelId, transRes.attachment, { closedBy: member.id });
                    }
                } catch (_) {}

                ticket.status = 'DELETED';
                ticket.updatedAt = Date.now();
                this.db.save();

                setTimeout(() => {
                    channel.delete().catch(() => {});
                }, 5000);

                this.db.addAuditLog('TICKET_DELETED', member.id, ticket.id, {});
                break;
            }

            // =================================================================
            // 📋 INFO (Section 28)
            // =================================================================
            case 'info': {
                const infoEmbed = this.embedBuilder.buildInfoEmbed(ticket, guild);
                return await interaction.reply({ embeds: [infoEmbed], flags: [1 << 6] });
            }

            // =================================================================
            // ➕ ADD USER (Section 26)
            // =================================================================
            case 'adduser': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({ content: '⛔ Only support staff can add users to this ticket.', flags: [1 << 6] });
                }

                const modal = new ModalBuilder()
                    .setCustomId(`tkt_action:adduser:${ticket.id}`)
                    .setTitle('➕ Add User to Ticket')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('user_id')
                                .setLabel('User ID or Mention')
                                .setPlaceholder('e.g. 123456789012345678')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                        )
                    );

                return await interaction.showModal(modal);
            }

            // =================================================================
            // ➖ REMOVE USER (Section 27)
            // =================================================================
            case 'removeuser': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({ content: '⛔ Only support staff can remove users from this ticket.', flags: [1 << 6] });
                }

                const modal = new ModalBuilder()
                    .setCustomId(`tkt_action:removeuser:${ticket.id}`)
                    .setTitle('➖ Remove User from Ticket')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('user_id')
                                .setLabel('User ID or Mention')
                                .setPlaceholder('e.g. 123456789012345678')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                        )
                    );

                return await interaction.showModal(modal);
            }

            // =================================================================
            // ✏️ RENAME (Section 29)
            // =================================================================
            case 'rename': {
                if (!this.canStaffManageTickets(member, guild, ticket)) {
                    return await interaction.reply({ content: '⛔ Only support staff can rename tickets.', flags: [1 << 6] });
                }

                const modal = new ModalBuilder()
                    .setCustomId(`tkt_action:rename:${ticket.id}`)
                    .setTitle('✏️ Rename Ticket Channel')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('new_name')
                                .setLabel('New Channel Name')
                                .setPlaceholder('e.g. resolved-john')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                        )
                    );

                return await interaction.showModal(modal);
            }
        }
    }

    /**
     * Executes ticket close workflow:
     * - Locks user permissions
     * - Generates and archives transcript
     * - Posts closed notice with Reopen/Delete buttons
     * - Dispatches audit log
     * @param {object} ticket
     * @param {import('discord.js').TextChannel} channel
     * @param {string} actorId
     */
    async executeTicketClose(ticket, channel, actorId) {
        ticket.status = 'CLOSED';
        ticket.closedAt = Date.now();
        ticket.closedBy = String(actorId);
        ticket.updatedAt = Date.now();
        this.db.save();

        const guild = channel.guild;
        const config = this.getGuildConfig(guild.id);
        const creatorId = ticket.creatorUserId || ticket.userId;

        // 1. Lock creator permissions (Deny SendMessages)
        await channel.permissionOverwrites.edit(creatorId, {
            SendMessages: false
        }).catch(() => {});

        // 2. Generate Transcript (Section 30)
        let transcriptRef = null;
        try {
            const transcriptRes = await this.transcriptManager.generateTranscript(ticket, channel, { closedBy: actorId });
            ticket.transcriptReference = transcriptRes.filename;

            // Send to configured transcript channel if available
            if (config.transcriptChannelId) {
                const sentMsg = await this.transcriptManager.sendToTranscriptChannel(ticket, guild, config.transcriptChannelId, transcriptRes.attachment, { closedBy: actorId });
                if (sentMsg) {
                    transcriptRef = sentMsg.url;
                }
            }
        } catch (err) {
            console.error('[TicketManager] Failed generating transcript on close:', err.message);
        }

        // 3. Post closed notification embed inside ticket channel
        const closedEmbed = this.embedBuilder.buildClosedNoticeEmbed(actorId, transcriptRef);
        const actionRow = this.panelBuilder.buildClosedActionRow(config.settings?.reopenEnabled !== false);

        await channel.send({ embeds: [closedEmbed], components: [actionRow] });

        // 4. Log closure
        this.db.addAuditLog('TICKET_CLOSED', actorId, ticket.id, {
            guildId: guild.id,
            channelId: channel.id,
            transcript: transcriptRef || ticket.transcriptReference
        });

        // 5. Delete on close behavior if configured
        if (config.settings?.deleteOnClose) {
            setTimeout(() => {
                channel.delete().catch(() => {});
            }, 10000);
        }
    }

    /**
     * Handles modal inputs for add user, remove user, rename.
     * @param {import('discord.js').ModalSubmitInteraction} interaction
     */
    async handleActionModalSubmit(interaction) {
        if (!interaction.isModalSubmit()) return;
        if (!interaction.customId.startsWith('tkt_action:')) return;

        const [, action, ticketId] = interaction.customId.split(':');
        const ticket = this.getTicket(ticketId);
        const channel = interaction.channel;
        const guild = interaction.guild;
        const member = interaction.member;

        if (!ticket || !channel || !guild || !member) return;

        if (action === 'adduser') {
            const rawUser = interaction.fields.getTextInputValue('user_id');
            const targetId = rawUser.replace(/[<@!>]/g, '').trim();

            const targetMember = await guild.members.fetch(targetId).catch(() => null);
            if (!targetMember) {
                return await interaction.reply({ content: '❌ User not found in this server.', flags: [1 << 6] });
            }

            await channel.permissionOverwrites.edit(targetMember.id, {
                ViewChannel: true,
                SendMessages: true,
                ReadMessageHistory: true,
                AttachFiles: true,
                EmbedLinks: true
            });

            this.addUser(ticket.id, targetMember.id, member.id);

            await channel.send({ content: `➕ <@${targetMember.id}> has been added to this ticket by <@${member.id}>.` });
            return await interaction.reply({ content: `✅ Added <@${targetMember.id}> to this ticket.`, flags: [1 << 6] });
        }

        if (action === 'removeuser') {
            const rawUser = interaction.fields.getTextInputValue('user_id');
            const targetId = rawUser.replace(/[<@!>]/g, '').trim();

            if (targetId === (ticket.creatorUserId || ticket.userId)) {
                return await interaction.reply({ content: '❌ You cannot remove the ticket creator from their own ticket.', flags: [1 << 6] });
            }

            await channel.permissionOverwrites.delete(targetId).catch(() => {});
            this.removeUser(ticket.id, targetId, member.id);

            await channel.send({ content: `➖ <@${targetId}> has been removed from this ticket by <@${member.id}>.` });
            return await interaction.reply({ content: `✅ Removed <@${targetId}> from this ticket.`, flags: [1 << 6] });
        }

        if (action === 'rename') {
            const newName = interaction.fields.getTextInputValue('new_name')
                .toLowerCase()
                .replace(/[^a-z0-9_-]/g, '')
                .slice(0, 95);

            if (!newName) {
                return await interaction.reply({ content: '❌ Invalid channel name provided.', flags: [1 << 6] });
            }

            const oldName = channel.name;
            await channel.setName(newName);
            ticket.channelName = newName;
            this.db.save();

            await channel.send({ content: `✏️ Channel renamed from \`${oldName}\` to \`${newName}\` by <@${member.id}>.` });
            return await interaction.reply({ content: `✅ Ticket channel renamed to \`${newName}\`.`, flags: [1 << 6] });
        }
    }

    // =========================================================================
    // 5. INACTIVITY AUTO-CLOSE ENGINE (Section 32 & 33)
    // =========================================================================

    /**
     * Periodic scanner checking open tickets for auto-close timeout.
     */
    async scanAutoClose() {
        if (!this.db?.data?.tickets) return;

        const now = Date.now();
        const tickets = Object.values(this.db.data.tickets).filter(t => ['OPEN', 'CLAIMED', 'open', 'in_progress'].includes(t.status));

        for (const ticket of tickets) {
            if (!ticket.autoCloseAt || now < ticket.autoCloseAt) continue;

            // Re-verify safety conditions before auto-close (Section 33)
            try {
                const guildId = ticket.guildId;
                if (!guildId) continue;

                // Only perform auto-close if bot client is initialized
                const client = global.client || this.client;
                if (!client) continue;

                const guild = client.guilds.cache.get(guildId);
                if (!guild) continue;

                const channel = await guild.channels.fetch(ticket.channelId).catch(() => null);
                if (!channel) {
                    ticket.status = 'CLOSED';
                    this.db.save();
                    continue;
                }

                // Check recent messages
                const recent = await channel.messages.fetch({ limit: 1 }).catch(() => null);
                const lastMsg = recent?.first();
                if (lastMsg && (now - lastMsg.createdTimestamp < 30 * 60 * 1000)) {
                    // Recent activity: postpone auto-close
                    ticket.lastActivityAt = lastMsg.createdTimestamp;
                    ticket.autoCloseAt = now + (24 * 60 * 60 * 1000);
                    ticket.autoCloseWarned = false;
                    this.db.save();
                    continue;
                }

                console.log(`[TicketManager] Auto-closing inactive ticket #${ticket.id} in channel ${channel.name}`);
                await channel.send({
                    content: '⚠️ **Inactivity Auto-Close:** This ticket has been automatically closed due to inactivity.'
                });
                await this.executeTicketClose(ticket, channel, client.user.id);
            } catch (err) {
                console.error(`[TicketManager] Error during auto-close check for ticket #${ticket.id}:`, err.message);
            }
        }
    }

    // =========================================================================
    // 6. PERMISSIONS HELPER
    // =========================================================================

    /**
     * Checks if member has staff authority to manage a ticket.
     * Evaluates Bot Owner, TICKET_MANAGE permission, and configured Access Roles.
     * @param {import('discord.js').GuildMember} member
     * @param {import('discord.js').Guild} guild
     * @param {object} [ticket]
     * @returns {boolean}
     */
    canStaffManageTickets(member, guild, ticket = null) {
        if (!member) return false;
        if (this.authManager.isBotOwner(member.id, member.client)) return true;
        if (this.authManager.hasPermission(member.id, 'TICKET_MANAGE')) return true;

        const config = this.getGuildConfig(guild.id);
        const accessRoleIds = ticket?.accessRoleIds || config.accessRoleIds || [DEFAULT_ACCESS_ROLE_TICKET_SUPPORT, DEFAULT_ACCESS_ROLE_STAFF];

        // Check if member possesses any access role
        return member.roles.cache.some(r => accessRoleIds.includes(r.id));
    }

    // =========================================================================
    // 7. COMPATIBILITY & QUERY API (Maintains existing interfaces)
    // =========================================================================

    getTicket(ticketId) {
        if (!ticketId) return null;
        return this.db.data.tickets[ticketId] || null;
    }

    getUserTickets(userId) {
        if (!userId) return [];
        const uId = String(userId);
        return Object.values(this.db.data.tickets)
            .filter(t => (t.creatorUserId === uId || t.userId === uId || (t.participants && t.participants.includes(uId))))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    getAllTicketsForStaff(actorId) {
        if (!this.authManager.hasPermission(actorId, 'TICKET_MANAGE') && !this.authManager.isBotOwner(actorId)) {
            throw new Error('Unauthorized: TICKET_MANAGE permission required.');
        }
        return Object.values(this.db.data.tickets).sort((a, b) => b.updatedAt - a.updatedAt);
    }

    addUser(ticketId, targetUserId, actorId) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) throw new Error('Ticket not found.');
        if (!ticket.participants) ticket.participants = [];
        const uId = String(targetUserId);
        if (!ticket.participants.includes(uId)) {
            ticket.participants.push(uId);
            ticket.updatedAt = Date.now();
            this.db.save();
        }
        return ticket;
    }

    removeUser(ticketId, targetUserId, actorId) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) throw new Error('Ticket not found.');
        if (ticket.participants) {
            const uId = String(targetUserId);
            ticket.participants = ticket.participants.filter(id => id !== uId);
            ticket.updatedAt = Date.now();
            this.db.save();
        }
        return ticket;
    }

    closeTicket(ticketId, actorId) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) throw new Error('Ticket not found.');
        ticket.status = ticket.channelId ? 'CLOSED' : 'closed';
        ticket.closedAt = Date.now();
        ticket.closedBy = String(actorId);
        ticket.updatedAt = Date.now();
        this.db.save();
        return ticket;
    }

    reopenTicket(ticketId, actorId) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) throw new Error('Ticket not found.');
        ticket.status = ticket.channelId ? 'OPEN' : 'open';
        ticket.closedAt = null;
        ticket.closedBy = null;
        ticket.updatedAt = Date.now();
        this.db.save();
        return ticket;
    }

    claimTicket(ticketId, staffId, staffName) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) throw new Error('Ticket not found.');
        ticket.claimedBy = String(staffId);
        ticket.assignedTo = String(staffId);
        ticket.claimedByName = staffName || 'Staff';
        ticket.claimedAt = Date.now();
        ticket.status = ticket.channelId ? 'CLAIMED' : 'in_progress';
        ticket.updatedAt = Date.now();
        this.db.save();
        return ticket;
    }

    createTicket(params) {
        const ticketId = `tkt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const priority = params.priority || (params.type && (params.type.includes('Payment') || params.type.includes('Billing') || params.type.includes('Premium')) ? 'high' : 'normal');
        const initialMsg = params.message ? [{
            id: `msg_${Date.now()}`,
            senderId: String(params.userId),
            senderName: params.username || 'User',
            text: params.message,
            isStaff: false,
            createdAt: Date.now()
        }] : [];

        const ticket = {
            id: ticketId,
            ticketId,
            userId: String(params.userId),
            creatorUserId: String(params.userId),
            username: params.username || 'User',
            creatorUsername: params.username || 'User',
            type: params.type || 'Other',
            categoryName: params.type || 'Other',
            subject: params.subject || 'Ticket Request',
            priority,
            status: 'open',
            guildId: params.guildId ? String(params.guildId) : null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            lastActivityAt: Date.now(),
            messages: initialMsg,
            participants: []
        };
        this.db.data.tickets[ticketId] = ticket;
        this.db.save();
        return ticket;
    }

    addMessage(ticketId, senderId, senderName, text, isStaff = false) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) return null;
        if (!ticket.messages) ticket.messages = [];
        ticket.messages.push({
            id: `msg_${Date.now()}`,
            senderId: String(senderId),
            senderName: String(senderName),
            text: String(text),
            isStaff: !!isStaff,
            createdAt: Date.now()
        });
        if (isStaff && (ticket.status === 'open' || ticket.status === 'OPEN')) {
            ticket.status = ticket.channelId ? 'CLAIMED' : 'in_progress';
        }
        ticket.updatedAt = Date.now();
        ticket.lastActivityAt = Date.now();
        this.db.save();
        return ticket;
    }

    updateStatus(ticketId, newStatus, actorId) {
        const ticket = this.getTicket(ticketId);
        if (!ticket) return null;
        ticket.status = newStatus;
        ticket.updatedAt = Date.now();
        if (newStatus.toLowerCase() === 'closed' || newStatus.toLowerCase() === 'resolved') {
            ticket.closedAt = Date.now();
            if (actorId) ticket.closedBy = String(actorId);
        }
        this.db.save();
        return ticket;
    }

    /**
     * Starts the interactive step-by-step setup wizard (Section 34 & 35).
     * @param {import('discord.js').Message} message
     * @param {import('discord.js').GuildMember} member
     */
    async startSetupWizard(message, member) {
        const guild = message.guild;
        const config = this.getGuildConfig(guild.id);

        const embed = new EmbedBuilder()
            .setTitle('🎫 Swarika Ticket Setup Wizard — Step 1 of 5')
            .setColor('#FF69B4')
            .setDescription(
                `Welcome to the **Swarika Ticket System Setup Wizard**.\n\n` +
                `**Current Status:** ${config.enabled ? '🟢 Enabled' : '🔴 Disabled'}\n` +
                `**Panel Channel:** ${config.panelChannelId ? `<#${config.panelChannelId}>` : '*(None)*'}\n` +
                `**Access Roles:** ${config.accessRoleIds?.map(r => `<@&${r}>`).join(', ') || '@Ticket Support, @Staff'}\n` +
                `**Ping Role:** ${config.pingRoleId ? (config.pingRoleId === 'none' ? 'None' : `<@&${config.pingRoleId}>`) : '@Ticket Support'}\n\n` +
                `Choose an action below to configure your support system:`
            )
            .setFooter({ text: 'Swarika • Setup Wizard' });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(config.enabled ? 'tkt_setup:toggle_off' : 'tkt_setup:toggle_on')
                .setLabel(config.enabled ? 'Disable System' : 'Enable System')
                .setStyle(config.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId('tkt_setup:set_channel')
                .setLabel('Set Current as Panel Channel')
                .setEmoji('📍')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId('tkt_setup:set_ping_role')
                .setLabel('Cycle Ping Role')
                .setEmoji('🔔')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('tkt_setup:preview')
                .setLabel('Preview Panel')
                .setEmoji('👁️')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('tkt_setup:deploy')
                .setLabel('Deploy Panel')
                .setEmoji('🚀')
                .setStyle(ButtonStyle.Success)
        );

        return await message.reply({ embeds: [embed], components: [row] });
    }

    /**
     * Handles interactive setup wizard button clicks.
     * @param {import('discord.js').ButtonInteraction} interaction
     */
    async handleSetupWizardButton(interaction) {
        if (!interaction.isButton()) return;
        const customId = interaction.customId;
        const guild = interaction.guild;
        const member = interaction.member;

        if (!guild || !member) return;

        if (!this.canStaffManageTickets(member, guild)) {
            return await interaction.reply({
                content: '⛔ Access Denied: You need ticket management permissions to run the setup wizard.',
                flags: [1 << 6]
            });
        }

        const config = this.getGuildConfig(guild.id);
        const action = customId.replace('tkt_setup:', '');

        switch (action) {
            case 'toggle_on':
                config.enabled = true;
                this.updateGuildConfig(guild.id, { enabled: true });
                return await interaction.reply({ content: '✅ Ticket system has been **Enabled**.', flags: [1 << 6] });

            case 'toggle_off':
                config.enabled = false;
                this.updateGuildConfig(guild.id, { enabled: false });
                return await interaction.reply({ content: '🛑 Ticket system has been **Disabled**.', flags: [1 << 6] });

            case 'set_channel':
                config.panelChannelId = interaction.channel.id;
                this.updateGuildConfig(guild.id, { panelChannelId: interaction.channel.id });
                return await interaction.reply({ content: `✅ Panel channel set to <#${interaction.channel.id}>.`, flags: [1 << 6] });

            case 'set_ping_role': {
                // Cycle between: Ticket Support, Staff, None
                let nextRole = DEFAULT_PING_ROLE_ID;
                if (config.pingRoleId === DEFAULT_PING_ROLE_ID) {
                    nextRole = DEFAULT_ACCESS_ROLE_STAFF; // @Staff
                } else if (config.pingRoleId === DEFAULT_ACCESS_ROLE_STAFF) {
                    nextRole = 'none'; // No Ping
                } else {
                    nextRole = DEFAULT_PING_ROLE_ID; // @Ticket Support
                }
                config.pingRoleId = nextRole;
                this.updateGuildConfig(guild.id, { pingRoleId: nextRole });
                const display = nextRole === 'none' ? 'None (No Ping)' : `<@&${nextRole}>`;
                return await interaction.reply({ content: `🔔 Ticket Ping Role updated to: **${display}**`, flags: [1 << 6] });
            }

            case 'preview': {
                const embed = this.embedBuilder.buildPanelEmbed(config.panelEmbed || {}, interaction.client);
                const rows = this.panelBuilder.buildCategoryDropdowns(config.categories, config.dropdownPlaceholder || '🎫 Select a ticket category...');
                return await interaction.reply({ content: '🔍 **Ticket Panel Preview:**', embeds: [embed], components: rows, flags: [1 << 6] });
            }

            case 'deploy': {
                const targetChannelId = config.panelChannelId || interaction.channel.id;
                const res = await this.deployPanel(guild, targetChannelId);
                if (!res.success) {
                    return await interaction.reply({ content: `❌ Failed to deploy panel: ${res.error}`, flags: [1 << 6] });
                }
                return await interaction.reply({ content: `🚀 Ticket Panel successfully deployed to <#${res.channelId}>!`, flags: [1 << 6] });
            }
        }
    }
}

module.exports = new TicketManager();
