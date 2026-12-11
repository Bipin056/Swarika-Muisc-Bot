/**
 * Swarika™ — Unified Components V2 Screen Builders
 * Now Playing, Queue, Search Results, Help Menu, and Filter Selector.
 */

const {
    uiConfig,
    isValidHttpUrl,
    clipText,
    createContainer,
    createHeader,
    createBulletList,
    createBlockquoteList,
    createSection,
    createTrackSection,
    createLinksRow,
    createModuleSelect,
    createSeparator,
    createFooter,
    createButtonRow,
    buildV2Payload,
    resolveThumbnail,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    TextDisplayBuilder,
    SectionBuilder
} = require('./components');
const Formatters = require('../src/designSystem/formatters');

function addBody(container, text, thumbnailUrl) {
    const node = createTrackSection(text, thumbnailUrl);
    if (node instanceof SectionBuilder) {
        container.addSectionComponents(node);
    } else {
        container.addTextDisplayComponents(node);
    }
}

const appEmojis = require('../config/emojis');

function getSourceEmoji(track) {
    return appEmojis.getSourceEmoji(track);
}

function createNowPlayingPayload(player, track, { disabled = false } = {}) {
    if (!track) {
        return require('./components').createStatusContainerPayload({
            state: 'info',
            emoji: uiConfig.emojis.music,
            title: 'No Active Playback',
            message: 'Nothing is currently playing. Use `/play` to start listening.'
        });
    }

    const requesterId = player?.requesterId || track?.requestedBy?.id || track?.requestedBy?.user?.id || 'user';
    const sessionId = player?.sessionId || 'session';
    const title = Formatters.cleanTitle(track.title || 'Unknown Title', 80);
    const artist = String(track.artist || track.author || 'Unknown Artist').replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
    const titleLink = isValidHttpUrl(track.url) ? `**[${title}](${track.url})** ${appEmojis.link}` : `**${title}**`;
    const artistDisplay = isValidHttpUrl(track.artistUrl) ? `[${artist}](${track.artistUrl})` : artist;
    const sourceEmoji = getSourceEmoji(track);

    const durSec = Number(track.duration) || 0;
    const durLabel = track.isLive ? 'Live' : (durSec > 0 ? Formatters.formatCompactDuration(durSec) : 'Unknown');
    const requesterMention = Formatters.formatRequester(track.requestedBy || player?.requesterId);

    const isHQ = track.isHQ !== undefined ? Boolean(track.isHQ) : !track.isLowQuality;
    const headerText = isHQ ? '## **Now Playing** `HQ`' : '## **Now Playing**';

    const bodyText = [
        `${sourceEmoji} ${titleLink} - ${artistDisplay}`,
        `Duration: \`${durLabel}\``,
        `-# Requested by (${requesterMention})`
    ].join('\n');

    const thumb = resolveThumbnail({ track, guild: player?.guild, client: player?.guild?.client });
    const container = createContainer(uiConfig.colors.blue);
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText));
    addBody(container, bodyText, thumb);

    // Row 1 (Secondary, icon-only): Previous, Pause/Resume, Next, Queue
    const hasPrevious = Boolean(player?.previousTracks && player.previousTracks.length > 0);
    const isPaused = Boolean(player?.paused);
    const row1 = [
        new ButtonBuilder()
            .setCustomId(`music_previous:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.prev)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled || !hasPrevious),
        new ButtonBuilder()
            .setCustomId(`music_pause:${requesterId}:${sessionId}`)
            .setEmoji(isPaused ? uiConfig.emojis.play : uiConfig.emojis.pause)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`music_skip:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.next)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId('queue_view')
            .setEmoji(uiConfig.emojis.queue)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled)
    ];

    // Row 2: Stop (Danger, red, icon-only)
    const row2 = [
        new ButtonBuilder()
            .setCustomId(`music_stop:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.stop)
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disabled)
    ];

    // Row 3 (Secondary default, icon + label; Shuffle/Autoplay Success when active)
    const loopMode = player?.loop === 'track' ? 'Track' : (player?.loop === 'queue' ? 'Queue' : 'Off');
    const isShuffle = Boolean(player?.shuffle);
    const isAutoplay = Boolean(player?.autoplay);
    const row3 = [
        new ButtonBuilder()
            .setCustomId(`music_loop:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.loop)
            .setLabel(`Loop: ${loopMode}`)
            .setStyle(loopMode !== 'Off' ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`music_shuffle:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.shuffle)
            .setLabel('Shuffle')
            .setStyle(isShuffle ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(disabled),
        new ButtonBuilder()
            .setCustomId(`music_autoplay:${requesterId}:${sessionId}`)
            .setEmoji(uiConfig.emojis.autoplay)
            .setLabel('Autoplay')
            .setStyle(isAutoplay ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(disabled)
    ];

    container.addActionRowComponents(createButtonRow(row1));
    container.addActionRowComponents(createButtonRow(row2));
    container.addActionRowComponents(createButtonRow(row3));

    return buildV2Payload(container);
}

function createQueuePayload(player, page = 1, { ownerId = '0', expired = false } = {}) {
    const QueueService = require('../src/services/QueueService');
    QueueService.ensureQueueUids(player);

    const queue = Array.isArray(player?.queue) ? player.queue : [];
    const guild = player?.guild || null;
    const guildId = guild?.id || '0';
    const perPage = 5;
    const totalPages = Math.max(1, Math.ceil(queue.length / perPage));
    const currentPage = Math.max(1, Math.min(Number(page) || 1, totalPages));
    const start = (currentPage - 1) * perPage;
    const slice = queue.slice(start, start + perPage);

    const safeServer = Formatters.escapeMarkdown(guild?.name || 'Server', 60);
    const totalCount = queue.length + (player?.currentTrack ? 1 : 0);
    let heading = `## Queue: ${safeServer} (${totalCount} Tracks)`;
    if (heading.length > 100) {
        const overflow = heading.length - 100;
        const trimmedServer = Formatters.escapeMarkdown(guild?.name || 'Server', Math.max(12, 60 - overflow - 3));
        heading = `## Queue: ${trimmedServer} (${totalCount} Tracks)`;
    }

    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(heading));

    // b) Now playing
    if (player?.currentTrack) {
        const cur = player.currentTrack;
        const curTitle = Formatters.escapeMarkdown(Formatters.cleanTitle(cur.title || 'Unknown Title', 65), 65);
        const curLink = isValidHttpUrl(cur.url) ? `[${curTitle}](${cur.url})` : curTitle;
        const curArtist = Formatters.escapeMarkdown(String(cur.artist || cur.author || 'Unknown').slice(0, 35), 35);
        const curDur = cur.duration ? Formatters.formatDuration(cur.duration) : 'LIVE';
        const curReq = Formatters.escapeMarkdown(QueueService.getRequesterName(cur, guild), 30);
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`${uiConfig.emojis.play} **Now playing**\n${curLink}\n-# ${curArtist} • ${curDur} • ${curReq}`)
        );
    } else {
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`${uiConfig.emojis.play} **Now playing**\n-# Nothing is playing`)
        );
    }

    container.addSeparatorComponents(createSeparator());

    // d) Track list or friendly empty state
    if (queue.length === 0) {
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent('The queue is empty.\n-# Use `/play` to add tracks to the queue.')
        );
        container.addSeparatorComponents(createSeparator());
        const loopMode = player?.loop || 'off';
        const autoplayMode = player?.autoplay ? 'on' : 'off';
        const volumePct = Number.isFinite(Number(player?.volume)) ? Number(player.volume) : 100;
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`**Settings**\n${uiConfig.emojis.loop} Loop: \`${loopMode}\` | ${uiConfig.emojis.autoplay} Autoplay: \`${autoplayMode}\` | ${uiConfig.emojis.volume} Volume: \`${volumePct}%\``)
        );
        return { payload: buildV2Payload(container), currentPage: 1, totalPages: 1 };
    }

    for (let i = 0; i < slice.length; i++) {
        const track = slice[i];
        const position = start + i + 1;
        const uid = QueueService.ensureTrackUid(track);
        const title = Formatters.escapeMarkdown(Formatters.cleanTitle(track.title || 'Unknown Title', 55), 55);
        const titlePart = isValidHttpUrl(track.url) ? `[${title}](${track.url})` : title;
        const artist = Formatters.escapeMarkdown(String(track.artist || track.author || 'Unknown').slice(0, 32), 32);
        const dur = track.duration ? Formatters.formatDuration(track.duration) : 'LIVE';
        const reqName = Formatters.escapeMarkdown(QueueService.getRequesterName(track, guild), 28);

        const section = new SectionBuilder()
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(clipText(`**${position}.** ${titlePart}\n-# ${artist} • ${dur} • ${reqName}`, 350))
            )
            .setButtonAccessory(
                new ButtonBuilder()
                    .setCustomId(`q:track:${guildId}:${uid}`)
                    .setLabel('...')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(Boolean(expired))
            );
        container.addSectionComponents(section);
    }

    container.addSeparatorComponents(createSeparator());

    // f) Settings
    const loopMode = player?.loop || 'off';
    const autoplayMode = player?.autoplay ? 'on' : 'off';
    const volumePct = Number.isFinite(Number(player?.volume)) ? Number(player.volume) : 100;
    container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`**Settings**\n${uiConfig.emojis.loop} Loop: \`${loopMode}\` | ${uiConfig.emojis.autoplay} Autoplay: \`${autoplayMode}\` | ${uiConfig.emojis.volume} Volume: \`${volumePct}%\``)
    );

    container.addSeparatorComponents(createSeparator());

    // h) Pagination row
    const owner = String(ownerId || '0');
    const navRow = [
        new ButtonBuilder()
            .setCustomId(`q:page:${guildId}:first:${owner}`)
            .setLabel('First')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(Boolean(expired) || currentPage <= 1),
        new ButtonBuilder()
            .setCustomId(`q:page:${guildId}:prev:${owner}`)
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(Boolean(expired) || currentPage <= 1),
        new ButtonBuilder()
            .setCustomId('q:page_label')
            .setLabel(`Page ${currentPage}/${totalPages}`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId(`q:page:${guildId}:next:${owner}`)
            .setLabel('Next')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(Boolean(expired) || currentPage >= totalPages),
        new ButtonBuilder()
            .setCustomId(`q:page:${guildId}:last:${owner}`)
            .setLabel('Last')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(Boolean(expired) || currentPage >= totalPages)
    ];

    container.addActionRowComponents(createButtonRow(navRow));
    return { payload: buildV2Payload(container), currentPage, totalPages };
}

