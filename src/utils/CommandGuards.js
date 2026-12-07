/**
 * Swarika™ — Shared Slash Command Validation & Components V2 Error Guards
 */

const DJManager = require('../DJManager');
const CommandDebouncer = require('./CommandDebouncer');
const ui = require('../../ui/components');

class CommandGuards {
    static async requirePlayerControl(interaction, client, opts = {}) {
        const { requireTrack = true, requireDJ = true, debounceMs = 600 } = opts;
        const guild = interaction.guild;
        const member = interaction.member;

        if (!guild || !member) {
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Server Only',
                message: 'This command can only be used inside a server.',
                ephemeral: true
            }));
            return { ok: false };
        }

        const player = client.players?.get(guild.id);
        if (!player || (requireTrack && !player.currentTrack)) {
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'No Active Playback',
                message: 'Nothing is currently playing. Use `/play` to start listening.',
                ephemeral: true
            }));
            return { ok: false };
        }

        if (!member.voice?.channel) {
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Voice Channel Required',
                message: 'Join a voice channel first to control playback.',
                ephemeral: true
            }));
            return { ok: false };
        }

        const botVoiceId = player.voiceChannel?.id || guild.members?.me?.voice?.channelId;
        if (botVoiceId && botVoiceId !== member.voice.channel.id) {
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Different Voice Channel',
                message: 'You must be in the same voice channel as the bot.',
                ephemeral: true
            }));
            return { ok: false };
        }

        if (requireDJ && !DJManager.canControlMusic(member, player)) {
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'DJ Permission Required',
                message: 'Only DJs, server admins, or the track requester can use this control.',
                ephemeral: true
            }));
            return { ok: false };
        }

        if (debounceMs > 0) {
            const deb = CommandDebouncer.check(`cmd:${interaction.commandName}`, guild.id, debounceMs);
            if (!deb.allowed) {
                await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Please Slow Down',
                    message: 'Wait a moment before running that command again.',
                    ephemeral: true
                }));
                return { ok: false };
            }
        }

        return { ok: true, player };
    }

    static async replyError(interaction, title, message) {
        const payload = ui.createStatusContainerPayload({
            state: 'error',
            title,
            message,
            ephemeral: true
        });
        try {
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(payload);
            } else {
                await interaction.reply(payload);
            }
        } catch (_) {}
    }
}

module.exports = CommandGuards;
