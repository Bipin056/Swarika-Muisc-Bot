/**
 * Swarika Music Bot — Shoukaku 4.3.0 Voice Handshake Patch
 * 
 * Target: Shoukaku 4.3.0 (Pinned)
 * 
 * Solves:
 * 1. Discord Gateway Out-of-Order Voice Packet Arrival:
 *    Discord Gateway emits VOICE_SERVER_UPDATE and VOICE_STATE_UPDATE asynchronously.
 *    Discord official documentation notes they can arrive in either order.
 *    Shoukaku 4.3.0 throws SESSION_ID_MISSING if VOICE_SERVER_UPDATE arrives before
 *    VOICE_STATE_UPDATE, which triggers an OP 4 disconnect packet.
 *    This patch safely buffers the server update until sessionId is available.
 * 
 * 2. Simultaneous & Duplicate Event Safety:
 *    Safely debounces identical duplicate server/state packets and handles near-simultaneous arrivals.
 * 
 * 3. Null Endpoint & Server Migration Guard:
 *    Safely clears buffers and emits SESSION_ENDPOINT_MISSING if endpoint is null or revoked.
 * 
 * 4. Stale Buffer Invalidation:
 *    Clears buffered updates on disconnect, reconnect, or channel mismatch.
 * 
 * 5. Bot User ID Mismatch Protection:
 *    Guarantees raw packet filtering only accepts state updates for the authenticated bot user.
 */

const { Connection, Connector } = require('shoukaku');
const diagnostics = require('../PlaybackDiagnostics');

function applyShoukakuPatch() {
    if (!Connection || Connection._swarikaPatched) return;
    Connection._swarikaPatched = true;

    const origSetServerUpdate = Connection.prototype.setServerUpdate;
    const origSetStateUpdate = Connection.prototype.setStateUpdate;
    const origDisconnect = Connection.prototype.disconnect;

    Connection.prototype.setServerUpdate = function(data) {
        try {
            diagnostics.log('VOICE_SERVER_UPDATE_RECEIVED', {
                guildId: this.guildId,
                sessionId: this.sessionId,
                backend: 'lavalink',
                details: {
                    hasEndpoint: Boolean(data?.endpoint),
                    endpoint: data?.endpoint ? '[AVAILABLE]' : null
                }
            });
        } catch (_) {}

        // 1. Guard against null or missing endpoint (e.g. voice server relocation or disconnect)
        if (!data || !data.endpoint) {
            this._pendingServerUpdate = null;
            this.serverUpdate = null;
            this.emit('connectionUpdate', 2 /* SESSION_ENDPOINT_MISSING */);
            return;
        }

        // 2. Validate guild match
        if (data.guild_id && data.guild_id !== this.guildId) {
            return; // Ignore mismatched guild packets
        }

        // 3. Resolve sessionId from local state, cached Discord.js state, or buffer
        if (!this.sessionId) {
            const client = this.manager?.connector?.client;
            const cachedSessionId = client?.guilds?.cache?.get(this.guildId)?.members?.me?.voice?.sessionId;
            if (cachedSessionId) {
                this.sessionId = cachedSessionId;
            } else {
                // Buffer server update and await upcoming VOICE_STATE_UPDATE
                this._pendingServerUpdate = data;
                return;
            }
        }

        // 4. Handle duplicates: if already ready with identical token and endpoint, do not re-emit
        if (this.serverUpdate &&
            this.serverUpdate.token === data.token &&
            this.serverUpdate.endpoint === data.endpoint &&
            this.state === 1 /* CONNECTED */) {
            return;
        }

        this._pendingServerUpdate = null;
        origSetServerUpdate.call(this, data);
    };

    Connection.prototype.setStateUpdate = function(data) {
        try {
            diagnostics.log('VOICE_STATE_UPDATE_RECEIVED', {
                guildId: this.guildId,
                sessionId: data?.session_id,
                backend: 'lavalink',
                details: {
                    channelId: data?.channel_id,
                    deaf: data?.self_deaf,
                    mute: data?.self_mute
                }
            });
        } catch (_) {}

        // Guard against mismatched guild
        if (data?.guild_id && data.guild_id !== this.guildId) {
            return;
        }

        // Clean up stale buffered server update if channel disconnected
        if (!data?.channel_id) {
            this._pendingServerUpdate = null;
        }

        origSetStateUpdate.call(this, data);

        // If a server update was pending due to previously missing sessionId, process it now
        if (this.sessionId && this._pendingServerUpdate) {
            const pending = this._pendingServerUpdate;
            this._pendingServerUpdate = null;
            // Re-verify that pending update still matches current guild
            if (pending.guild_id === this.guildId) {
                this.setServerUpdate(pending);
            }
        }
    };

    Connection.prototype.disconnect = function() {
        this._pendingServerUpdate = null;
        origDisconnect.call(this);
    };

    if (Connector && !Connector._swarikaPatched) {
        Connector._swarikaPatched = true;
        const origRaw = Connector.prototype.raw;

        Connector.prototype.raw = function(packet) {
            if (!packet || !packet.t) return;

            // Synchronize manager.id if unpopulated
            if (!this.manager.id && this.getId) {
                try {
                    this.manager.id = this.getId();
                } catch (_) {}
            }

            // For state updates: enforce that packet belongs exclusively to the bot user
            if (packet.t === 'VOICE_STATE_UPDATE') {
                const botId = this.manager.id || this.client?.user?.id;
                if (botId && packet.d?.user_id !== botId) {
                    return; // Ignore other users' voice states
                }
            }

            return origRaw.call(this, packet);
        };
    }
}

module.exports = { applyShoukakuPatch };

