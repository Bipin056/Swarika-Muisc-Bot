/**
 * Swarika Music Bot — Playback Diagnostics & Structured Lifecycle Logger
 * 
 * Provides end-to-end tracing and correlation IDs for playback operations.
 * Captures all 24 critical lifecycle stages:
 * - PLAY_REQUEST_RECEIVED
 * - SEARCH_STARTED
 * - SEARCH_COMPLETED
 * - TRACK_RESOLUTION_STARTED
 * - TRACK_RESOLUTION_COMPLETED
 * - NODE_SELECTED
 * - NODE_READY
 * - DISCORD_VOICE_CONNECTING
 * - DISCORD_VOICE_READY
 * - VOICE_STATE_UPDATE_RECEIVED
 * - VOICE_SERVER_UPDATE_RECEIVED
 * - PLAYER_CREATED
 * - TRACK_LOAD_REQUESTED
 * - TRACK_LOAD_COMPLETED
 * - PLAY_REQUEST_SENT_TO_NODE
 * - TRACK_START_EVENT
 * - TRACK_EXCEPTION_EVENT
 * - TRACK_STUCK_EVENT
 * - TRACK_END_EVENT
 * - AUTOLEAVE_TIMER_SCHEDULED
 * - AUTOLEAVE_TIMER_CANCELLED
 * - AUTOLEAVE_EXECUTED
 * - PLAYER_DESTROYED
 * - VOICE_DISCONNECTED
 */

const { randomUUID } = require('crypto');
const chalk = require('chalk');

const LifecycleStage = Object.freeze({
    PLAY_REQUEST_RECEIVED: 'PLAY_REQUEST_RECEIVED',
    SEARCH_STARTED: 'SEARCH_STARTED',
    SEARCH_COMPLETED: 'SEARCH_COMPLETED',
    TRACK_RESOLUTION_STARTED: 'TRACK_RESOLUTION_STARTED',
    TRACK_RESOLUTION_COMPLETED: 'TRACK_RESOLUTION_COMPLETED',
    NODE_SELECTED: 'NODE_SELECTED',
    NODE_READY: 'NODE_READY',
    DISCORD_VOICE_CONNECTING: 'DISCORD_VOICE_CONNECTING',
    DISCORD_VOICE_READY: 'DISCORD_VOICE_READY',
    VOICE_STATE_UPDATE_RECEIVED: 'VOICE_STATE_UPDATE_RECEIVED',
    VOICE_SERVER_UPDATE_RECEIVED: 'VOICE_SERVER_UPDATE_RECEIVED',
    PLAYER_CREATED: 'PLAYER_CREATED',
    TRACK_LOAD_REQUESTED: 'TRACK_LOAD_REQUESTED',
    TRACK_LOAD_COMPLETED: 'TRACK_LOAD_COMPLETED',
    PLAY_REQUEST_SENT_TO_NODE: 'PLAY_REQUEST_SENT_TO_NODE',
    TRACK_START_EVENT: 'TRACK_START_EVENT',
    TRACK_EXCEPTION_EVENT: 'TRACK_EXCEPTION_EVENT',
    TRACK_STUCK_EVENT: 'TRACK_STUCK_EVENT',
    TRACK_END_EVENT: 'TRACK_END_EVENT',
    AUTOLEAVE_TIMER_SCHEDULED: 'AUTOLEAVE_TIMER_SCHEDULED',
    AUTOLEAVE_TIMER_CANCELLED: 'AUTOLEAVE_TIMER_CANCELLED',
    AUTOLEAVE_EXECUTED: 'AUTOLEAVE_EXECUTED',
    PLAYER_DESTROYED: 'PLAYER_DESTROYED',
    VOICE_DISCONNECTED: 'VOICE_DISCONNECTED'
});

class PlaybackDiagnostics {
    constructor() {
        this.enabled = true;
        this.recentLogs = [];
        this.maxLogHistory = 200;
    }

    /**
     * Generates a new correlation ID for a playback request.
     * @returns {string}
     */
    createCorrelationId() {
        return randomUUID ? randomUUID().slice(0, 8) : Math.random().toString(36).substring(2, 10);
    }

