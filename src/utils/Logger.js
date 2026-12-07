/**
 * Swarika™ — Centralized Structured Logger
 * Supports log levels (debug, info, warn, error), colorized console output,
 * and persistent file output in logs/. Redacts sensitive tokens/secrets.
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

const LOG_LEVELS = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
    silent: 4
};

class Logger {
    constructor() {
        this.logsDir = path.join(__dirname, '..', '..', 'logs');
        this.appLogPath = path.join(this.logsDir, 'swarika.log');
        this.errorLogPath = path.join(this.logsDir, 'error.log');
        const envLevel = (process.env.LOG_LEVEL || 'info').toLowerCase();
        this.level = LOG_LEVELS[envLevel] !== undefined ? LOG_LEVELS[envLevel] : LOG_LEVELS.info;
        this.ensureLogsDir();
    }

    ensureLogsDir() {
        try {
            if (!fs.existsSync(this.logsDir)) {
                fs.mkdirSync(this.logsDir, { recursive: true });
            }
        } catch (_) {}
    }

    redact(text) {
        if (!text) return '';
        let str = String(text);
        const secrets = [
            process.env.DISCORD_TOKEN,
            process.env.LAVALINK_PASSWORD,
            process.env.SPOTIFY_CLIENT_SECRET,
            process.env.CLIENT_SECRET,
            process.env.DISCORD_CLIENT_SECRET,
            process.env.SESSION_SECRET
        ].filter(s => s && s.length >= 6);

        for (const secret of secrets) {
            str = str.split(secret).join('[REDACTED]');
        }
        return str;
    }

    formatLine(level, context, message, meta) {
        const ts = new Date().toISOString();
        const ctx = context ? `[${context}] ` : '';
        const metaStr = meta !== undefined && meta !== null
            ? (meta instanceof Error ? ` ${meta.stack || meta.message}` : ` ${typeof meta === 'object' ? JSON.stringify(meta) : String(meta)}`)
            : '';
        return this.redact(`[${ts}] [${level.toUpperCase()}] ${ctx}${message}${metaStr}`);
    }

    writeToFile(filePath, line) {
        try {
            this.ensureLogsDir();
            // Rotate log file if it exceeds 5 MB
            if (fs.existsSync(filePath)) {
                const stat = fs.statSync(filePath);
                if (stat.size >= 5 * 1024 * 1024) {
                    const rotatedPath = filePath + '.1';
                    try {
                        if (fs.existsSync(rotatedPath)) fs.unlinkSync(rotatedPath);
                        fs.renameSync(filePath, rotatedPath);
                    } catch (_) {}
                }
            }
            fs.appendFile(filePath, line + '\n', 'utf8', () => {});
        } catch (_) {}
    }

    debug(context, message, meta = null) {
        if (this.level > LOG_LEVELS.debug) return;
        const line = this.formatLine('debug', context, message, meta);
        console.log(chalk.gray(line));
        this.writeToFile(this.appLogPath, line);
    }

    info(context, message, meta = null) {
        if (this.level > LOG_LEVELS.info) return;
        const line = this.formatLine('info', context, message, meta);
        console.log(chalk.cyan(line));
        this.writeToFile(this.appLogPath, line);
    }

    success(context, message, meta = null) {
        if (this.level > LOG_LEVELS.info) return;
        const line = this.formatLine('info', context, message, meta);
        console.log(chalk.green(line));
        this.writeToFile(this.appLogPath, line);
    }

    warn(context, message, meta = null) {
        if (this.level > LOG_LEVELS.warn) return;
        const line = this.formatLine('warn', context, message, meta);
        console.warn(chalk.yellow(line));
        this.writeToFile(this.appLogPath, line);
    }

    error(context, message, meta = null) {
        if (this.level > LOG_LEVELS.error) return;
        const line = this.formatLine('error', context, message, meta);
        console.error(chalk.red(line));
        this.writeToFile(this.appLogPath, line);
        this.writeToFile(this.errorLogPath, line);
        this.sendCriticalWebhook(context, message, meta).catch(() => {});
    }

    async sendCriticalWebhook(context, message, meta = null) {
        const webhookUrl = process.env.ERROR_WEBHOOK_URL;
        if (!webhookUrl || !webhookUrl.startsWith('https://')) return;
        const bodyText = this.redact(`[${context || 'Bot'}] ${message}${meta ? '\n' + (meta.stack || meta.message || JSON.stringify(meta)) : ''}`).slice(0, 1800);
        await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                embeds: [{
                    title: '🚨 Swarika Critical Error',
                    description: '```' + bodyText + '```',
                    color: 0xEF4444,
                    timestamp: new Date().toISOString()
                }]
            }),
            signal: AbortSignal.timeout(3000)
        }).catch(() => {});
    }
}

module.exports = new Logger();
