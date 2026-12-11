'use strict';

const crypto = require('crypto');

const MIN_EDIT_INTERVAL_MS = 2000;
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

class QueueService {
    constructor() {
        // guildId -> Map<messageId, entry>
        this.openQueues = new Map();
        // guildId -> { timer, lastEditAt }
        this.refreshState = new Map();
    }

    ensureTrackUid(track) {
        if (!track || typeof track !== 'object') return null;
        if (!track.uid) {
            track.uid = crypto.randomBytes(4).toString('hex');
        }
        return track.uid;
    }

    ensureQueueUids(player) {
        if (!player) return;
        if (player.currentTrack) this.ensureTrackUid(player.currentTrack);
        if (Array.isArray(player.queue)) {
            for (const track of player.queue) {
                this.ensureTrackUid(track);
            }
        }
    }

    findTrackIndexByUid(player, uid) {
        if (!player || !Array.isArray(player.queue) || !uid) return -1;
        for (let i = 0; i < player.queue.length; i++) {
            const t = player.queue[i];
            if (t && this.ensureTrackUid(t) === uid) return i;
        }
        return -1;
    }

    getRequesterId(track) {
        if (!track) return null;
        return track.requestedBy?.id || track.requesterId || track.requestedById || null;
    }

    getRequesterName(track, guild = null) {
        if (!track) return 'Unknown';
        const req = track.requestedBy;
        if (req && typeof req === 'object') {
            if (req.displayName) return String(req.displayName);
            if (req.user?.globalName) return String(req.user.globalName);
            if (req.user?.username) return String(req.user.username);
            if (req.username) return String(req.username);
        }
        const id = this.getRequesterId(track);
        if (id && guild?.members?.cache) {
            const cached = guild.members.cache.get(id);
            if (cached?.displayName) return String(cached.displayName);
            if (cached?.user?.username) return String(cached.user.username);
        }
        return track.requesterName || (id ? `User ${id.slice(-4)}` : 'Unknown');
    }

    canControlTrack(member, player, track = null) {
        if (!player) {
            return { allowed: false, reason: 'No active music player in this server.' };
        }
        const botVcId = player.voiceChannel?.id || player.guild?.members?.me?.voice?.channelId || null;
        const userVcId = member?.voice?.channelId || null;
        if (!botVcId || !userVcId || userVcId !== botVcId) {
            return { allowed: false, reason: 'You must be in the same voice channel as the bot.' };
        }

        const guildId = player.guild?.id || member?.guild?.id;
        const DJManager = require('../DJManager');
        if (!DJManager.isDJModeEnabled(guildId)) {
            return { allowed: true };
        }

        const userId = member?.id || member?.user?.id;
        const requesterId = this.getRequesterId(track);
        if (requesterId && userId && String(requesterId) === String(userId)) {
            return { allowed: true };
        }

        const access = require('../../utils/access');
        const AuthorizationManager = require('../AuthorizationManager');
        if (access.isTeam(userId) || AuthorizationManager.isStaff(userId) || AuthorizationManager.isBotOwner(userId)) {
            return { allowed: true };
        }

        const guildObj = player.guild || member.guild;
        if (DJManager.isDJ(member, guildObj) || DJManager.canManageDJ?.(member, guildObj)) {
            return { allowed: true };
        }

        return { allowed: false, reason: 'DJ mode is enabled. Only DJs, the track requester, or staff can modify this track.' };
    }