function createTrackControlsPayload({
    player = null,
    track = null,
    position = 0,
    totalUpcoming = 0,
    guildId = '0',
    readOnly = false,
    readOnlyNote = null,
    missing = false,
    expired = false
} = {}) {
    const QueueService = require('../src/services/QueueService');
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent('## Track Controls'));

    if (missing || !track) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent('This track is no longer in the queue.'));
        container.addSeparatorComponents(createSeparator());
        const uid = 'missing';
        container.addActionRowComponents(createButtonRow([
            new ButtonBuilder().setCustomId(`q:ctrl:play:${guildId}:${uid}`).setLabel('Play Now').setEmoji(uiConfig.emojis.play).setStyle(ButtonStyle.Secondary).setDisabled(true),
            new ButtonBuilder().setCustomId(`q:ctrl:up:${guildId}:${uid}`).setEmoji('⬆️').setStyle(ButtonStyle.Secondary).setDisabled(true),
            new ButtonBuilder().setCustomId(`q:ctrl:down:${guildId}:${uid}`).setEmoji('⬇️').setStyle(ButtonStyle.Secondary).setDisabled(true)
        ]));
        container.addActionRowComponents(createButtonRow([
            new ButtonBuilder().setCustomId(`q:ctrl:top:${guildId}:${uid}`).setLabel('Move to Top').setStyle(ButtonStyle.Secondary).setDisabled(true),
            new ButtonBuilder().setCustomId(`q:ctrl:remove:${guildId}:${uid}`).setLabel('Remove').setEmoji('🗑️').setStyle(ButtonStyle.Danger).setDisabled(true)
        ]));
        return buildV2Payload(container);
    }

    const uid = QueueService.ensureTrackUid(track);
    const title = Formatters.escapeMarkdown(Formatters.cleanTitle(track.title || 'Unknown Title', 65), 65);
    const artist = Formatters.escapeMarkdown(String(track.artist || track.author || 'Unknown').slice(0, 40), 40);
    const titleLine = isValidHttpUrl(track.url)
        ? `**[${title} - ${artist}](${track.url})**`
        : `**${title} - ${artist}**`;
    const dur = track.duration ? Formatters.formatDuration(track.duration) : 'LIVE';
    const requesterId = QueueService.getRequesterId(track);
    const addedBy = requesterId ? `<@${requesterId}>` : Formatters.escapeMarkdown(QueueService.getRequesterName(track, player?.guild), 32);

    const lines = [
        titleLine,
        `Duration: \`${dur}\``,
        `Added by: ${addedBy}`,
        `Queue Position: ${position}`
    ];
    if (readOnly && readOnlyNote) {
        lines.push(`-# ${readOnlyNote}`);
    }

    const thumb = resolveThumbnail({ track, guild: player?.guild, client: player?.guild?.client });
    addBody(container, lines.join('\n'), thumb);
    container.addSeparatorComponents(createSeparator());

    const disableAll = Boolean(readOnly || expired);
    const row1 = [
        new ButtonBuilder()
            .setCustomId(`q:ctrl:play:${guildId}:${uid}`)
            .setLabel('Play Now')
            .setEmoji(uiConfig.emojis.play)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disableAll),
        new ButtonBuilder()
            .setCustomId(`q:ctrl:up:${guildId}:${uid}`)
            .setEmoji('⬆️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disableAll || position <= 1),
        new ButtonBuilder()
            .setCustomId(`q:ctrl:down:${guildId}:${uid}`)
            .setEmoji('⬇️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disableAll || position >= totalUpcoming)
    ];

    const row2 = [
        new ButtonBuilder()
            .setCustomId(`q:ctrl:top:${guildId}:${uid}`)
            .setLabel('Move to Top')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disableAll || position <= 1),
        new ButtonBuilder()
            .setCustomId(`q:ctrl:remove:${guildId}:${uid}`)
            .setLabel('Remove')
            .setEmoji('🗑️')
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disableAll)
    ];

    container.addActionRowComponents(createButtonRow(row1));
    container.addActionRowComponents(createButtonRow(row2));
    return buildV2Payload(container);
}

