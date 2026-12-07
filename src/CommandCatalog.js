/**
 * Swarika — Centralized Command Catalog
 * Single Source of Truth for Web Command Browser and Documentation.
 */

const COMMANDS = [
    // Music
    {
        name: '.play',
        alias: '.p',
        category: 'Music',
        usage: '.play <song name or URL>',
        description: 'Search YouTube or resolve Spotify tracks/playlists and stream high-fidelity audio instantly.',
        permission: 'Everyone',
        premium: false,
        example: '.play Kesariya'
    },
    {
        name: '.search',
        alias: 'None',
        category: 'Music',
        usage: '.search <query>',
        description: 'Search YouTube and interactively select tracks from the top results menu.',
        permission: 'Everyone',
        premium: false,
        example: '.search Arijit Singh Hits'
    },
    {
        name: '.pause',
        alias: '.pa',
        category: 'Music',
        usage: '.pause',
        description: 'Pauses active playback stream.',
        permission: 'Everyone',
        premium: false,
        example: '.pause'
    },
    {
        name: '.resume',
        alias: '.r',
        category: 'Music',
        usage: '.resume',
        description: 'Resumes paused playback.',
        permission: 'Everyone',
        premium: false,
        example: '.resume'
    },
    {
        name: '.skip',
        alias: '.s',
        category: 'Music',
        usage: '.skip',
        description: 'Skips to the next song in the active queue.',
        permission: 'Everyone',
        premium: false,
        example: '.skip'
    },
    {
        name: '.stop',
        alias: '.st',
        category: 'Music',
        usage: '.stop',
        description: 'Stops playback, clears upcoming queue, and disconnects player.',
        permission: 'Everyone',
        premium: false,
        example: '.stop'
    },
    {
        name: '.volume',
        alias: '.v',
        category: 'Music',
        usage: '.volume <0-100>',
        description: 'Adjusts playback volume level smoothly with audio normalization.',
        permission: 'Everyone',
        premium: false,
        example: '.volume 80'
    },
    {
        name: '.loop',
        alias: '.l',
        category: 'Music',
        usage: '.loop',
        description: 'Cycles loop modes: Off → Track → Queue → Off.',
        permission: 'Everyone',
        premium: false,
        example: '.loop'
    },
    {
        name: '.shuffle',
        alias: '.sh',
        category: 'Music',
        usage: '.shuffle',
        description: 'Randomly shuffles all upcoming tracks in the server queue.',
        permission: 'Everyone',
        premium: false,
        example: '.shuffle'
    },
    {
        name: '.autoplay',
        alias: 'None',
        category: 'Music',
        usage: '.autoplay',
        description: 'Toggles intelligent automatic recommendations when the queue ends.',
        permission: 'Everyone',
        premium: false,
        example: '.autoplay'
    },
    {
        name: '.join',
        alias: '.connect',
        category: 'Music',
        usage: '.join',
        description: 'Connects Swarika to your current voice channel without playing audio.',
        permission: 'Everyone',
        premium: false,
        example: '.join'
    },
    {
        name: '.leave',
        alias: '.dc, .disconnect',
        category: 'Music',
        usage: '.leave',
        description: 'Safely disconnects the bot from the current voice channel.',
        permission: 'Everyone',
        premium: false,
        example: '.leave'
    },
    {
        name: '.replay',
        alias: '.restart',
        category: 'Music',
        usage: '.replay',
        description: 'Restarts the currently playing track from the beginning.',
        permission: 'Everyone',
        premium: false,
        example: '.replay'
    },
    {
        name: '.seek',
        alias: 'None',
        category: 'Music',
        usage: '.seek <seconds or mm:ss>',
        description: 'Jumps directly to a specific timestamp within the current song.',
        permission: 'Everyone',
        premium: false,
        example: '.seek 1:30'
    },
    {
        name: '.previous',
        alias: '.prev',
        category: 'Music',
        usage: '.previous',
        description: 'Replays the previous track recorded in session playback history.',
        permission: 'Everyone',
        premium: false,
        example: '.previous'
    },

    // Queue
    {
        name: '.queue',
        alias: '.q',
        category: 'Queue',
        usage: '.queue [page]',
        description: 'Displays the interactive paginated list of upcoming tracks.',
        permission: 'Everyone',
        premium: false,
        example: '.queue 2'
    },
    {
        name: '.checkqueue',
        alias: '.cq',
        category: 'Queue',
        usage: '.checkqueue',
        description: 'Fast diagnostic overview of queue length, track count, and duration.',
        permission: 'Everyone',
        premium: false,
        example: '.checkqueue'
    },
    {
        name: '.remove',
        alias: '.rm',
        category: 'Queue',
        usage: '.remove <index>',
        description: 'Removes a specific track from the queue by its index number.',
        permission: 'Everyone',
        premium: false,
        example: '.remove 3'
    },
    {
        name: '.clear',
        alias: 'None',
        category: 'Queue',
        usage: '.clear',
        description: 'Clears all queued upcoming songs while maintaining current playback.',
        permission: 'Everyone',
        premium: false,
        example: '.clear'
    },
    {
        name: '.move',
        alias: 'None',
        category: 'Queue',
        usage: '.move <from> <to>',
        description: 'Moves a song from one position in the queue to another.',
        permission: 'Everyone',
        premium: false,
        example: '.move 4 1'
    },
    {
        name: '.jump',
        alias: 'None',
        category: 'Queue',
        usage: '.jump <index>',
        description: 'Skips directly to a specific song number in the queue.',
        permission: 'Everyone',
        premium: false,
        example: '.jump 5'
    },
    {
        name: '.history',
        alias: '.recent',
        category: 'Queue',
        usage: '.history',
        description: 'Displays recently completed songs from playback history.',
        permission: 'Everyone',
        premium: false,
        example: '.history'
    },
    {
        name: '.queueinfo',
        alias: '.qi',
        category: 'Queue',
        usage: '.queueinfo',
        description: 'Detailed analytics on total queue length, estimated time, and authors.',
        permission: 'Everyone',
        premium: false,
        example: '.queueinfo'
    },

    // Playlist
    {
        name: '.playlist',
        alias: '.pl',
        category: 'Playlist',
        usage: '.playlist <URL or search term>',
        description: 'Loads and automatically queues YouTube or Spotify playlists with automatic track progression.',
        permission: 'Everyone',
        premium: false,
        example: '.playlist https://open.spotify.com/playlist/...'
    },

    // Premium
    {
        name: '.247',
        alias: 'None',
        category: 'Premium',
        usage: '.247',
        description: 'Keeps Swarika permanently connected in your voice channel with auto-reconnect.',
        permission: 'Server Admin',
        premium: true,
        example: '.247'
    },
    {
        name: '.custom avatar',
        alias: '.branding avatar',
        category: 'Premium',
        usage: '.custom avatar <image URL>',
        description: 'Sets a custom server-specific bot avatar for Swarika in your guild.',
        permission: 'Server Owner',
        premium: true,
        example: '.custom avatar https://i.imgur.com/example.png'
    },
    {
        name: '.custom banner',
        alias: '.branding banner',
        category: 'Premium',
        usage: '.custom banner <image URL>',
        description: 'Sets a custom server-specific bot banner for Swarika in your guild.',
        permission: 'Server Owner',
        premium: true,
        example: '.custom banner https://i.imgur.com/example.png'
    },
    {
        name: '.custom bio',
        alias: '.branding bio',
        category: 'Premium',
        usage: '.custom bio <About Me text>',
        description: 'Configures a custom About Me profile bio for Swarika in your guild.',
        permission: 'Server Owner',
        premium: true,
        example: '.custom bio Powered by Swarika VIP'
    },
    {
        name: '.custom nickname',
        alias: '.branding nickname',
        category: 'Premium',
        usage: '.custom nickname <name>',
        description: 'Sets a custom bot nickname for Swarika unique to your server.',
        permission: 'Server Owner',
        premium: true,
        example: '.custom nickname Swarika VIP'
    },

    // No-Prefix
    {
        name: '.noprefix status',
        alias: '.np status',
        category: 'No-Prefix',
        usage: '.noprefix status',
        description: 'Displays your active Individual No-Prefix or Server Premium No-Prefix status.',
        permission: 'Everyone',
        premium: false,
        example: '.noprefix status'
    },
    {
        name: '.noprefix trial setup',
        alias: '.np trial setup',
        category: 'No-Prefix',
        usage: '.noprefix trial setup',
        description: 'Deploys the persistent 7-day free trial claim panel in the official support server.',
        permission: 'Staff / Owner',
        premium: false,
        example: '.noprefix trial setup'
    },

    // Support & Tickets
    {
        name: '.ticket setup',
        alias: 'None',
        category: 'Support',
        usage: '.ticket setup',
        description: 'Launches the interactive step-by-step configuration wizard for support tickets.',
        permission: 'Staff / Owner',
        premium: false,
        example: '.ticket setup'
    },
    {
        name: '.ticket config',
        alias: 'None',
        category: 'Support',
        usage: '.ticket config',
        description: 'Displays current ticket system configuration, access roles, and category mappings.',
        permission: 'Staff / Owner',
        premium: false,
        example: '.ticket config'
    },
    {
        name: '.ticket panel deploy',
        alias: 'None',
        category: 'Support',
        usage: '.ticket panel deploy',
        description: 'Deploys or updates the persistent ticket creation panel with category dropdown menu.',
        permission: 'Staff / Owner',
        premium: false,
        example: '.ticket panel deploy'
    },
    {
        name: '.ticket info',
        alias: 'None',
        category: 'Support',
        usage: '.ticket info <ticketId>',
        description: 'Displays detailed metadata, participants, creation time, and status for a ticket.',
        permission: 'Staff / Owner',
        premium: false,
        example: '.ticket info tkt_12345'
    },

    // Utility
    {
        name: '.ping',
        alias: '.latency',
        category: 'Utility',
        usage: '.ping',
        description: 'Checks WebSocket heartbeat and round-trip API latency with status indicator.',
        permission: 'Everyone',
        premium: false,
        example: '.ping'
    },
    {
        name: '.nowplaying',
        alias: '.np',
        category: 'Utility',
        usage: '.nowplaying',
        description: 'Shows the active song, live progress bar, stream quality, and control buttons.',
        permission: 'Everyone',
        premium: false,
        example: '.nowplaying'
    },
    {
        name: '.help',
        alias: '.commands',
        category: 'Utility',
        usage: '.help [category]',
        description: 'Opens Swarika’s interactive, permission-aware documentation and command center.',
        permission: 'Everyone',
        premium: false,
        example: '.help music'
    }
];

const CATEGORIES = ['All', 'Music', 'Queue', 'Playlist', 'Premium', 'No-Prefix', 'Support', 'Utility'];

function getPublicCatalog() {
    const catalog = {};
    for (const cat of CATEGORIES) {
        if (cat === 'All') continue;
        catalog[cat] = COMMANDS.filter(c => c.category === cat);
    }
    return catalog;
}

function searchCommands(query = '', category = 'All') {
    const q = query.trim().toLowerCase();
    return COMMANDS.filter(cmd => {
        const matchesCategory = (category === 'All' || cmd.category.toLowerCase() === category.toLowerCase());
        if (!matchesCategory) return false;
        if (!q) return true;
        return cmd.name.toLowerCase().includes(q) ||
               (cmd.alias && cmd.alias.toLowerCase().includes(q)) ||
               cmd.description.toLowerCase().includes(q);
    });
}

module.exports = {
    COMMANDS,
    CATEGORIES,
    getPublicCatalog,
    searchCommands
};

