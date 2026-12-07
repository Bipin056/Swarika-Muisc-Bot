/**
 * Swarika Music Bot — Lavalink Manager
 * Dedicated Lavalink connection & node lifecycle manager
 * 
 * Responsibilities:
 * - Connect to Lavalink using Shoukaku
 * - Manage and monitor Lavalink nodes with safe state reporting (READY, CONNECTING, UNAVAILABLE, RECONNECTING)
 * - Pre-flight reachability checks (identifies ECONNREFUSED, timeout, wrong password, etc.)
 * - Report node health and connection state
 * - Expose safe node and player access
 * - Prevent duplicate node connections
 * - Handle reconnect/disconnect lifecycle safely
 * - Provide graceful fallback when Lavalink is unavailable
 */

const { Shoukaku, Connectors, Constants } = require('shoukaku');
const chalk = require('chalk');
const net = require('net');
const config = require('../config');
const diagnostics = require('./PlaybackDiagnostics');
const { applyShoukakuPatch } = require('./patches/ShoukakuVoicePatch');

// Apply version-controlled Shoukaku 4.3.0 voice handshake patch
applyShoukakuPatch();

class LavalinkManager {
    constructor() {
        this.shoukaku = null;
        this.client = null;
        this.isInitialized = false;
        this.isConnecting = false;
        this.isReady = false;
        this.state = 'UNAVAILABLE'; // 'READY' | 'CONNECTING' | 'UNAVAILABLE' | 'RECONNECTING'
        this.lastConnectionError = null;
        this.nodeConfig = this.loadConfig();
        this.nodeConfigs = this.loadNodeConfigs();
        this.nodeLatencies = new Map(); // nodeName -> latencyMs
        this.nodeHealth = new Map();    // nodeName -> { ok, statusCode, reason, latencyMs, checkedAt }
        this.pingInterval = null;
        this.healthInterval = null;
    }