    /**
     * Sanitizes sensitive fields from any context object.
     * Strictly strips tokens, passwords, authorization headers, and URLs with keys.
     * @param {any} value
     * @returns {any}
     */
    sanitize(value) {
        if (!value || typeof value !== 'object') {
            if (typeof value === 'string') {
                return value
                    .replace(/(token|password|auth|secret|key)=([^& \s]+)/gi, '$1=[REDACTED]')
                    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]');
            }
            return value;
        }

        if (Array.isArray(value)) {
            return value.map(item => this.sanitize(item));
        }

        const clean = {};
        for (const [k, v] of Object.entries(value)) {
            const lower = k.toLowerCase();
            if (lower.includes('token') || lower.includes('password') || lower.includes('auth') ||
                lower.includes('secret') || lower.includes('authorization') || lower.includes('credential')) {
                clean[k] = '[REDACTED]';
            } else if (typeof v === 'object' && v !== null) {
                clean[k] = this.sanitize(v);
            } else if (typeof v === 'string') {
                clean[k] = this.sanitize(v);
            } else {
                clean[k] = v;
            }
        }
        return clean;
    }

    /**
     * Logs a structured lifecycle event with correlation ID.
     * 
     * @param {string} stage - From LifecycleStage
     * @param {object} context
     * @param {string} [context.correlationId]
     * @param {string} [context.guildId]
     * @param {string} [context.sessionId]
     * @param {number} [context.sessionGeneration]
     * @param {string} [context.backend]
     * @param {string} [context.node]
     * @param {string} [context.track]
     * @param {string} [context.playerState]
     * @param {number} [context.durationMs]
     * @param {string} [context.errorCategory]
     * @param {object} [context.details]
     */
    log(stage, context = {}) {
        const timestamp = new Date().toISOString();
        const correlationId = context.correlationId || context.id || 'system';
        const guildId = context.guildId || 'N/A';
        const sessionId = context.sessionId || 'N/A';
        const backend = context.backend || 'lavalink';
        const playerState = context.playerState || 'N/A';
        const duration = Number.isFinite(context.durationMs) ? `${Math.round(context.durationMs)}ms` : null;
        const errorCategory = context.errorCategory || null;

        const entry = {
            timestamp,
            stage,
            correlationId,
            guildId,
            sessionId,
            sessionGeneration: context.sessionGeneration,
            backend,
            node: context.node || null,
            track: context.track ? this.sanitize(context.track) : null,
            playerState,
            durationMs: context.durationMs,
            errorCategory,
            details: context.details ? this.sanitize(context.details) : undefined
        };

        // Maintain bounded ring buffer for diagnostics
        this.recentLogs.push(entry);
        if (this.recentLogs.length > this.maxLogHistory) {
            this.recentLogs.shift();
        }

        // Color-coded console output
        let stageColored = chalk.cyan(`[${stage}]`);
        if (stage.includes('ERROR') || stage.includes('EXCEPTION') || stage.includes('FAILED') || errorCategory) {
            stageColored = chalk.red(`[${stage}]`);
        } else if (stage.includes('READY') || stage.includes('COMPLETED') || stage.includes('START')) {
            stageColored = chalk.green(`[${stage}]`);
        } else if (stage.includes('TIMER') || stage.includes('DISCONNECT')) {
            stageColored = chalk.yellow(`[${stage}]`);
        }

        const durationPart = duration ? ` (${duration})` : '';
        const errorPart = errorCategory ? ` [Error: ${errorCategory}]` : '';
        const trackPart = entry.track ? ` "${typeof entry.track === 'string' ? entry.track : (entry.track.title || entry.track.id || '')}"` : '';

        console.log(`[${timestamp}] ${stageColored} [id:${correlationId}] [g:${guildId}] [b:${backend}] [state:${playerState}]${trackPart}${durationPart}${errorPart}`);

        return entry;
    }

    /**
     * Gets recent lifecycle entries for a guild or correlationId.
     * @param {string} [guildId]
     * @param {string} [correlationId]
     * @returns {Array<object>}
     */
    getLogs(guildId = null, correlationId = null) {
        return this.recentLogs.filter(entry => {
            if (guildId && entry.guildId !== guildId) return false;
            if (correlationId && entry.correlationId !== correlationId) return false;
            return true;
        });
    }
}

module.exports = new PlaybackDiagnostics();
module.exports.LifecycleStage = LifecycleStage;