function createSearchPayload(results, query, guild = null, client = null) {
    const items = (results || []).slice(0, 9);
    const listItems = items.map((r, i) => {
        const num = String(i + 1).padStart(2, '0');
        const srcEmoji = getSourceEmoji(r);
        const title = Formatters.cleanTitle(r.title || 'Unknown Title', 50);
        const link = isValidHttpUrl(r.url) ? `**[${title}](${r.url})**` : `**${title}**`;
        const artist = String(r.artist || r.uploader || 'Unknown').slice(0, 30);
        const dur = r.duration ? Formatters.formatDuration(r.duration) : '00:00';
        return `\`${num}\` » ${srcEmoji} ${link} - ${artist} \`${dur}\``;
    });

    const safeQuery = Formatters.escapeMarkdown(query, 80);
    const bodyText = `Results for **${safeQuery}**\n\n${createBlockquoteList(listItems)}\n\n-# Select a track from the menu below.`;

    const thumb = resolveThumbnail({ track: items[0], guild, client });
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader(uiConfig.emojis.search, 'Search Results'));
    addBody(container, bodyText, thumb);

    const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('search_select_menu')
        .setPlaceholder('↳ Choose a track to play')
        .addOptions(
            items.map((r, i) => ({
                label: `${i + 1}. ${String(r.title || 'Unknown Title').slice(0, 90)}`,
                description: `${String(r.artist || r.uploader || 'Unknown').slice(0, 60)} • ${r.duration ? Formatters.formatDuration(r.duration) : '00:00'}`.slice(0, 100),
                value: String(i)
            }))
        );

    container.addActionRowComponents(createButtonRow([selectMenu]));
    container.addActionRowComponents(createButtonRow([
        new ButtonBuilder().setCustomId('search_cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger)
    ]));
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter());

    return buildV2Payload(container);
}

