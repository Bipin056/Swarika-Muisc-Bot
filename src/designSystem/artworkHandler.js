/**
 * Swarika™ Design System — Artwork & Image Handler
 * Validates, normalizes, and safely handles artwork and media assets.
 */

class ArtworkHandler {
    /**
     * Validates if a string is a safe, reachable HTTP(S) image URL.
     * @param {string|null} url
     * @returns {boolean}
     */
    static isValidImageUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const trimmed = url.trim();
        if (!/^https?:\/\//i.test(trimmed)) return false;

        // Disallow dangerous local/internal loopbacks
        if (/localhost|127\.0\.0\.1|169\.254\.|10\.\d|192\.168\./i.test(trimmed)) {
            return false;
        }

        return true;
    }

    /**
     * Resolves the best available track thumbnail with fallback safety.
     * @param {object} track
     * @returns {string|null}
     */
    static getTrackArtwork(track) {
        if (!track || typeof track !== 'object') return null;

        const candidates = [
            track.thumbnail,
            track.resolvedThumbnail,
            track.artwork,
            track.cover,
            track.albumArt,
            track.image
        ];

        for (const url of candidates) {
            if (this.isValidImageUrl(url)) {
                return url;
            }
        }

        return null;
    }

    /**
     * Safely extracts user avatar URL.
     * @param {object} memberOrUser
     * @param {number} size
     * @returns {string|null}
     */
    static getAvatarUrl(memberOrUser, size = 64) {
        if (!memberOrUser) return null;
        try {
            if (typeof memberOrUser.displayAvatarURL === 'function') {
                return memberOrUser.displayAvatarURL({ dynamic: true, size });
            }
            if (memberOrUser.user && typeof memberOrUser.user.displayAvatarURL === 'function') {
                return memberOrUser.user.displayAvatarURL({ dynamic: true, size });
            }
        } catch (_) {}
        return null;
    }
}

module.exports = ArtworkHandler;

