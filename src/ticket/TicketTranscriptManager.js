/**
 * Swarika — Ticket Transcript Manager
 * Generates, archives, and delivers comprehensive ticket transcripts.
 */

const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');

const TRANSCRIPTS_DIR = path.join(__dirname, '..', '..', 'database', 'transcripts');

class TicketTranscriptManager {
    constructor() {
        if (!fs.existsSync(TRANSCRIPTS_DIR)) {
            try {
                fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
            } catch (_) {}
        }
    }

    /**
     * Generates a comprehensive transcript of a ticket channel.
     * @param {object} ticket
     * @param {import('discord.js').TextChannel} [channel]
     * @param {object} [options]
     * @param {string} [options.closedBy]
     * @returns {Promise<{ content: string, filePath: string, attachment: AttachmentBuilder }>}
     */
    async generateTranscript(ticket, channel = null, options = {}) {
        let messages = [];

        if (channel && typeof channel.messages?.fetch === 'function') {
            try {
                const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
                if (fetched) {
                    messages = Array.from(fetched.values()).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
                }
            } catch (err) {
                console.error('[Transcript] Failed to fetch channel messages:', err.message);
            }
        }

        const createdAtStr = ticket.createdAt ? new Date(ticket.createdAt).toISOString() : new Date().toISOString();
        const closedAtStr = ticket.closedAt ? new Date(ticket.closedAt).toISOString() : new Date().toISOString();

        let transcriptText = `================================================================================\n`;
        transcriptText += `SWARIKA SUPPORT TICKET TRANSCRIPT\n`;
        transcriptText += `================================================================================\n`;
        transcriptText += `Ticket ID:          #${ticket.ticketId || ticket.id}\n`;
        transcriptText += `Guild ID:           ${ticket.guildId || 'N/A'}\n`;
        transcriptText += `Channel ID:         ${ticket.channelId || 'N/A'}\n`;
        transcriptText += `Creator:            ${ticket.creatorUsername || 'User'} (${ticket.creatorUserId || ticket.userId})\n`;
        transcriptText += `Category:           ${ticket.categoryName || ticket.type || 'General Support'}\n`;
        transcriptText += `Parent Category:    ${ticket.parentCategoryId || 'N/A'}\n`;
        transcriptText += `Status:             ${(ticket.status || 'CLOSED').toUpperCase()}\n`;
        transcriptText += `Created At:         ${createdAtStr}\n`;
        transcriptText += `Closed At:          ${closedAtStr}\n`;
        transcriptText += `Claimed Staff:      ${ticket.claimedByName || ticket.claimedBy || 'None'}\n`;
        transcriptText += `Closed By:          ${options.closedBy || ticket.closedBy || 'Staff'}\n`;
        transcriptText += `================================================================================\n\n`;

        // Form answers
        if (ticket.formAnswers && Object.keys(ticket.formAnswers).length > 0) {
            transcriptText += `--- SUBMITTED FORM DETAILS ---\n`;
            for (const [q, a] of Object.entries(ticket.formAnswers)) {
                transcriptText += `Q: ${q}\nA: ${a}\n\n`;
            }
            transcriptText += `------------------------------\n\n`;
        }

        // Messages log
        transcriptText += `--- CONVERSATION LOG (${messages.length} messages) ---\n\n`;
        if (messages.length > 0) {
            for (const msg of messages) {
                if (msg.author.bot && msg.embeds?.length > 0 && !msg.content) {
                    const embedTitles = msg.embeds.map(e => `[Embed: ${e.title || 'Notification'}]`).join(' ');
                    transcriptText += `[${new Date(msg.createdTimestamp).toISOString()}] ${msg.author.tag}: ${embedTitles}\n`;
                } else {
                    const attachments = msg.attachments?.size > 0 ? ` [Attachments: ${msg.attachments.map(a => a.url).join(', ')}]` : '';
                    transcriptText += `[${new Date(msg.createdTimestamp).toISOString()}] ${msg.author.tag}: ${msg.content || ''}${attachments}\n`;
                }
            }
        } else if (ticket.messages && Array.isArray(ticket.messages) && ticket.messages.length > 0) {
            for (const m of ticket.messages) {
                transcriptText += `[${new Date(m.timestamp).toISOString()}] ${m.authorName || m.authorId}: ${m.content}\n`;
            }
        } else {
            transcriptText += `(No conversation recorded)\n`;
        }
        transcriptText += `\n================================================================================\n`;
        transcriptText += `End of Transcript for #${ticket.ticketId || ticket.id}\n`;
        transcriptText += `================================================================================\n`;

        const filename = `transcript-${ticket.ticketId || ticket.id}.txt`;
        const filePath = path.join(TRANSCRIPTS_DIR, filename);

        try {
            fs.writeFileSync(filePath, transcriptText, 'utf8');
        } catch (err) {
            console.error('[Transcript] Failed to write transcript file to disk:', err.message);
        }

        const buffer = Buffer.from(transcriptText, 'utf8');
        const attachment = new AttachmentBuilder(buffer, { name: filename });

        return { content: transcriptText, filePath, attachment, filename };
    }

    /**
     * Sends the generated transcript to the configured transcript channel.
     * @param {object} ticket
     * @param {import('discord.js').Guild} guild
     * @param {string} transcriptChannelId
     * @param {AttachmentBuilder} attachment
     * @param {object} [options]
     */
    async sendToTranscriptChannel(ticket, guild, transcriptChannelId, attachment, options = {}) {
        if (!guild || !transcriptChannelId) return null;

        try {
            const channel = await guild.channels.fetch(transcriptChannelId).catch(() => null);
            if (!channel || !channel.isTextBased()) return null;

            const embed = new EmbedBuilder()
                .setColor('#2F3136')
                .setTitle(`📁 Ticket Transcript: #${ticket.ticketId || ticket.id}`)
                .addFields(
                    { name: 'Creator', value: `<@${ticket.creatorUserId || ticket.userId}>`, inline: true },
                    { name: 'Category', value: ticket.categoryName || ticket.type || 'Support', inline: true },
                    { name: 'Closed By', value: `<@${options.closedBy || ticket.closedBy || 'System'}>`, inline: true },
                    { name: 'Opened At', value: ticket.createdAt ? `<t:${Math.floor(ticket.createdAt / 1000)}:R>` : 'N/A', inline: true },
                    { name: 'Closed At', value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true },
                    { name: 'Claimed Staff', value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : 'None', inline: true }
                )
                .setFooter({ text: 'Swarika • Official Transcripts' })
                .setTimestamp();

            return await channel.send({ embeds: [embed], files: [attachment] });
        } catch (err) {
            console.error('[Transcript] Failed to deliver transcript to channel:', err.message);
            return null;
        }
    }
}

module.exports = new TicketTranscriptManager();