// Music-only 9 Help Modules
const HELP_MODULES = [
    {
        key: 'music',
        label: 'Music',
        emoji: uiConfig.emojis.music,
        commands: [
            { name: 'play', aliases: ['p'], desc: 'Play a song or playlist from YouTube, Spotify, Apple Music, or SoundCloud', usage: '/play <query>', example: '/play blinding lights', perms: 'Voice Channel' },
            { name: 'search', aliases: [], desc: 'Search and pick from interactive results', usage: '/search <query>', example: '/search lofi beats', perms: 'Voice Channel' },
            { name: 'nowplaying', aliases: ['np'], desc: 'Show the live Now Playing card', usage: '/nowplaying', example: '/nowplaying', perms: 'Everyone' },
            { name: 'skip', aliases: ['s'], desc: 'Skip the current track', usage: '/skip', example: '/skip', perms: 'Voice Channel / DJ' },
            { name: 'previous', aliases: ['prev'], desc: 'Play the previous track in history', usage: '/previous', example: '/previous', perms: 'Voice Channel / DJ' },
            { name: 'seek', aliases: [], desc: 'Seek to a timestamp in the current track', usage: '/seek <time>', example: '/seek 1:30', perms: 'Voice Channel / DJ' },
            { name: 'join', aliases: ['connect'], desc: 'Join your current voice channel', usage: '/join', example: '/join', perms: 'Voice Channel' },
            { name: 'pause', aliases: ['pa'], desc: 'Pause or resume playback (button / prefix)', usage: '.pause / .resume', example: '.pause', perms: 'Voice Channel / DJ' },
            { name: 'stop', aliases: ['st'], desc: 'Stop playback and clear the queue (button / prefix)', usage: '.stop', example: '.stop', perms: 'Voice Channel / DJ' },
            { name: 'replay', aliases: ['restart'], desc: 'Restart the current track from the beginning', usage: '.replay', example: '.replay', perms: 'Voice Channel / DJ' },
            { name: 'leave', aliases: ['dc', 'disconnect'], desc: 'Disconnect the bot from voice', usage: '.leave', example: '.leave', perms: 'Voice Channel / DJ' }
        ]
    },
    {
        key: 'queue',
        label: 'Queue',
        emoji: uiConfig.emojis.queue,
        commands: [
            { name: 'queue', aliases: ['q'], desc: 'View paginated upcoming tracks', usage: '/queue [page]', example: '/queue 1', perms: 'Everyone' },
            { name: 'shuffle', aliases: ['sh'], desc: 'Shuffle all upcoming tracks in the queue', usage: '/shuffle', example: '/shuffle', perms: 'Voice Channel / DJ' },
            { name: 'loop', aliases: ['l'], desc: 'Cycle or set loop mode (Off / Track / Queue)', usage: '/loop <off|track|queue>', example: '/loop track', perms: 'Voice Channel / DJ' },
            { name: 'checkqueue', aliases: ['cq'], desc: 'Validate queued tracks asynchronously', usage: '/checkqueue', example: '/checkqueue', perms: 'Everyone' },
            { name: 'remove', aliases: ['rm'], desc: 'Remove a track by position', usage: '.remove <index>', example: '.remove 3', perms: 'Voice Channel / DJ' },
            { name: 'move', aliases: [], desc: 'Move a track to another position', usage: '.move <from> <to>', example: '.move 4 1', perms: 'Voice Channel / DJ' },
            { name: 'clear', aliases: [], desc: 'Clear all upcoming tracks', usage: '.clear', example: '.clear', perms: 'Voice Channel / DJ' },
            { name: 'skipto', aliases: ['jump'], desc: 'Jump directly to a track in the queue', usage: '.jump <index>', example: '.jump 5', perms: 'Voice Channel / DJ' },
            { name: 'history', aliases: ['recent'], desc: 'View recently played tracks', usage: '.history', example: '.history', perms: 'Everyone' }
        ]
    },
    {
        key: 'playlists',
        label: 'Playlists',
        emoji: uiConfig.emojis.playlist,
        commands: [
            { name: 'playlist', aliases: ['pl'], desc: 'Load a YouTube, Spotify, or Apple Music playlist', usage: '/playlist <query|url>', example: '/playlist chill hits', perms: 'Voice Channel' }
        ]
    },
    {
        key: 'favorites',
        label: 'Favorites',
        emoji: uiConfig.emojis.favorites,
        commands: [
            { name: 'like', aliases: [], desc: 'Save the current track to your liked favorites (via ❤️ button)', usage: 'Click ❤️ on Now Playing', example: 'Click ❤️', perms: 'Voice Channel' }
        ]
    },
    {
        key: 'filters',
        label: 'Filters',
        emoji: uiConfig.emojis.filters,
        commands: [
            { name: 'filters', aliases: ['filter'], desc: 'Apply audio presets (bassboost, nightcore, 8d, vaporwave, karaoke, tremolo, off)', usage: '/filters <preset>', example: '/filters bassboost', perms: 'Voice Channel / DJ' }
        ]
    },
    {
        key: 'autoplay247',
        label: 'Autoplay & 24/7',
        emoji: uiConfig.emojis.autoplay247,
        commands: [
            { name: 'autoplay', aliases: [], desc: 'Toggle smart continuous music recommendations', usage: '/autoplay', example: '/autoplay', perms: 'Voice Channel / DJ' },
            { name: '247', aliases: [], desc: 'Keep the bot connected 24/7 in your voice channel (Premium)', usage: '/247', example: '/247', perms: 'Manage Server' }
        ]
    },
    {
        key: 'premium',
        label: 'Premium',
        emoji: uiConfig.emojis.premium,
        commands: [
            { name: 'premium', aliases: ['prem'], desc: 'View server and user premium status & perks', usage: '/premium', example: '/premium', perms: 'Everyone' }
        ]
    },
    {
        key: 'settings',
        label: 'Settings',
        emoji: uiConfig.emojis.settings,
        commands: [
            { name: 'settings', aliases: [], desc: 'Configure server prefix, default volume, and announce channel', usage: '/settings <show|prefix|volume|announce>', example: '/settings prefix !', perms: 'Manage Server' },
            { name: 'volume', aliases: ['v'], desc: 'Adjust active playback volume (0-100)', usage: '/volume <level>', example: '/volume 80', perms: 'Voice Channel / DJ' },
            { name: 'djrole', aliases: [], desc: 'Set, remove, or view the DJ role', usage: '/djrole <set|remove|show>', example: '/djrole set @DJ', perms: 'Manage Server' },
            { name: 'djmode', aliases: [], desc: 'Enable or disable DJ-only control mode', usage: '/djmode <on|off>', example: '/djmode on', perms: 'Manage Server' },
            { name: 'language', aliases: [], desc: 'Switch the server bot language (23 languages)', usage: '/language', example: '/language', perms: 'Manage Server' }
        ]
    },
    {
        key: 'info',
        label: 'Info',
        emoji: uiConfig.emojis.info,
        commands: [
            { name: 'help', aliases: ['commands'], desc: 'Open this interactive help menu or inspect a command', usage: '/help [category|command]', example: '/help play', perms: 'Everyone' },
            { name: 'ping', aliases: ['latency'], desc: 'Check Discord Gateway and Lavalink latency', usage: '/ping', example: '/ping', perms: 'Everyone' },
            { name: 'stats', aliases: [], desc: 'View bot uptime, server count, memory, and Lavalink node load', usage: '/stats', example: '/stats', perms: 'Everyone' }
        ]
    }
];

