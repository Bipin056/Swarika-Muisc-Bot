// Load environment variables
require('dotenv').config();

module.exports = {
    // Discord Bot Settings
    discord: {
        token: process.env.DISCORD_TOKEN || 'YOUR_DISCORD_BOT_TOKEN_HERE',
        clientId: process.env.CLIENT_ID || 'YOUR_CLIENT_ID_HERE',
        guildId: process.env.GUILD_ID || null, // Leave null for global commands
    },

    // Spotify API Settings
    spotify: {
        clientId: process.env.SPOTIFY_CLIENT_ID || 'YOUR_SPOTIFY_CLIENT_ID',
        clientSecret: process.env.SPOTIFY_CLIENT_SECRET || 'YOUR_SPOTIFY_CLIENT_SECRET',
    },

    // Genius API Settings
    genius: {
        clientId: process.env.GENIUS_CLIENT_ID || '',
        clientSecret: process.env.GENIUS_CLIENT_SECRET || '',
    },

    // Bot Settings
    bot: {
        name: process.env.BOT_NAME || 'Swarika',
        defaultVolume: 100,
        maxQueueSize: 100,
        maxPlaylistSize: 50,
        status: process.env.STATUS || '🎵 Music | /play',
        embedColor: process.env.EMBED_COLOR || '#7C3AED',
        supportServer: process.env.SUPPORT_SERVER || 'https://discord.gg/HmF4ysfae4',
        website: process.env.WEBSITE || 'https://example.com',
        ownerId: process.env.OWNER_ID || process.env.BOT_OWNER_ID || '',
        officialGuildId: process.env.OFFICIAL_GUILD_ID || '',
        audioBackend: process.env.AUDIO_BACKEND || 'lavalink',
        invite: process.env.INVITE_URL || (process.env.CLIENT_ID ? `https://discord.com/oauth2/authorize?client_id=${process.env.CLIENT_ID}&permissions=3148800&scope=bot%20applications.commands` : 'https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3148800&scope=bot%20applications.commands'),
        bio: `🎵 Premium music experience with fast search, smooth playback, playlists, and powerful controls.`,
    },

    // Audio Settings
    audio: {
        quality: 'highestaudio',
        format: 'mp3',
        bitrate: 320,
        filters: {
            bassboost: 'bass=g=20',
            nightcore: 'aresample=48000,asetrate=48000*1.25',
            vaporwave: 'aresample=48000,asetrate=48000*0.8',
            _8d: 'apulsator=hz=0.09',
        }
    },

    ytdl: {
        requestOptions: {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            }
        },
        format: 'bestaudio/best',
        filter: 'audioonly',
        quality: 'highestaudio',
        highWaterMark: 1 << 25,
        cookiesFromBrowser: process.env.COOKIES_FROM_BROWSER || null, // 'chrome', 'firefox', 'edge', 'safari'
        cookiesFile: process.env.YT_COOKIES_PATH || process.env.COOKIES_FILE || null, // './cookies.txt'
        poToken: process.env.YOUTUBE_PO_TOKEN || null, // YouTube PO Token (sunucu IP'leri için)
    },

    // Sharding Settings (for bots in 1000+ servers)
    sharding: {
        // Set to 'auto' to let Discord.js calculate optimal shard count
        // Or set a specific number (e.g., 2, 4, 8, etc.)
        // Formula: Math.ceil(total_guilds / 1000) = recommended shards
        totalShards: process.env.TOTAL_SHARDS || 'auto',
        
        // Shard list to spawn (default: 'auto' spawns all)
        // Example: [0, 1, 2] to spawn specific shards
        shardList: process.env.SHARD_LIST || 'auto',
        
        // Sharding mode: 'process' (recommended) or 'worker'
        // 'process' = each shard runs in separate Node.js process (more stable)
        // 'worker' = each shard runs in worker thread (less memory, experimental)
        mode: process.env.SHARD_MODE || 'process',
        
        // Auto-respawn crashed shards (recommended: true)
        respawn: process.env.SHARD_RESPAWN !== 'false',
        
        // Delay between spawning each shard (milliseconds)
        // Discord recommends 5000-5500ms to avoid rate limits
        spawnDelay: parseInt(process.env.SHARD_SPAWN_DELAY) || 5500,
        
        // Timeout for shard ready event (milliseconds)
        spawnTimeout: parseInt(process.env.SHARD_SPAWN_TIMEOUT) || 30000,
    },

    // DJ System Settings
    dj: {
        roleId: process.env.DJ_ROLE_ID || null,
        mode: process.env.DJ_MODE === 'true',
        allowNormalUsersPlay: process.env.ALLOW_NORMAL_USERS_PLAY !== 'false',
    },

    // 24/7 Voice Channel Mode
    twentyFourSeven: process.env.TWENTY_FOUR_SEVEN === 'true' || false,

    // Voice Channel Idle Settings
    freeVcIdleTimeout: parseInt(process.env.FREE_VC_IDLE_TIMEOUT, 10) || 180000, // 3 minutes = 180 seconds default
    emptyVcGracePeriod: Math.max(1000, Math.min(300000, Number(process.env.EMPTY_VC_GRACE_PERIOD) || 7000)),

    // Lavalink Server Settings
    lavalink: {
        host: process.env.LAVALINK_HOST || '',
        port: parseInt(process.env.LAVALINK_PORT, 10) || 2333,
        password: process.env.LAVALINK_PASSWORD || '',
        secure: process.env.LAVALINK_SECURE === 'true',
    },
};
