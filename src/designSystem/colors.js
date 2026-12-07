/**
 * Swarika™ Design System — Palette & Color Tokens
 * Premium, cohesive visual identity combining royal violet/purple brand identity,
 * midnight secondary accents, refined semantic feedback states, and customizable guild themes.
 */

const colors = Object.freeze({
    // Official Swarika Brand Identity
    primary: '#7C3AED',       // Swarika Royal Violet
    primaryLight: '#8B5CF6',  // Lavender Accent
    primaryDark: '#5B21B6',   // Deep Violet

    // Secondary & Background Accents
    secondary: '#1E1B4B',     // Midnight Indigo
    midnight: '#0F172A',      // Slate Midnight
    surface: '#18181B',       // Dark Zinc Surface

    // Semantic Status States
    success: '#10B981',       // Refined Emerald Green
    warning: '#F59E0B',       // Amber / Attention
    error: '#EF4444',         // Refined Crimson Red
    info: '#8B5CF6',          // Restrained Info Violet

    // Backwards Compatibility / Legacy Accent
    legacyPink: '#FF69B4',    // Historical Blush Pink (maintained for legacy compatibility)

    // Neutral Text Hierarchy
    textPrimary: '#F8FAFC',
    textMuted: '#94A3B8',
    textDim: '#64748B'
});

/**
 * Resolves appropriate color for a given state or guild.
 * @param {string} state - 'success' | 'warning' | 'error' | 'info' | 'primary'
 * @param {string|null} customColor - explicit color override
 * @param {string|null} guildId - guild ID for custom branding override
 * @returns {string} hex color
 */
function resolveColor(state = 'primary', customColor = null, guildId = null) {
    if (customColor && /^#([A-Fa-f0-9]{6})$/.test(customColor)) {
        return customColor;
    }

    // Check custom server branding if guildId provided
    if (guildId) {
        try {
            const CustomBrandingManager = require('../CustomBrandingManager');
            const brandingMgr = new CustomBrandingManager();
            const branding = brandingMgr.getBranding(guildId);
            if (branding?.active && branding?.embedColor) {
                return branding.embedColor;
            }
        } catch (_) {}
    }

    if (state === 'info' && customColor === '#FF69B4') {
        return '#FF69B4';
    }

    return colors[state] || colors.primary;
}

module.exports = {
    colors,
    resolveColor
};