function findHelpCommand(query) {
    if (!query) return null;
    const clean = String(query).toLowerCase().replace(/^[./]+/, '').trim();
    const modules = require('../handlers/commandRegistry').getPublicModules();
    for (const mod of modules) {
        if (mod.key === clean || mod.label.toLowerCase() === clean) {
            return { type: 'module', module: mod };
        }
        for (const cmd of mod.commands) {
            if (cmd.name === clean || (cmd.aliases && cmd.aliases.includes(clean))) {
                return { type: 'command', module: mod, command: cmd };
            }
        }
    }
    const hits = require('../handlers/commandRegistry').searchCommands(clean, { scope: 'public' });
    if (hits.length > 0) {
        const hit = hits[0];
        const mod = modules.find(m => m.key === hit.module) || modules[0];
        return { type: 'command', module: mod, command: { ...hit, desc: hit.description } };
    }
    return null;
}

function createHelpPayload({ client = null, guild = null, userId = '0', prefix = '.', category = 'home', commandQuery = null, expired = false } = {}) {
    const publicModules = require('../handlers/commandRegistry').getPublicModules();
    const botName = client?.user?.username || uiConfig.brandName;
    const thumb = resolveThumbnail({ guild, client });
    const totalCommands = publicModules.reduce((sum, m) => sum + m.commands.length, 0);

    // 1. Check if commandQuery matches a module or command detail card
    if (commandQuery) {
        const match = findHelpCommand(commandQuery);
        if (match?.type === 'module') {
            category = match.module.key;
        } else if (match?.type === 'command') {
            const { module: mod, command: cmd } = match;
            const container = createContainer(uiConfig.colors.primary);
            container.addTextDisplayComponents(createHeader(mod.emoji, `Command: /${cmd.name}`));
            const detailLines = [
                cmd.desc,
                '',
                createBulletList([
                    `**Usage:** \`${cmd.usage}\``,
                    `**Example:** \`${cmd.example}\``,
                    `**Aliases:** ${cmd.aliases?.length ? cmd.aliases.map(a => `\`${prefix}${a}\``).join(', ') : '`None`'}`,
                    `**Permissions:** \`${cmd.perms}\``
                ])
            ].join('\n');
            addBody(container, detailLines, thumb);
            container.addActionRowComponents(createButtonRow([
                new ButtonBuilder().setCustomId(`help_v2_back:${userId}`).setLabel('Back').setEmoji(uiConfig.emojis.back).setStyle(ButtonStyle.Secondary).setDisabled(expired)
            ]));
            container.addSeparatorComponents(createSeparator());
            container.addTextDisplayComponents(createFooter(null, expired ? 'Menu expired' : ''));
            return buildV2Payload(container);
        }
    }

    // 2. Module detail screen
    const mod = publicModules.find(m => m.key === category);
    if (mod && category !== 'home') {
        const container = createContainer(uiConfig.colors.primary);
        container.addTextDisplayComponents(createHeader(mod.emoji, mod.label));
        const cmdList = createBlockquoteList(
            mod.commands.map(c => `\`${c.slash ? '/' : prefix}${c.name}\` » ${c.desc}`)
        );
        const examples = mod.commands.slice(0, 3).map(c => `\`${c.example}\``).join(' • ');
        const body = `${cmdList}\n\n__Examples__\n${examples}`;
        addBody(container, body, thumb);

        const select = createModuleSelect({
            customId: `help_v2_select:${userId}`,
            placeholder: '↳ Select a module to see',
            modules: publicModules,
            selectedKey: mod.key
        }).setDisabled(expired);

        container.addActionRowComponents(createButtonRow([select]));
        container.addActionRowComponents(createButtonRow([
            new ButtonBuilder().setCustomId(`help_v2_back:${userId}`).setLabel('Back').setEmoji(uiConfig.emojis.back).setStyle(ButtonStyle.Secondary).setDisabled(expired)
        ]));
        container.addSeparatorComponents(createSeparator());
        container.addTextDisplayComponents(createFooter(null, expired ? 'Menu expired' : ''));
        return buildV2Payload(container);
    }

    // 3. Main Help Screen (exact template)
    const container = createContainer(uiConfig.colors.primary);
    const introLines = [
        `## **Hey , I'm ${botName}**`,
        createBulletList([
            `My prefix for this server is \`${prefix}\``,
            `Type \`${prefix}help [context]\` for more`,
            `Total commands: \`${totalCommands}\``
        ])
    ].join('\n');

    addBody(container, introLines, thumb);

    const moduleLines = createBlockquoteList(
        publicModules.map(m => `${m.emoji} » **${m.label}**`)
    );
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(moduleLines));

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `__Pro Tip__\n${uiConfig.emojis.tip} Start typing in \`/play\` for live autocomplete or [view the guide](${uiConfig.brandUrl})!`
    ));

    container.addTextDisplayComponents(createLinksRow([
        { label: 'Invite me', url: uiConfig.inviteUrl },
        { label: 'Support', url: uiConfig.supportUrl },
        { label: 'Website', url: uiConfig.brandUrl }
    ]));

    const select = createModuleSelect({
        customId: `help_v2_select:${userId}`,
        placeholder: '↳ Select a module to see',
        modules: publicModules
    }).setDisabled(expired);

    container.addActionRowComponents(createButtonRow([select]));
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter(null, expired ? 'Menu expired' : ''));

    return buildV2Payload(container);
}

