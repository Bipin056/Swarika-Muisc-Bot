/**
 * Swarika™ Design System — Brand Theme & Identity Specifications
 */

const config = require('../../config');
const { colors, resolveColor } = require('./colors');

const theme = Object.freeze({
    brandName: 'Swarika™',
    botName: config.bot?.name || 'Swarika',
    tagline: 'Premium Music Experience',
    supportServer: config.bot?.supportServer || 'https://discord.gg/HmF4ysfae4',
    website: config.bot?.website || 'https://swarika.app',
    inviteUrl: config.bot?.invite || '',
    footerText: 'Swarika • Music System',

    // Section specific footers
    footers: {
        music: 'Swarika • Music System',
        queue: 'Swarika • Queue System',
        playlist: 'Swarika • Playlist System',
        premium: 'Swarika • Premium Entitlements',
        settings: 'Swarika • Server Settings',
        diagnostics: 'Swarika • System Telemetry',
        error: 'Swarika • System Notification'
    }
});

/**
 * Gets formatted footer text, respecting active server branding.
 * @param {string} section
 * @param {string|null} guildId
 * @returns {{ text: string, iconURL?: string }}
 */
function getFooter(section = 'music', guildId = null) {
    let text = theme.footers[section] || theme.footerText;

    if (guildId) {
        try {
            const CustomBrandingManager = require('../CustomBrandingManager');
            const brandingMgr = new CustomBrandingManager();
            const branding = brandingMgr.getBranding(guildId);
            if (branding?.active && branding?.nickname) {
                text = `${section.charAt(0).toUpperCase() + section.slice(1)} • ${branding.nickname}`;
            }
        } catch (_) {}
    }

    return { text };
}

module.exports = {
    theme,
    getFooter,
    resolveColor
};

