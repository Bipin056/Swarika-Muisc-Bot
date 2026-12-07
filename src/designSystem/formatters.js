/**
 * Swarika™ Design System — Text, Progress & Layout Formatters
 */

class Formatters {
    /**
     * Escapes Discord markdown characters in user-supplied text.
     * @param {*} text
     * @param {number} [maxLen=256]
     * @returns {string}
     */
    static escapeMarkdown(text, maxLen = 256) {
        return String(text ?? '')
            .replace(/([\\*_~`|>\[\]()])/g, '\\$1')
            .replace(/[\r\n]+/g, ' ')
            .trim()
            .slice(0, maxLen);
    }

    /**
     * Clips text safely to a maximum character limit.
     * @param {*} value
     * @param {number} limit
     * @returns {string}
     */
    static clip(value, limit = 256) {
        return String(value ?? '').slice(0, limit);
    }

    /**
     * Cleans and formats song titles for Discord embeds.
     * Escapes square brackets to avoid broken markdown hyperlinks, removes newlines.
     * @param {string} title
     * @param {number} maxLen
     * @returns {string}
     */
    static cleanTitle(title, maxLen = 95) {
        if (!title) return 'Unknown Title';
        const raw = String(title).replace(/[\r\n]+/g, ' ').trim();
        const safe = raw.replace(/\[/g, '(').replace(/\]/g, ')');
        if (safe.length <= maxLen) return safe;
        return safe.slice(0, maxLen - 3) + '...';
    }

    /**
     * Formats duration into digital time string (mm:ss or hh:mm:ss).
     * @param {number} seconds
     * @returns {string}
     */
    static formatDuration(seconds) {
        if (!seconds || isNaN(seconds) || seconds <= 0) return '00:00';
        const total = Math.floor(seconds);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const secs = total % 60;
        const pad = (n) => n.toString().padStart(2, '0');

        if (hours > 0) {
            return `${hours}:${pad(minutes)}:${pad(secs)}`;
        }
        return `${pad(minutes)}:${pad(secs)}`;
    }

    /**
     * Formats duration into compact human readable text (e.g. 3m 42s, 1h 12m).
     * @param {number} seconds
     * @returns {string}
     */
    static formatCompactDuration(seconds) {
        if (!seconds || isNaN(seconds) || seconds <= 0) return '0s';
        const total = Math.floor(seconds);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const secs = total % 60;

        if (hours > 0) {
            return `${hours}h ${minutes}m ${secs}s`;
        }
        if (minutes > 0) {
            return `${minutes}m ${secs}s`;
        }
        return `${secs}s`;
    }

    /**
     * Generates an elegant, high-precision playback progress bar:
     * e.g. 01:24 ━━━━━━━●━━━━━━━━ 04:12
     * 
     * Guarantees:
     * - Real position used
     * - Position never negative
     * - Position never exceeds total duration
     * - Handles live / stream / unknown duration separately
     * 
     * @param {number} currentSec
     * @param {number} totalSec
     * @param {number} length - Number of bar units (default 12)
     * @returns {string}
     */
    static createProgressBar(currentSec, totalSec, length = 12) {
        if (!totalSec || isNaN(totalSec) || totalSec <= 0) {
            return '🔴 Live Broadcast';
        }

        const safeCurrent = Math.max(0, Math.min(totalSec, Number(currentSec) || 0));
        const progress = safeCurrent / totalSec;
        const filled = Math.min(length, Math.max(0, Math.round(progress * length)));
        const empty = Math.max(0, length - filled);

        let bar;
        if (filled === 0) {
            bar = '●' + '━'.repeat(length - 1);
        } else if (filled >= length) {
            bar = '━'.repeat(length - 1) + '●';
        } else {
            bar = '━'.repeat(filled - 1) + '●' + '━'.repeat(empty);
        }

        return `\`${this.formatDuration(safeCurrent)}\` ${bar} \`${this.formatDuration(totalSec)}\``;
    }

    /**
     * Formats user mention or username safely.
     * @param {object|string} memberOrUser
     * @returns {string}
     */
    static formatRequester(memberOrUser) {
        if (!memberOrUser) return 'Unknown';
        if (typeof memberOrUser === 'string') {
            if (/^\d{17,20}$/.test(memberOrUser)) return `<@${memberOrUser}>`;
            return memberOrUser;
        }
        const id = memberOrUser.id || memberOrUser.user?.id;
        if (id) return `<@${id}>`;
        return memberOrUser.displayName || memberOrUser.username || 'User';
    }

    /**
     * Formats structured error message with the 3-part layout:
     * **What happened:** ...
     * **Why it happened:** ...
     * **What to do:** ...
     * **Reference:** ... (optional)
     * 
     * @param {object} params
     * @param {string} params.what
     * @param {string} [params.why]
     * @param {string} [params.action]
     * @param {string} [params.reference]
     * @returns {string}
     */
    static formatStructuredError({ what, why = null, action = null, reference = null }) {
        let text = `**What happened:** ${what}`;
        if (why) {
            text += `\n**Why it happened:** ${why}`;
        }
        if (action) {
            text += `\n**What to do:** ${action}`;
        }
        if (reference) {
            text += `\n\n*Reference: \`${reference}\`*`;
        }
        return text;
    }
}

module.exports = Formatters;