function createFilterMenuPayload(player) {
    const current = player?.currentFilter || 'off';
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader(uiConfig.emojis.filters, 'Audio Filters'));
    addBody(container, `**Active Filter:** \`${current.toUpperCase()}\`\n-# Choose an audio filter preset below.`);

    const select = new StringSelectMenuBuilder()
        .setCustomId('music_filter_select')
        .setPlaceholder('↳ Select an audio filter')
        .addOptions([
            { label: 'Off (Clear Filters)', value: 'off', default: current === 'off' },
            { label: 'Bass Boost', value: 'bassboost', default: current === 'bassboost' },
            { label: 'Nightcore', value: 'nightcore', default: current === 'nightcore' },
            { label: '8D Surround', value: '8d', default: current === '8d' },
            { label: 'Vaporwave', value: 'vaporwave', default: current === 'vaporwave' },
            { label: 'Karaoke', value: 'karaoke', default: current === 'karaoke' },
            { label: 'Tremolo', value: 'tremolo', default: current === 'tremolo' }
        ]);

    container.addActionRowComponents(createButtonRow([select]));
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter());

    return buildV2Payload(container, { ephemeral: true });
}

const STAFF_MODULE_META = [
    { key: 'staff', label: 'Staff', emoji: '🛡️', ownerOnly: false },
    { key: 'np_manage', label: 'No-Prefix', emoji: '⚡', ownerOnly: false },
    { key: 'user_tools', label: 'User Tools', emoji: '👤', ownerOnly: false },
    { key: 'premium_mgr', label: 'Premium Manager', emoji: uiConfig.emojis.premium, ownerOnly: false },
    { key: 'blacklist', label: 'Blacklist', emoji: '⛔', ownerOnly: false },
    { key: 'server_tools', label: 'Server Tools', emoji: '🌐', ownerOnly: false },
    { key: 'player_tools', label: 'Player Tools', emoji: uiConfig.emojis.music, ownerOnly: false },
    { key: 'bot_control', label: 'Bot Control', emoji: uiConfig.emojis.settings, ownerOnly: false },
    { key: 'command_control', label: 'Command Control', emoji: '⚙️', ownerOnly: false },
    { key: 'logs_stats', label: 'Logs and Stats', emoji: uiConfig.emojis.stats, ownerOnly: false },
    { key: 'announcements', label: 'Announcements', emoji: '📢', ownerOnly: true },
    { key: 'owner_only', label: 'Owner Only', emoji: '👑', ownerOnly: true }
];

function getDynamicStaffModules({ userId = null, isOwner = false } = {}) {
    return require('../handlers/commandRegistry').getStaffModules({ userId, isOwner });
}

