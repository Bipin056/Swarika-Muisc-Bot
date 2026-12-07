/**
 * Swarika™ — YouTube Playback Health Monitor & Degraded-Mode Controller
 * Runs a silent test lookup at startup and every 30 minutes.
 * Automatically prefers SoundCloud search for plain-text queries when YouTube is degraded.
 */

const fs = require('fs');
const path = require('path');
const Logger = require('./utils/Logger');
const config = require('../config');

class YouTubeHealthMonitor {
    constructor() {
        this.degraded = false;
        this.lastSuccessAt = null;
        this.lastFailureAt = null;
        this.lastFailureReason = null;
        this.lastCheckAt = null;
        this.pluginVersion = null;
        this.activeClients = [];
        this.monitorInterval = null;
        this._warnedDegraded = false;
        this._loadAppConfigMetadata();
    }

    _loadAppConfigMetadata() {
        try {
            const ymlPath = path.join(__dirname, '..', 'application.yml');
            if (!fs.existsSync(ymlPath)) return;
            const raw = fs.readFileSync(ymlPath, 'utf8');
            const verMatch = /youtube-plugin:([^\s"']+)/.exec(raw);
            if (verMatch) this.pluginVersion = verMatch[1];

            const clientsBlock = /clients:\s*\n((?:\s*-\s*[A-Z0-9_]+\s*\n?)+)/i.exec(raw);
            if (clientsBlock) {
                this.activeClients = clientsBlock[1]
                    .split('\n')
                    .map(l => l.replace(/^\s*-\s*/, '').trim())
                    .filter(Boolean);
            }
        } catch (_) {}
    }

    isDegraded() {
        return this.degraded;
    }

    recordSuccess(source = 'youtube') {
        const wasDegraded = this.degraded;
        this.lastSuccessAt = Date.now();
        this.degraded = false;
        this._warnedDegraded = false;
        if (wasDegraded) {
            Logger.info('YouTubeHealth', `YouTube playback recovered (${source}); restoring normal search priority.`);
        }
    }

    recordFailure(reason = 'Unknown YouTube failure') {
        this.lastFailureAt = Date.now();
        this.lastFailureReason = String(reason || 'Unknown error').slice(0, 220);
        this.degraded = true;
        if (!this._warnedDegraded) {
            this._warnedDegraded = true;
            Logger.warn('YouTubeHealth', `YouTube is failing (${this.lastFailureReason}); preferring SoundCloud search for plain-text queries until it recovers.`);
        }
    }

    async refreshLavalinkPluginInfo() {
        try {
            const LavalinkManager = require('./LavalinkManager');
            if (!LavalinkManager.isNodeReady()) return;
            const node = LavalinkManager.getNode();
            if (!node) return;
            const protocol = node.options?.secure ? 'https' : 'http';
            const url = `${protocol}://${node.options?.url || `${LavalinkManager.nodeConfig.host}:${LavalinkManager.nodeConfig.port}`}/v4/info`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4000);
            try {
                const res = await fetch(url, {
                    headers: { Authorization: LavalinkManager.nodeConfig.password || '' },
                    signal: controller.signal
                });
                if (res.ok) {
                    const info = await res.json();
                    const ytPlugin = (info.plugins || []).find(p => String(p.name || '').toLowerCase().includes('youtube'));
                    if (ytPlugin?.version) this.pluginVersion = ytPlugin.version;
                }
            } finally {
                clearTimeout(timer);
            }
        } catch (_) {}
    }

    async runHealthCheck() {
        this.lastCheckAt = Date.now();
        try {
            const LavalinkManager = require('./LavalinkManager');
            if (LavalinkManager.isNodeReady()) {
                await this.refreshLavalinkPluginInfo();
                const res = await Promise.race([
                    LavalinkManager.resolve('ytsearch:lofi hip hop'),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('Lavalink YouTube health-check timeout')), 6000))
                ]);
                const hasTracks = res && (
                    (Array.isArray(res.data) && res.data.length > 0) ||
                    (Array.isArray(res.data?.tracks) && res.data.tracks.length > 0) ||
                    (Array.isArray(res.tracks) && res.tracks.length > 0)
                );
                if (hasTracks) {
                    this.recordSuccess('lavalink-youtube');
                    return true;
                }
                const errMsg = res?.data?.message || res?.loadType || 'Empty YouTube search result';
                this.recordFailure(errMsg);
                return false;
            }

            // Lavalink not connected — test yt-dlp silently
            const YouTube = require('./YouTube');
            const tracks = await YouTube.searchYtDlp('lofi hip hop', 1);
            if (Array.isArray(tracks) && tracks.length > 0) {
                this.recordSuccess('yt-dlp');
                return true;
            }
            this.recordFailure('Lavalink offline and yt-dlp returned 0 results');
            return false;
        } catch (err) {
            this.recordFailure(err.message || 'YouTube health check failed');
            return false;
        }
    }

    startMonitoring() {
        if (this.monitorInterval) return;
        // Silent startup check (non-blocking)
        setTimeout(() => {
            this.runHealthCheck().catch(() => {});
        }, 3500).unref();

        // Every 30 minutes
        this.monitorInterval = setInterval(() => {
            this.runHealthCheck().catch(() => {});
        }, 30 * 60 * 1000);
        if (this.monitorInterval.unref) this.monitorInterval.unref();
    }

    stopMonitoring() {
        if (this.monitorInterval) {
            clearInterval(this.monitorInterval);
            this.monitorInterval = null;
        }
    }

    getStatus() {
        const cookiePath = process.env.YT_COOKIES_PATH || config.ytdl?.cookiesFile || '';
        const cookiesConfigured = Boolean(cookiePath && fs.existsSync(cookiePath));
        return {
            degraded: this.degraded,
            pluginVersion: this.pluginVersion || 'unknown',
            activeClients: this.activeClients.length > 0 ? this.activeClients : ['MUSIC', 'WEB', 'WEBEMBEDDED', 'ANDROID_VR', 'TVHTML5EMBEDDED'],
            lastSuccessAt: this.lastSuccessAt,
            lastFailureAt: this.lastFailureAt,
            lastFailureReason: this.lastFailureReason,
            lastCheckAt: this.lastCheckAt,
            oauthConfigured: Boolean(process.env.YT_OAUTH_REFRESH_TOKEN),
            poTokenConfigured: Boolean(process.env.YT_PO_TOKEN && process.env.YT_VISITOR_DATA),
            cookiesConfigured
        };
    }
}

module.exports = new YouTubeHealthMonitor();
