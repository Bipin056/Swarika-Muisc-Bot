/**
 * Swarika Music Bot — Spotify Compatibility Adapter
 * Delegates all Spotify operations to the unified SpotifyManager.
 */

const SpotifyManager = require('./SpotifyManager');

class Spotify {
    static get manager() {
        return SpotifyManager;
    }

    static isSpotifyURL(url) {
        return SpotifyManager.isSpotifyUrl(url);
    }

    static isSpotifyUrl(url) {
        return SpotifyManager.isSpotifyUrl(url);
    }

    static parseSpotifyURL(url) {
        return SpotifyManager.parseSpotifyUrl(url);
    }

    static parseSpotifyUrl(url) {
        return SpotifyManager.parseSpotifyUrl(url);
    }

    static async getFromURL(url, guildId = null) {
        return await SpotifyManager.getFromURL(url, guildId);
    }

    static async search(query, limit = 1, type = 'track', guildId = null) {
        return await SpotifyManager.search(query, limit, type, guildId);
    }

    static async getTrack(trackId, guildId = null) {
        return await SpotifyManager.getTrack(trackId);
    }

    static async getAlbum(albumId, guildId = null) {
        const res = await SpotifyManager.getAlbum(albumId);
        return res.tracks || [];
    }

    static async getPlaylist(playlistId, guildId = null) {
        const res = await SpotifyManager.getPlaylist(playlistId);
        return res.tracks || [];
    }

    static async getArtistTopTracks(artistId, guildId = null) {
        const res = await SpotifyManager.getArtistTopTracks(artistId);
        return res.tracks || [];
    }

    static async getAlbumTracks(albumId, guildId = null) {
        const res = await SpotifyManager.getAlbum(albumId);
        return res.tracks || [];
    }

    static async getPlaylistTracks(playlistId, guildId = null) {
        const res = await SpotifyManager.getPlaylist(playlistId);
        return res.tracks || [];
    }

    static async formatTrack(spotifyTrack, guildId = null) {
        return SpotifyManager.formatTrack(spotifyTrack);
    }

    static async resolveYouTubeTrack(track, guildId = null) {
        return await SpotifyManager.resolveYouTubeTrack(track, guildId);
    }
}

module.exports = Spotify;