function createStaffHelpPayload({ client = null, guild = null, userId = '0', userName = 'Team Member', prefix = '.', isOwner = false, noPrefixEnabled = true, category = 'home', commandQuery = null, expired = false } = {}) {
    const commandRegistry = require('../handlers/commandRegistry');
    const visibleModules = getDynamicStaffModules({ userId: userId && userId !== '0' ? userId : null, isOwner });
    const staffCmdCount = visibleModules.reduce((sum, m) => sum + m.commands.length, 0);
    const thumb = resolveThumbnail({ guild, client });

    // Keyword/command search inside .shelp <keyword>
    if (commandQuery && commandQuery !== 'home' && !visibleModules.some(m => m.key === commandQuery)) {
        const hits = commandRegistry.searchCommands(commandQuery, { scope: 'team', userId: userId && userId !== '0' ? userId : null, isOwner });
        if (hits.length > 0) {
            const container = createContainer(uiConfig.colors.primary);
            container.addTextDisplayComponents(createHeader('🔍', `Staff Search: "${Formatters.escapeMarkdown(commandQuery, 40)}"`));
            const lines = hits.slice(0, 10).map(c =>
                `\`${prefix}${c.name}\` (\`${c.group}\` • ${c.risk}) » ${c.description}\n  Usage: \`${c.usage}\``
            );
            addBody(container, createBlockquoteList(lines), thumb);
            container.addActionRowComponents(createButtonRow([
                new ButtonBuilder().setCustomId(`shelp_v2_back:${userId}`).setLabel('Back').setEmoji(uiConfig.emojis.back).setStyle(ButtonStyle.Secondary).setDisabled(expired)
            ]));
            container.addSeparatorComponents(createSeparator());
            container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Staff Panel · Powered By ${uiConfig.brandName}`));
            return buildV2Payload(container);
        }
    }

    // Module detail view
    const mod = visibleModules.find(m => m.key === category);
    if (mod && category !== 'home') {
        const container = createContainer(uiConfig.colors.primary);
        container.addTextDisplayComponents(createHeader(mod.emoji, `${mod.label} (Staff)`));
        const cmdList = createBlockquoteList(mod.commands.map(c => {
            const tag = isOwner ? (c.ownerOnly ? ' `👑 Owner-Only`' : ' `🛡️ Assignable`') : '';
            return `\`${c.name}\`${tag} » ${c.desc}`;
        }));
        const examples = mod.commands.slice(0, 3).map(c => `\`${c.example}\``).join(' • ');
        addBody(container, `${cmdList}\n\n__Examples__\n${examples}`, thumb);

        const select = createModuleSelect({
            customId: `shelp_v2_select:${userId}`,
            placeholder: '↳ Select a staff module to see',
            modules: visibleModules,
            selectedKey: mod.key
        }).setDisabled(expired);

        container.addActionRowComponents(createButtonRow([select]));
        container.addActionRowComponents(createButtonRow([
            new ButtonBuilder().setCustomId(`shelp_v2_back:${userId}`).setLabel('Back').setEmoji(uiConfig.emojis.back).setStyle(ButtonStyle.Secondary).setDisabled(expired)
        ]));
        container.addSeparatorComponents(createSeparator());
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Staff Panel · Powered By ${uiConfig.brandName}${expired ? ' • Menu expired' : ''}`));
        return buildV2Payload(container);
    }

    // Home Staff Help Panel
    const container = createContainer(uiConfig.colors.primary);
    const intro = [
        `## **Hey , ${Formatters.escapeMarkdown(userName, 40)}**`,
        createBulletList([
            `Your access: \`${isOwner ? 'Owner' : 'Staff'}\``,
            `Prefix: \`${prefix}\``,
            `No-prefix: \`${noPrefixEnabled ? 'Enabled' : 'Disabled'}\``,
            `All Commands: \`${staffCmdCount}\``
        ])
    ].join('\n');
    addBody(container, intro, thumb);

    const modLines = createBlockquoteList(visibleModules.map(m => `${m.emoji} » **${m.label}**`));
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(modLines));

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `__Staff Tip__\n${uiConfig.emojis.tip} Use \`${prefix}noprefix off\` anytime when chatting normally without triggering commands.`
    ));

    container.addTextDisplayComponents(createLinksRow([
        { label: 'Invite me', url: uiConfig.inviteUrl },
        { label: 'Support', url: uiConfig.supportUrl },
        { label: 'Website', url: uiConfig.brandUrl }
    ]));

    const select = createModuleSelect({
        customId: `shelp_v2_select:${userId}`,
        placeholder: '↳ Select a staff module to see',
        modules: visibleModules
    }).setDisabled(expired);

    container.addActionRowComponents(createButtonRow([select]));
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Staff Panel · Powered By ${uiConfig.brandName}${expired ? ' • Menu expired' : ''}`));
    return buildV2Payload(container);
}

function createStaffListPayload(staffList = [], page = 1, guild = null, client = null) {
    const perPage = 10;
    const totalPages = Math.max(1, Math.ceil(staffList.length / perPage));
    const currentPage = Math.max(1, Math.min(page, totalPages));
    const slice = staffList.slice((currentPage - 1) * perPage, currentPage * perPage);

    const lines = slice.length === 0
        ? ['No staff members configured yet.']
        : slice.map((s, idx) => {
            const num = String((currentPage - 1) * perPage + idx + 1).padStart(2, '0');
            const dateStr = new Date(s.addedAt).toISOString().slice(0, 10);
            return `\`${num}\` » <@${s.userId}> (\`${s.userId}\`) • Added by <@${s.addedBy}> on \`${dateStr}\``;
        });

    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader('🛡️', 'Bot Staff Directory'));
    addBody(container, `${createBlockquoteList(lines)}\n\n-# Page \`${currentPage}/${totalPages}\` • \`${staffList.length}\` staff member(s)`, resolveThumbnail({ guild, client }));

    if (totalPages > 1) {
        container.addActionRowComponents(createButtonRow([
            new ButtonBuilder().setCustomId(`staff_page_${currentPage - 1}`).setLabel('Prev').setStyle(ButtonStyle.Secondary).setDisabled(currentPage <= 1),
            new ButtonBuilder().setCustomId(`staff_page_${currentPage + 1}`).setLabel('Next').setStyle(ButtonStyle.Secondary).setDisabled(currentPage >= totalPages)
        ]));
    }
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter());
    return buildV2Payload(container);
}