    async playNowByUid(player, uid) {
        const idx = this.findTrackIndexByUid(player, uid);
        if (idx === -1) return { ok: false, missing: true, message: 'This track is no longer in the queue.' };
        const [track] = player.queue.splice(idx, 1);
        player.queue.unshift(track);
        if (typeof player.skip === 'function') {
            await player.skip();
        }
        player.scheduleStatePersist?.('play-now', 100);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track, fromPosition: idx + 1, position: 0 };
    }

    moveUpByUid(player, uid) {
        const idx = this.findTrackIndexByUid(player, uid);
        if (idx === -1) return { ok: false, missing: true, message: 'This track is no longer in the queue.' };
        if (idx === 0) return { ok: false, message: 'Track is already at position 1.' };
        const [track] = player.queue.splice(idx, 1);
        player.queue.splice(idx - 1, 0, track);
        player.scheduleStatePersist?.('queue-move', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track, fromPosition: idx + 1, position: idx };
    }

    moveDownByUid(player, uid) {
        const idx = this.findTrackIndexByUid(player, uid);
        if (idx === -1) return { ok: false, missing: true, message: 'This track is no longer in the queue.' };
        if (idx >= player.queue.length - 1) return { ok: false, message: 'Track is already at the end of the queue.' };
        const [track] = player.queue.splice(idx, 1);
        player.queue.splice(idx + 1, 0, track);
        player.scheduleStatePersist?.('queue-move', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track, fromPosition: idx + 1, position: idx + 2 };
    }

    moveToTopByUid(player, uid) {
        const idx = this.findTrackIndexByUid(player, uid);
        if (idx === -1) return { ok: false, missing: true, message: 'This track is no longer in the queue.' };
        if (idx === 0) return { ok: false, message: 'Track is already at position 1.' };
        const [track] = player.queue.splice(idx, 1);
        player.queue.unshift(track);
        player.scheduleStatePersist?.('queue-move-top', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track, fromPosition: idx + 1, position: 1 };
    }

    removeByUid(player, uid) {
        const idx = this.findTrackIndexByUid(player, uid);
        if (idx === -1) return { ok: false, missing: true, message: 'This track is no longer in the queue.' };
        const [removed] = player.queue.splice(idx, 1);
        player.scheduleStatePersist?.('queue-remove', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track: removed, position: idx + 1 };
    }

    removeByPosition(player, pos) {
        if (!player || !Array.isArray(player.queue) || pos < 1 || pos > player.queue.length) {
            return { ok: false, message: `Position must be between 1 and ${player?.queue?.length || 0}.` };
        }
        const [removed] = player.queue.splice(pos - 1, 1);
        player.scheduleStatePersist?.('queue-remove', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track: removed, position: pos };
    }

    moveByPositions(player, from, to) {
        if (!player || !Array.isArray(player.queue) || player.queue.length < 2) {
            return { ok: false, message: 'Need at least 2 tracks in the queue to move positions.' };
        }
        if (from < 1 || from > player.queue.length || to < 1 || to > player.queue.length) {
            return { ok: false, message: `Positions must be between 1 and ${player.queue.length}.` };
        }
        if (from === to) {
            return { ok: false, message: 'Source and destination positions are the same.' };
        }
        const [moved] = player.queue.splice(from - 1, 1);
        player.queue.splice(to - 1, 0, moved);
        player.scheduleStatePersist?.('queue-move', 200);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, track: moved, from, to };
    }

    async jumpByPosition(player, pos) {
        if (!player || !Array.isArray(player.queue) || pos < 1 || pos > player.queue.length) {
            return { ok: false, message: `Position must be between 1 and ${player?.queue?.length || 0}.` };
        }
        const track = player.queue[pos - 1];
        const uid = this.ensureTrackUid(track);
        return await this.playNowByUid(player, uid);
    }

    clearQueue(player) {
        if (!player || !Array.isArray(player.queue) || player.queue.length === 0) {
            return { ok: false, count: 0, message: 'The queue is already empty.' };
        }
        const count = typeof player.clearQueue === 'function'
            ? player.clearQueue()
            : (player.queue.splice(0, player.queue.length).length);
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, count };
    }

    shuffleQueue(player) {
        if (!player || !Array.isArray(player.queue) || player.queue.length < 2) {
            return { ok: false, count: player?.queue?.length || 0, message: 'Need at least 2 queued tracks to shuffle.' };
        }
        if (typeof player.shuffleQueue === 'function') {
            player.shuffleQueue();
        } else {
            for (let i = player.queue.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [player.queue[i], player.queue[j]] = [player.queue[j], player.queue[i]];
            }
        }
        this.notifyQueueChanged(player.guild?.id);
        return { ok: true, count: player.queue.length };
    }

    registerOpenQueueMessage({ guildId, message, client, ownerId, page = 1 }) {
        if (!guildId || !message?.id) return;
        if (!this.openQueues.has(guildId)) {
            this.openQueues.set(guildId, new Map());
        }
        const guildMap = this.openQueues.get(guildId);
        // Keep bounded per guild
        if (guildMap.size >= 10) {
            const oldestKey = guildMap.keys().next().value;
            const old = guildMap.get(oldestKey);
            if (old?.expiryTimer) clearTimeout(old.expiryTimer);
            guildMap.delete(oldestKey);
        }

        const existing = guildMap.get(message.id);
        if (existing?.expiryTimer) clearTimeout(existing.expiryTimer);

        const entry = {
            guildId,
            message,
            client,
            ownerId: String(ownerId || '0'),
            page: Math.max(1, Number(page) || 1),
            expired: false,
            expiryTimer: null
        };
        this._resetExpiryTimer(entry);
        guildMap.set(message.id, entry);
    }

    _resetExpiryTimer(entry) {
        if (entry.expiryTimer) clearTimeout(entry.expiryTimer);
        entry.expiryTimer = setTimeout(async () => {
            entry.expired = true;
            try {
                const player = entry.client?.players?.get(entry.guildId);
                const screens = require('../../ui/screens');
                if (player) {
                    const { payload } = screens.createQueuePayload(player, entry.page, {
                        ownerId: entry.ownerId,
                        expired: true
                    });
                    await entry.message.edit(payload).catch(() => {});
                }
            } catch (_) {}
            const guildMap = this.openQueues.get(entry.guildId);
            if (guildMap) guildMap.delete(entry.message.id);
        }, INACTIVITY_TIMEOUT_MS);
        if (typeof entry.expiryTimer.unref === 'function') entry.expiryTimer.unref();
    }

    touchOpenQueue(guildId, messageId, newPage = null) {
        const entry = this.openQueues.get(guildId)?.get(messageId);
        if (!entry) return null;
        if (newPage !== null) entry.page = Math.max(1, Number(newPage) || 1);
        this._resetExpiryTimer(entry);
        return entry;
    }

    notifyQueueChanged(guildId) {
        if (!guildId) return;
        const guildMap = this.openQueues.get(guildId);
        if (!guildMap || guildMap.size === 0) return;

        let state = this.refreshState.get(guildId);
        if (!state) {
            state = { timer: null, lastEditAt: 0 };
            this.refreshState.set(guildId, state);
        }
        if (state.timer) return; // Already scheduled

        const elapsed = Date.now() - state.lastEditAt;
        const delay = Math.max(0, MIN_EDIT_INTERVAL_MS - elapsed);

        state.timer = setTimeout(async () => {
            state.timer = null;
            state.lastEditAt = Date.now();
            const map = this.openQueues.get(guildId);
            if (!map || map.size === 0) return;

            const screens = require('../../ui/screens');
            for (const [msgId, entry] of map.entries()) {
                if (entry.expired) {
                    map.delete(msgId);
                    continue;
                }
                const player = entry.client?.players?.get(guildId);
                if (!player) {
                    map.delete(msgId);
                    continue;
                }
                try {
                    const { payload, currentPage } = screens.createQueuePayload(player, entry.page, {
                        ownerId: entry.ownerId,
                        expired: false
                    });
                    entry.page = currentPage;
                    await entry.message.edit(payload);
                } catch (err) {
                    if (err?.code === 10008 || err?.status === 404) {
                        if (entry.expiryTimer) clearTimeout(entry.expiryTimer);
                        map.delete(msgId);
                    }
                }
            }
        }, delay);
        if (typeof state.timer.unref === 'function') state.timer.unref();
    }
}

module.exports = new QueueService();