    /**
     * Loads one or more Lavalink nodes (supports LAVALINK_NODES JSON or single node env).
     */
    loadNodeConfigs() {
        const rawNodes = process.env.LAVALINK_NODES;
        if (rawNodes && rawNodes.trim()) {
            try {
                const parsed = JSON.parse(rawNodes);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    return parsed.map((n, idx) => ({
                        name: n.name || `Node-${idx + 1}`,
                        host: String(n.host || '127.0.0.1').trim(),
                        port: parseInt(n.port || '2333', 10),
                        password: String(n.password || '').trim(),
                        secure: Boolean(n.secure)
                    }));
                }
            } catch (_) {}
        }
        return [this.nodeConfig];
    }

    /**
     * Gets the internal safe connection state.
     * @returns {'READY' | 'CONNECTING' | 'UNAVAILABLE' | 'RECONNECTING'}
     */
    getState() {
        return this.state;
    }

    /**
     * Loads Lavalink node configuration from environment or config.js.
     * Never exposes credentials in logs.
     * @returns {{ name: string, host: string, port: number, password: string, secure: boolean }}
     */
    loadConfig() {
        const host = process.env.LAVALINK_HOST || '127.0.0.1';
        const port = parseInt(process.env.LAVALINK_PORT || '2333', 10);
        const password = process.env.LAVALINK_PASSWORD || '';
        const secure = (process.env.LAVALINK_SECURE || 'false').toLowerCase() === 'true';

        return {
            name: 'Main',
            host: host.trim(),
            port: isNaN(port) ? 2333 : port,
            password: password.trim(),
            secure: secure
        };
    }

    /**
     * Checks if Lavalink connection parameters are configured.
     * @returns {boolean}
     */
    isConfigured() {
        return Boolean(this.nodeConfig.host && this.nodeConfig.password);
    }

    /**
     * Pre-flight TCP reachability probe to diagnose network / server readiness
     * before initiating full Shoukaku WebSocket lifecycle.
     * @param {number} [timeoutMs=2500]
     * @returns {Promise<{ reachable: boolean, reason: string|null }>}
     */
    async probeReachability(timeoutMs = 2500) {
        if (!this.nodeConfig.host || !this.nodeConfig.port) {
            return { reachable: false, reason: 'Host or port not configured' };
        }
        return new Promise((resolve) => {
            const socket = new net.Socket();
            let resolved = false;

            const finish = (result) => {
                if (!resolved) {
                    resolved = true;
                    socket.destroy();
                    resolve(result);
                }
            };

            socket.setTimeout(timeoutMs);

            socket.once('connect', () => {
                finish({ reachable: true, reason: null });
            });

            socket.once('timeout', () => {
                finish({ reachable: false, reason: `Connection timed out (${timeoutMs}ms)` });
            });

            socket.once('error', (err) => {
                let reason = err.code || err.message;
                if (err.code === 'ECONNREFUSED' || err.code === 'EACCES') {
                    reason = 'Server not running (ECONNREFUSED)';
                } else if (err.code === 'ENOTFOUND') {
                    reason = `Host not found (${this.nodeConfig.host})`;
                } else if (err.code === 'ETIMEDOUT') {
                    reason = 'Connection timed out';
                }
                finish({ reachable: false, reason });
            });

            try {
                socket.connect(this.nodeConfig.port, this.nodeConfig.host);
            } catch (err) {
                finish({ reachable: false, reason: err.message || 'Socket error' });
            }
        });
    }

    /**
     * Initializes the connection to Lavalink.
     * Prevents duplicate instances and handles unavailable servers safely.
     * 
     * @param {import('discord.js').Client} client
     * @returns {Promise<boolean>} Whether Lavalink node is ready
     */
    async init(client) {
        if (this.isInitialized) {
            return this.isReady;
        }

        this.client = client;
        this.isInitialized = true;

        if (!this.isConfigured()) {
            this.state = 'UNAVAILABLE';
            console.log(chalk.yellow('[Lavalink] Connection failed: Configuration missing in .env or config.js'));
            console.log(chalk.yellow('[Playback] Lavalink unavailable → legacy fallback'));
            console.log(chalk.yellow('[Search] Backend: Spotify → YouTube mirror'));
            return false;
        }

        console.log(chalk.cyan(`[Lavalink] Connecting to ${this.nodeConfig.host}:${this.nodeConfig.port}...`));
        this.state = 'CONNECTING';
        this.isConnecting = true;

        // 1. Pre-flight reachability probe
        const probe = await this.probeReachability(2500);
        if (!probe.reachable) {
            this.isReady = false;
            this.isConnecting = false;
            this.state = 'UNAVAILABLE';
            this.lastConnectionError = probe.reason;
            console.log(chalk.yellow(`[Lavalink] Connection failed: ${probe.reason}`));
            console.log(chalk.yellow('[Playback] Lavalink unavailable → legacy fallback'));
            console.log(chalk.yellow('[Search] Backend: Spotify → YouTube mirror'));
            // Let Shoukaku own its bounded retry lifecycle even when startup races the server.
        }

        // 2. Reachable: connect Shoukaku
        console.log(chalk.cyan(`[Lavalink] Connecting to ${this.nodeConfig.name}...`));

        const nodes = (this.nodeConfigs && this.nodeConfigs.length > 0 ? this.nodeConfigs : [this.nodeConfig]).map(n => ({
            name: n.name,
            url: `${n.host}:${n.port}`,
            auth: n.password,
            secure: n.secure
        }));

        const options = {
            moveOnDisconnect: false,
            resume: true,
            resumeTimeout: 60,
            reconnectInterval: 5,
            reconnectTries: 5,
            restTimeout: 10
        };

        try {
            const connector = new Connectors.DiscordJS(client);
            this.shoukaku = new Shoukaku(connector, nodes, options);

            this.setupListeners();

            if (client.isReady && client.isReady()) {
                connector.ready(nodes);
            }

            return await this.waitForReady(6000);
        } catch (error) {
            this.isReady = false;
            this.isConnecting = false;
            this.state = 'UNAVAILABLE';
            const safeReason = error.message?.includes('401')
                ? 'Authentication failed (wrong password)'
                : (error.message || 'Initialization failure');
            console.log(chalk.yellow(`[Lavalink] Connection failed: ${safeReason}`));
            console.log(chalk.yellow('[Playback] Lavalink unavailable → legacy fallback'));
            console.log(chalk.yellow('[Search] Backend: Spotify → YouTube mirror'));
            return false;
        }
    }

    /**
     * Sets up event listeners for Shoukaku and Lavalink nodes.
     */
    setupListeners() {
        if (!this.shoukaku) return;

        this.shoukaku.on('ready', (name, resumed) => {
            const wasReconnecting = this.state === 'RECONNECTING';
            this.isReady = true;
            this.isConnecting = false;
            this.state = 'READY';
            this.lastConnectionError = null;

            try {
                diagnostics.log('NODE_READY', {
                    node: name,
                    backend: 'lavalink',
                    details: { resumed: Boolean(resumed) }
                });
            } catch (_) {}

            if (wasReconnecting) {
                console.log(chalk.green(`✅ [Lavalink] Node "${name}" reconnected (resumed=${Boolean(resumed)})`));
                if (!resumed && this.client?.players) {
                    this.recoverPlayersAfterReconnect().catch(err => {
                        console.error(chalk.red('[Lavalink] Error recovering players after reconnect:'), err?.message || err);
                    });
                }
            } else {
                console.log(chalk.green(`[Lavalink] Node "${name}" connected`));
                console.log(chalk.green('✅ [Lavalink] Main connected'));
                console.log(chalk.green('✅ [Lavalink] REST ready'));
                console.log(chalk.green('✅ [Lavalink] WebSocket ready'));
                console.log(chalk.cyan('[Music] Playback backend: Lavalink'));
                console.log(chalk.cyan('[Search] Backend: Spotify → validated mirror'));
                this.startPingMonitor();
            }
        });

        this.shoukaku.on('error', (name, error) => {
            let safeMsg = error?.message || String(error || '');
            if (safeMsg.includes('401') || safeMsg.includes('Unauthorized')) {
                safeMsg = 'Authentication failed (wrong password)';
            } else if (safeMsg.includes('ECONNREFUSED')) {
                safeMsg = 'Server not running (ECONNREFUSED)';
            } else if (safeMsg.includes('ETIMEDOUT')) {
                safeMsg = 'Connection timed out';
            }

            if (!this.isReady && this.isConnecting) {
                this.lastConnectionError = safeMsg;
            } else if (this.isReady) {
                console.error(chalk.red(`[Lavalink] Node error (${name}): ${safeMsg}`));
            }
        });

        this.shoukaku.on('close', (name, code, reason) => {
            this.isReady = false;
            if (this.state === 'READY') {
                this.state = 'UNAVAILABLE';
                console.log(chalk.yellow(`[Lavalink] Node connection closed (${name}, code: ${code || 'N/A'})`));
            }
        });

        this.shoukaku.on('disconnect', (name, count) => {
            this.isReady = false;
            this.isConnecting = false;
            this.state = 'UNAVAILABLE';
            console.warn('[Lavalink] Reconnect attempts exhausted; check server health before retrying.');
        });

        this.shoukaku.on('reconnecting', (name, left, interval) => {
            this.state = 'RECONNECTING';
            this.isConnecting = true;
            // Shoukaku reads this interval after emitting reconnecting, before its wait.
            const attempt = Math.max(0, this.shoukaku.options.reconnectTries - left);
            this.shoukaku.options.reconnectInterval = Math.min(30, 2 ** attempt) + Math.random();
        });
    }

    /**
     * Recovers active guild MusicPlayers after a Lavalink node restarts or reconnects without session resume.
     */
    async recoverPlayersAfterReconnect() {
        if (!this.client?.players || this.client.players.size === 0) return;
        for (const [guildId, player] of this.client.players.entries()) {
            try {
                if (!player || player._cleanedUp || !player.voiceChannel) continue;
                if (player.currentTrack && !player.paused) {
                    console.log(chalk.cyan(`[Lavalink] Recovering playback for guild ${guildId}...`));
                    player.lavalinkPlayer = null;
                    const resumePos = player.lastPlaybackPosition || 0;
                    await player.play(null, resumePos).catch(() => {});
                }
            } catch (err) {
                console.warn(chalk.yellow(`[Lavalink] Could not recover guild ${guildId}: ${err?.message || err}`));
            }
        }
    }

    /**
     * Waits for initial node readiness within timeout period.
     * If timeout expires without node becoming ready, logs diagnostic fallback message without throwing.
     * @param {number} [timeoutMs=6000]
     * @returns {Promise<boolean>}
     */
    waitForReady(timeoutMs = 6000) {
        if (this.isReady) return Promise.resolve(true);

        return new Promise(resolve => {
            let settled = false;

            const timeout = setTimeout(() => {
                if (!settled && !this.isReady) {
                    settled = true;
                    this.isConnecting = false;
                    this.state = 'UNAVAILABLE';
                    cleanup();
                    const reason = this.lastConnectionError || 'Connection timed out';
                    console.log(chalk.yellow(`[Lavalink] Connection failed: ${reason}`));
                    console.log(chalk.yellow('[Playback] Lavalink unavailable → legacy fallback'));
                    console.log(chalk.yellow('[Search] Backend: Spotify → YouTube mirror'));
                    resolve(false);
                }
            }, timeoutMs);

            const onReady = () => {
                if (!settled) {
                    settled = true;
                    cleanup();
                    resolve(true);
                }
            };

            const onError = () => {
                // Handled via timeout or reconnect exhaustion
            };

            const cleanup = () => {
                clearTimeout(timeout);
                this.shoukaku?.off('ready', onReady);
                this.shoukaku?.off('error', onError);
            };

            this.shoukaku?.once('ready', onReady);
            this.shoukaku?.once('error', onError);
        });
    }

    /**
     * Returns whether any Lavalink node is connected and ready.
     * @returns {boolean}
     */
    isNodeReady() {
        return Boolean(this.isReady && this.state === 'READY' && this.shoukaku && this.getNode());
    }

    /**
     * Resolves tracks from Lavalink REST API.
     * @param {string} identifier e.g. "ytsearch:query"
     * @returns {Promise<object|null>} Lavalink loadTracks response
     */
    async resolve(identifier, signal) {
        if (!this.isNodeReady()) return null;
        const node = this.getNode();
        if (!node) return null;
        const startTime = Date.now();
        try {
            diagnostics.log('TRACK_LOAD_REQUESTED', {
                node: node.name,
                backend: 'lavalink',
                track: identifier
            });
        } catch (_) {}

        try {
            const metrics = require('./services/PlaybackMetrics');
            const result = await metrics.measure('nativeLoadtracks', metrics.currentId(), async () => {
                if (!signal) return node.rest.resolve(identifier);
                const url = new URL(node.rest.url + '/loadtracks');
                url.searchParams.set('identifier', identifier);
                const response = await fetch(url, { signal, redirect: 'error',
                    headers: { Authorization: node.rest.auth, 'User-Agent': this.shoukaku.options.userAgent } });
                if (!response.ok) {
                    await response.body?.cancel();
                    throw new Error('Audio node request failed');
                }
                return response.json();
            });

            try {
                diagnostics.log('TRACK_LOAD_COMPLETED', {
                    node: node.name,
                    backend: 'lavalink',
                    track: identifier,
                    durationMs: Date.now() - startTime,
                    details: { loadType: result?.loadType || (result?.data ? 'v4' : 'unknown') }
                });
            } catch (_) {}

            return result;
        } catch (error) {
            try {
                diagnostics.log('TRACK_LOAD_COMPLETED', {
                    node: node.name,
                    backend: 'lavalink',
                    track: identifier,
                    durationMs: Date.now() - startTime,
                    errorCategory: error?.code || error?.message || 'SOURCE_ERROR'
                });
            } catch (_) {}
            this.lastConnectionError = 'Track resolution failed; check source plugins and node logs.';
            console.error('[Lavalink] Track resolution failed', { code: error?.code || 'SOURCE_ERROR' });
            return null;
        }
    }

    /**
     * Gets the primary or ideal Lavalink node.
     * @param {string} [name]
     * @returns {import('shoukaku').Node|null}
     */
    getNode(name = null) {
        if (!this.shoukaku) return null;
        if (name) return this.shoukaku.nodes.get(name) || null;
        // Pick lowest-latency ready node when multiple nodes are configured
        if (this.shoukaku.nodes.size > 1 && this.nodeLatencies.size > 0) {
            let bestNode = null;
            let bestLatency = Infinity;
            for (const [nName, node] of this.shoukaku.nodes.entries()) {
                if (node.state !== Constants.State.CONNECTED) continue;
                const lat = this.nodeLatencies.get(nName) ?? 9999;
                if (lat < bestLatency) {
                    bestLatency = lat;
                    bestNode = node;
                }
            }
            if (bestNode) return bestNode;
        }
        return this.shoukaku.getIdealNode() || this.shoukaku.nodes.get(this.nodeConfig.name) || this.shoukaku.nodes.values().next().value || null;
    }

    /**
     * Periodically measures REST ping latency for all connected Lavalink nodes.
     */
    startPingMonitor(intervalMs = 30000) {
        this.stopPingMonitor();
        const probeAll = async () => {
            if (!this.shoukaku) return;
            for (const [nName, node] of this.shoukaku.nodes.entries()) {
                if (node.state !== Constants.State.CONNECTED) continue;
                const start = performance.now();
                try {
                    const res = await fetch(`${node.rest.url}/version`, {
                        headers: { Authorization: node.rest.auth },
                        signal: AbortSignal.timeout(2000)
                    });
                    if (res.ok) {
                        await res.text().catch(() => {});
                        this.nodeLatencies.set(nName, Math.round(performance.now() - start));
                    }
                } catch (_) {}
            }
        };
        probeAll().catch(() => {});
        this.pingInterval = setInterval(() => probeAll().catch(() => {}), intervalMs);
        if (this.pingInterval.unref) this.pingInterval.unref();
    }

    stopPingMonitor() {
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }
    }

    async probeNodeHealth(n) {
        const protocol = n.secure ? 'https' : 'http';
        const url = `${protocol}://${n.host}:${n.port}/v4/info`;
        const start = performance.now();
        try {
            const res = await fetch(url, {
                headers: { Authorization: n.password || '' },
                signal: AbortSignal.timeout(4000)
            });
            const latencyMs = Math.round(performance.now() - start);
            if (res.ok) {
                await res.json().catch(() => {});
                this.nodeLatencies.set(n.name, latencyMs);
                const info = { ok: true, statusCode: res.status, reason: 'OK', latencyMs, checkedAt: Date.now() };
                this.nodeHealth.set(n.name, info);
                return info;
            }
            const reason = res.status === 401 || res.status === 403
                ? `Wrong Password (HTTP ${res.status})`
                : res.status === 502
                    ? 'HTTP 502 Bad Gateway'
                    : `HTTP ${res.status}`;
            const info = { ok: false, statusCode: res.status, reason, latencyMs, checkedAt: Date.now() };
            this.nodeHealth.set(n.name, info);
            console.warn(chalk.yellow(`[LavalinkHealth] ${n.name} (${n.host}:${n.port}) unhealthy: ${reason}`));
            return info;
        } catch (err) {
            const code = err?.cause?.code || err?.code || '';
            let reason = err?.message || 'Unknown error';
            if (code === 'ENOTFOUND' || /ENOTFOUND/i.test(reason)) reason = 'DNS resolution failed (ENOTFOUND)';
            else if (code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(reason)) reason = 'Connection refused (ECONNREFUSED)';
            else if (/CERT|TLS|SSL|ERR_TLS/i.test(code + reason)) reason = `TLS/SSL error (${code || reason})`;
            else if (err?.name === 'TimeoutError' || /abort|timeout/i.test(reason)) reason = 'Request timeout (4000ms)';
            const info = { ok: false, statusCode: null, reason, latencyMs: null, checkedAt: Date.now() };
            this.nodeHealth.set(n.name, info);
            console.warn(chalk.yellow(`[LavalinkHealth] ${n.name} (${n.host}:${n.port}) unreachable: ${reason}`));
            return info;
        }
    }

    async healthCheckAllNodes() {
        const configs = (this.nodeConfigs && this.nodeConfigs.length > 0) ? this.nodeConfigs : [this.nodeConfig];
        await Promise.all(configs.map(n => this.probeNodeHealth(n)));
    }

    startHealthMonitor(intervalMs = 60000) {
        if (this.healthInterval) clearInterval(this.healthInterval);
        this.healthCheckAllNodes().catch(() => {});
        this.healthInterval = setInterval(() => this.healthCheckAllNodes().catch(() => {}), intervalMs);
        if (this.healthInterval.unref) this.healthInterval.unref();
    }

    getNodeHealthSummary() {
        const configs = (this.nodeConfigs && this.nodeConfigs.length > 0) ? this.nodeConfigs : [this.nodeConfig];
        return configs.map(n => {
            const h = this.nodeHealth.get(n.name);
            return {
                name: n.name,
                host: n.host,
                port: n.port,
                secure: n.secure,
                ok: h ? h.ok : false,
                reason: h ? h.reason : 'Pending check',
                latencyMs: h?.latencyMs ?? this.nodeLatencies.get(n.name) ?? null
            };
        });
    }

    /**
     * Gets all configured Lavalink nodes.
     * @returns {Map<string, import('shoukaku').Node>}
     */
    getNodes() {
        return this.shoukaku ? this.shoukaku.nodes : new Map();
    }

    /**
     * Gets the raw Shoukaku instance.
     * @returns {Shoukaku|null}
     */
    getShoukaku() {
        return this.shoukaku;
    }

    /**
     * Gets an active Lavalink player for a guild, if one exists.
     * @param {string} guildId
     * @returns {import('shoukaku').Player|null}
     */
    getPlayer(guildId) {
        if (!this.shoukaku || !guildId) return null;
        return this.shoukaku.players.get(String(guildId)) || null;
    }

    /**
     * Returns a summary status object for health checks and debug information.
     * @returns {object}
     */
    getStatus() {
        const node = this.getNode();
        return {
            configured: this.isConfigured(),
            initialized: this.isInitialized,
            ready: this.isReady,
            state: this.state,
            nodeCount: this.shoukaku ? this.shoukaku.nodes.size : 0,
            nodeName: node ? node.name : null,
            nodeState: node ? Constants.State[node.state] || node.state : 'DISCONNECTED',
            stats: node?.stats || null
        };
    }

    /**
     * Safely disconnects Shoukaku and clears nodes.
     */
    disconnect() {
        this.stopPingMonitor();
        if (this.shoukaku) {
            try {
                this.shoukaku.removeAllListeners();
                for (const node of this.shoukaku.nodes.values()) {
                    try { node.disconnect(); } catch (_) {}
                }
            } catch (_) {}
        }
        this.isReady = false;
        this.isConnecting = false;
        this.state = 'UNAVAILABLE';
        this.isInitialized = false;
        this.shoukaku = null;
    }
}

// Export singleton instance
module.exports = new LavalinkManager();