const PERM_LABELS = {
    PREMIUM_GRANT: { label: 'Premium Grant', desc: 'Grant server/user premium' },
    PREMIUM_REVOKE: { label: 'Premium Revoke', desc: 'Revoke server/user premium' },
    PREMIUM_EXTEND: { label: 'Premium Extend', desc: 'Extend active premium duration' },
    PREMIUM_VIEW: { label: 'Premium View', desc: 'Inspect premium records' },
    NOPREFIX_GRANT: { label: 'No-Prefix Grant', desc: 'Grant guild/global no-prefix access' },
    NOPREFIX_REVOKE: { label: 'No-Prefix Revoke', desc: 'Revoke guild/global no-prefix access' },
    NOPREFIX_VIEW: { label: 'No-Prefix View', desc: 'View no-prefix grants' },
    '247_MANAGE': { label: '24/7 Manage', desc: 'Manage 24/7 voice mode' },
    CUSTOMER_VIEW: { label: 'Customer View', desc: 'Inspect customer info & orders' },
    TICKET_MANAGE: { label: 'Ticket Manage', desc: 'Manage support tickets' },
    REFUND_MANAGE: { label: 'Refund Manage', desc: 'Process refund requests' },
    PROMO_MANAGE: { label: 'Promo Manage', desc: 'Create & manage promo codes' }
};

function createStaffPermissionsPayload({ targetId, targetTag = null, avatarUrl = null, permissions = [], allPermissions = [], preset = 'helper', guild = null, client = null } = {}) {
    const thumb = (avatarUrl && isValidHttpUrl(avatarUrl)) ? avatarUrl : resolveThumbnail({ guild, client });
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader('🛡️', 'Staff Permissions Manager'));

    const permsDisplay = permissions.length > 0
        ? permissions.map(p => `\`${p}\``).join(', ')
        : '*None assigned yet*';

    const body = [
        `Added <@${targetId}>${targetTag ? ` (${Formatters.escapeMarkdown(targetTag, 32)})` : ''} to Staff with preset \`${preset}\`.`,
        `**User ID:** \`${targetId}\``,
        `**Granted Permissions (${permissions.length}/${allPermissions.length}):**`,
        permsDisplay
    ].join('\n');

    addBody(container, body, thumb);

    if (allPermissions.length > 0) {
        const select = new StringSelectMenuBuilder()
            .setCustomId(`staff_perm_select:${targetId}`)
            .setPlaceholder('Select permissions to grant (multi-select)...')
            .setMinValues(0)
            .setMaxValues(allPermissions.length)
            .addOptions(allPermissions.map(perm => {
                const meta = PERM_LABELS[perm] || { label: perm, desc: `Grant ${perm}` };
                return {
                    label: meta.label,
                    value: perm,
                    description: meta.desc,
                    default: permissions.includes(perm)
                };
            }));
        container.addActionRowComponents(createButtonRow([select]));
    }

    container.addActionRowComponents(createButtonRow([
        new ButtonBuilder()
            .setCustomId(`staff_perm_all:${targetId}`)
            .setLabel('Grant All Permissions')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`staff_perm_clear:${targetId}`)
            .setLabel('Clear All')
            .setEmoji('🗑️')
            .setStyle(ButtonStyle.Danger)
    ]));

    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter('Owner Staff Controls'));
    return buildV2Payload(container);
}

function createOwnerHelpPayload({ prefix = '.', guild = null, client = null } = {}) {
    const thumb = resolveThumbnail({ guild, client });
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader('👑', 'Owner Command Centre'));

    const sections = [
        `**🛡️ Staff & Permissions**`,
        createBulletList([
            `\`${prefix}staff add @user [helper|moderator|manager]\` — Add staff & open permission menu`,
            `\`${prefix}staff perm @user\` — Open permission dropdown for a staff member`,
            `\`${prefix}staff perm add/remove @user <PERM>\` — Grant or revoke a permission`,
            `\`${prefix}staff preset @user <helper|moderator|manager>\` — Set staff preset`,
            `\`${prefix}staff remove @user\` / \`${prefix}staff list\` — Remove or list staff`,
            `\`${prefix}owner staff info @user\` / \`${prefix}owner staff list\` — Detailed staff profiles`
        ]),
        `**🤖 Bot Control & Diagnostics**`,
        createBulletList([
            `\`${prefix}owner ping\` / \`${prefix}owner stats\` — Latency & global bot stats`,
            `\`${prefix}owner maintenance <on|off>\` — Toggle maintenance mode`,
            `\`${prefix}owner sync\` — Re-sync slash commands`,
            `\`${prefix}owner reload [module]\` — Hot-reload modules`,
            `\`${prefix}owner restart\` / \`${prefix}owner shutdown\` — Restart or stop the bot`
        ]),
        `**🌐 Server Management & Help**`,
        createBulletList([
            `\`${prefix}owner guilds\` — List all joined servers`,
            `\`${prefix}owner leave <guildId>\` — Leave a server`,
            `\`${prefix}shelp\` — Open full Staff & Owner interactive help panel`
        ])
    ].join('\n\n');

    addBody(container, sections, thumb);
    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter('Restricted to Bot Owners'));
    return buildV2Payload(container);
}

module.exports = {
    HELP_MODULES,
    getDynamicStaffModules,
    findHelpCommand,
    createNowPlayingPayload,
    createQueuePayload,
    createTrackControlsPayload,
    createSearchPayload,
    createHelpPayload,
    createStaffHelpPayload,
    createStaffListPayload,
    createStaffPermissionsPayload,
    createOwnerHelpPayload,
    createFilterMenuPayload
};
