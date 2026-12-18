const { Riffy, Player } = require("riffy");
const { ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, PermissionsBitField, MessageFlags, MediaGalleryBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder } = require("discord.js");
const { requesters } = require("./commands/music/play");
const { EnhancedMusicCard } = require("./utils/musicCard");
const config = require("./config.js");
const { getEmoji, getButtonEmoji } = require('./UI/emojis/emoji');
const colors = require('./UI/colors/colors');
const axios = require('axios');
const { getAutoplaySettings, playlistCollection } = require('./mongodb.js');
const { initializeLavalinkManager, getLavalinkManager } = require('./lavalink.js');
const { cardFromMessage, safeDeferUpdate } = require('./utils/responseHandler.js');
function getActiveRiffy(client) {
    const activeRiffy = getLavalinkManager()?.riffy || client?.riffy;
    if (activeRiffy && client && client.riffy !== activeRiffy) client.riffy = activeRiffy;
    return activeRiffy;
}


let getLangSync, getLang;
try {
    const langLoader = require('./utils/languageLoader.js');
    getLangSync = langLoader.getLangSync;
    getLang = langLoader.getLang;
} catch (e) {
    getLangSync = () => ({ console: {} });
    getLang = async () => ({ player: {} });
}
const guildTrackMessages = new Map();
const lastPlayerUpdateDebug = new Map();
const nowPlayingMessages = new Map();
const progressUpdateIntervals = new Map();
const guildActiveFilter = new Map();
const guildTrackMediaCache = new Map();
const runtimeSavedPlaylists = new Map();
const musicCard = new EnhancedMusicCard();
const useGeneratedSongCard = config.generateSongCard !== false;
const COMMAND_MENTION_CACHE_TTL_MS = 5 * 60 * 1000;
let commandMentionCache = {
    expiresAt: 0,
    map: new Map()
};

async function getCommandMentionMap(client) {
    const now = Date.now();
    if (commandMentionCache.expiresAt > now && commandMentionCache.map.size) {
        return commandMentionCache.map;
    }

    const map = new Map();
    try {
        const fetched = await client.application.commands.fetch();
        fetched.forEach((cmd) => {
            if (cmd?.name && cmd?.id) map.set(cmd.name, cmd.id);
        });
    } catch (_) {
        // Fallback to plain /command text when mentions cannot be fetched.
    }

    commandMentionCache = {
        expiresAt: now + COMMAND_MENTION_CACHE_TTL_MS,
        map
    };

    return map;
}

function getCommandRef(name, mentionMap) {
    const id = mentionMap?.get?.(name);
    return id ? `</${name}:${id}>` : `/${name}`;
}

function buildRandomTryHint(mentionMap) {
    const searchIcon = getEmoji('search') || '🔎';
    const pool = ['play', 'queue', 'search', 'history', 'filters', 'trackinfo', 'stats', 'support'];
    const picks = [];

    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    for (const cmd of shuffled) {
        if (picks.length >= 3) break;
        picks.push(cmd);
    }

    const refs = [getCommandRef('help', mentionMap), ...picks.map((cmd) => getCommandRef(cmd, mentionMap))];
    return `${searchIcon} Try: ${refs.join(' • ')}`;
}

const PLAYER_FAVORITES_NAME = 'AutoFavourites';
const LEGACY_PLAYER_FAVORITES_NAME = '__FAVORITES__';
const PLAYER_FILTER_OPTIONS = [
    { label: 'Karaoke', value: 'karaoke' },
    { label: 'Timescale', value: 'timescale' },
    { label: 'Tremolo', value: 'tremolo' },
    { label: 'Vibrato', value: 'vibrato' },
    { label: '3D', value: 'rotation' },
    { label: 'Distortion', value: 'distortion' },
    { label: 'Channel Mix', value: 'channelmix' },
    { label: 'Low Pass', value: 'lowpass' },
    { label: 'Bassboost', value: 'bassboost' },
    { label: 'Nightcore', value: 'nightcore' },
    { label: 'Daycore', value: 'daycore' }
];

function createAddSongModal() {
    const modal = new ModalBuilder()
        .setCustomId('player_modal_addsong')
        .setTitle('Add Song to Queue');

    const input = new TextInputBuilder()
        .setCustomId('query')
        .setLabel('Song Name or URL')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('e.g. Adele Skyfall or https://...')
        .setRequired(true)
        .setMaxLength(200);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return modal;
}

function createVolumeModal(currentVolume = 100) {
    const modal = new ModalBuilder()
        .setCustomId('player_modal_volume')
        .setTitle('Set Volume');

    const input = new TextInputBuilder()
        .setCustomId('volume')
        .setLabel('Volume (0-200)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(String(Math.min(200, Math.max(1, currentVolume || 100))))
        .setRequired(true)
        .setMaxLength(3);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return modal;
}

function createSaveSongModal() {
    const modal = new ModalBuilder()
        .setCustomId('player_modal_save_song')
        .setTitle('Save Song to Playlist');

    const input = new TextInputBuilder()
        .setCustomId('playlistName')
        .setLabel('Playlist Name')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('My Favorites')
        .setRequired(true)
        .setMaxLength(80);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return modal;
}

function stripMediaGallery(components = []) {
    return components.filter((component) => !(component instanceof MediaGalleryBuilder));
}

function formatSourceName(sourceName) {
    const raw = String(sourceName || 'Unknown').toLowerCase();
    if (raw === 'youtube') return 'YouTube';
    if (raw === 'soundcloud') return 'SoundCloud';
    if (raw === 'spotify') return 'Spotify';
    if (raw === 'applemusic') return 'Apple Music';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function setTrackMediaCache(guildId, trackUri, mediaUrl = null, cardBuffer = null) {
    if (!guildId || !trackUri) return;
    guildTrackMediaCache.set(guildId, { trackUri, mediaUrl, cardBuffer });
}

function getTrackMediaCache(guildId, trackUri) {
    const cached = guildTrackMediaCache.get(guildId);
    if (!cached || cached.trackUri !== trackUri) return null;
    return cached;
}

function clearTrackMediaCache(guildId) {
    guildTrackMediaCache.delete(guildId);
}

function clearProgressUpdates(guildId) {
    const intervalId = progressUpdateIntervals.get(guildId);
    if (intervalId) {
        clearInterval(intervalId);
        progressUpdateIntervals.delete(guildId);
    }
}

function buildNowPlayingContainer(track, requesterName, t, progressBar, progressPercent, mediaUrl, actionRows = {}, playerState = {}) {
    const musicIcon = getEmoji('music') || '🎵';
    const titleIcon = getEmoji('music') || '🎧';
    const infoIcon = getEmoji('info') || 'ℹ️';
    const timeIcon = getEmoji('uptime') || '⏱️';
    const queueIcon = getEmoji('queue') || '📄';
    const userIcon = getEmoji('users') || '👤';
    const sourceIcon = getEmoji('servers') || '🌐';
    const playIcon = getEmoji('play') || '▶️';
    const pauseIcon = getEmoji('pause') || '⏸️';
    const loopIcon = getEmoji('settings') || '🔁';
    const controlsIcon = getEmoji('settings') || '⚙️';
    const manageIcon = getEmoji('owner') || '👑';
    const filterIcon = getEmoji('servers') || '🌐';
    const byText = t.trackInfo?.by || 'by';
    const isPaused = playerState.paused === true;
    const loopMode = playerState.loop || 'none';
    const isLoopOn = loopMode !== 'none';
    const sourceName = formatSourceName(track.info?.sourceName);
    const stateLabel = isPaused ? (t.playerState?.paused || 'Paused') : (t.playerState?.playing || 'Playing');
    const loopStateLabel = isLoopOn ? (t.playerState?.loopOn || 'Loop On') : (t.playerState?.loopOff || 'Loop Off');
    const infoLine = `${timeIcon} ${formatDuration(track.info.length)} • ${userIcon} ${requesterName || (t.trackInfo?.unknown || 'Unknown')} • ${sourceIcon} ${sourceName}`;
    const stateLine1 = `${isPaused ? pauseIcon : playIcon} ${stateLabel}`;
    const stateLine2 = `${loopIcon} ${loopStateLabel}`;
    const durationLine = `${timeIcon} ${formatDuration(track.info.length)}`;
    const requesterLine = `${userIcon} ${requesterName || (t.trackInfo?.unknown || 'Unknown')}`;
    const sourceLine = `${sourceIcon} ${sourceName}`;
    const queueHint = `${queueIcon} ${playerState.queueLength || 0} ${playerState.queueLength === 1 ? 'song' : 'songs'} in queue`;
    const tryHint = buildRandomTryHint(playerState.commandMentionMap);
    const showTitleBlock = !mediaUrl;

    const container = new ContainerBuilder();

    if (mediaUrl) {
        const mediaGallery = new MediaGalleryBuilder().addItems(
            (mediaItem) => mediaItem
                .setURL(mediaUrl)
                .setDescription(`${track.info?.title || 'Unknown Title'} - ${track.info?.author || 'Unknown Artist'}`)
        );

        container
            .addSeparatorComponents((separator) => separator)
            .addMediaGalleryComponents(mediaGallery);
    }

    if (showTitleBlock) {
        container.addTextDisplayComponents(
            (textDisplay) => textDisplay.setContent(
                `### ${titleIcon} ${track.info.title || 'Unknown Title'}\n` +
                `${byText} ${track.info.author || (t.trackInfo?.unknownArtist || 'Unknown Artist')}`
            )
        );
    }

    const showSongDetails = !mediaUrl || config.metadataTag === true;
    if (showSongDetails) {
        container
            .addSeparatorComponents((separator) => separator)
            .addTextDisplayComponents(
                (textDisplay) => textDisplay.setContent(
                    `### ${infoIcon} ${t.songDetailsTitle || 'Song Details'}\n` +
                    `${stateLine1}\n` +
                    `${stateLine2}\n` +
                    `${durationLine}\n` +
                    `${requesterLine}\n` +
                    `${sourceLine}\n` +
                    `${queueHint}`
                )
            );
    }

    if (actionRows?.playbackRow) {
        container
            .addSeparatorComponents((separator) => separator)
            .addTextDisplayComponents((textDisplay) => textDisplay.setContent(`### ${controlsIcon} Playback`))
            .addActionRowComponents(actionRows.playbackRow);
    }

    if (actionRows?.manageRow) {
        container
            .addSeparatorComponents((separator) => separator)
            .addTextDisplayComponents((textDisplay) => textDisplay.setContent(`### ${manageIcon} Library`))
            .addActionRowComponents(actionRows.manageRow);
    }

    if (actionRows?.filterRow) {
        container
            .addSeparatorComponents((separator) => separator)
            .addTextDisplayComponents((textDisplay) => textDisplay.setContent(`### ${filterIcon} Effects`))
            .addActionRowComponents(actionRows.filterRow);
    }

    container
        .addSeparatorComponents((separator) => separator)
        .addTextDisplayComponents((textDisplay) => textDisplay.setContent(tryHint));

    return container;
}

async function sendMessageWithPermissionsCheck(channel, components, attachment) {
    try {
        const permissions = channel.permissionsFor(channel.guild.members.me);
        const needsAttachPermission = !!attachment;
        if (!permissions.has(PermissionsBitField.Flags.SendMessages) ||
            !permissions.has(PermissionsBitField.Flags.EmbedLinks)) {
            const lang = getLangSync();
            console.error(lang.console?.player?.lacksPermissions || "Bot lacks necessary permissions to send messages in this channel.");
            return;
        }

        // If file attachments are not allowed, gracefully drop card media and still send controls.
        let safeComponents = components;
        let safeAttachment = attachment;
        if (needsAttachPermission && !permissions.has(PermissionsBitField.Flags.AttachFiles)) {
            safeComponents = stripMediaGallery(components);
            safeAttachment = null;
        }

        const messageOptions = {
            components: safeComponents,
            flags: MessageFlags.IsComponentsV2
        };
        
        if (safeAttachment) {
            messageOptions.files = [safeAttachment];
        }
        
        try {
            const message = await channel.send(messageOptions);
            return message;
        } catch (sendError) {
            // Fallback: remove media gallery/attachments and still send core controls/embed.
            const fallbackComponents = stripMediaGallery(components);
            const fallbackOptions = {
                components: fallbackComponents,
                flags: MessageFlags.IsComponentsV2
            };
            try {
                const message = await channel.send(fallbackOptions);
                return message;
            } catch (_) {
             
                const minimalOptions = {
                    components: fallbackComponents,
                    flags: MessageFlags.IsComponentsV2
                };
                const message = await channel.send(minimalOptions);
                return message;
            }
        }
    } catch (error) {
        const langSync = getLangSync();
        console.error(langSync.console?.player?.errorSendingMessage?.replace('{message}', error.message) || "Error sending message:", error.message);
        const lang = await getLang(channel.guildId).catch(() => ({ console: { player: {} } }));
        const t = lang.console?.player || {};
        const errorContainer = cardFromMessage(
            `${t.unableToSendMessage?.title || '## ⚠️ Unable to Send Message'}\n\n` +
            `${t.unableToSendMessage?.message || 'Unable to send message. Check bot permissions.'}`,
            'Unable to Send Message'
        );
        await channel.send({ 
            components: [errorContainer],
            flags: MessageFlags.IsComponentsV2
        }).catch(() => {});
    }
}

async function sendTransientCard(channel, message, deleteMs = 5000, fallbackTitle = 'Notice') {
    const container = cardFromMessage(message, fallbackTitle);
    const sent = await channel.send({
        components: [container],
        flags: MessageFlags.IsComponentsV2
    });
    setTimeout(() => sent.delete().catch(() => {}), deleteMs);
    return sent;
}

async function initializePlayer(client) {
    const nodeManager = await initializeLavalinkManager(client);
    client.riffy = nodeManager.riffy;
    client.lavalinkManager = nodeManager;
    client.nodeManager = nodeManager;


    const handleTrackFailure = async (player, track, payload) => {
        const trackTitle = track?.info?.title || 'unknown';
        const exception = payload?.exception || payload?.error || payload;
        const errorMsg = exception?.message || exception?.cause || payload?.reason || 'Lavalink reported a track error';
        const isTimeout = /timeout|timed out|sockettimeout/i.test(String(errorMsg));

        console.error(`[ LAVALINK ][TRACK ERROR ] guild=${player?.guildId || 'unknown'} track="${trackTitle}" message="${String(errorMsg)}" payload=${JSON.stringify(payload || {}).slice(0, 1200)}`);

        const channel = client.channels.cache.get(player?.textChannel);
        if (channel) {
            const lang = await getLang(player.guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};
            let errorMessage = t.trackError?.message || 'Failed to load the track.';
            if (isTimeout) {
                errorMessage = t.trackError?.timeoutMessage || 'Connection timeout while loading the track.';
            }
            const trackErrorCard = cardFromMessage(
                `${t.trackError?.title || '## ⚠️ Track Error'}\n\n` +
                `${errorMessage}\n` +
                `${t.trackError?.skipping || 'Skipping to the next song...'}`,
                'Track Error'
            );
            channel.send({
                components: [trackErrorCard],
                flags: MessageFlags.IsComponentsV2
            }).catch(() => {}).then(msg => {
                if (msg) setTimeout(() => msg.delete().catch(() => {}), 5000);
            });
        }

        if (player && !player.destroyed) {
            try { await player.stop(); } catch (stopError) {
                console.warn(`[ LAVALINK ][TRACK ERROR ] Could not stop failed track: ${stopError?.message || stopError}`);
            }
        }
    };

    // EventEmitter does not await async listeners; explicitly catch failures from
    // the shared handler so a Discord API or malformed payload error cannot become
    // an unhandled rejection.
    const safelyHandleTrackFailure = (...args) => {
        handleTrackFailure(...args).catch((error) => {
            console.error(`[ LAVALINK ][TRACK ERROR HANDLER ] guild=${args[0]?.guildId || 'unknown'} error=${error?.stack || error}`);
        });
    };

    // Riffy 1.0.12 emits "trackError"; keep the legacy event listener for older builds.
    client.riffy.on("trackError", safelyHandleTrackFailure);
    client.riffy.on("trackException", (player, error) => safelyHandleTrackFailure(player, null, { exception: error }));

    const handleTrackStuck = async (player, track, payload) => {
        const title = track?.info?.title || 'unknown';
        console.warn(`[ LAVALINK ][TRACK STUCK ] guild=${player?.guildId || 'unknown'} track="${title}" payload=${JSON.stringify(payload || {}).slice(0, 1200)}`);
        if (player && !player.destroyed) {
            try { await player.stop(); } catch (stopError) {
                console.warn(`[ LAVALINK ][TRACK STUCK ] Could not stop stuck track: ${stopError?.message || stopError}`);
            }
        }
    };

    // Riffy/EventEmitter does not await listener promises; catch the full
    // stuck-track handler so diagnostic or future async failures stay contained.
    client.riffy.on("trackStuck", (player, track, payload) => {
        handleTrackStuck(player, track, payload).catch((error) => {
            console.error(`[ LAVALINK ][TRACK STUCK HANDLER ] guild=${player?.guildId || "unknown"} error=${error?.stack || error}`);
        });
    });

    const handleTrackStart = async (player, track) => {
        console.log(`[ MUSIC DEBUG ] trackStart received; guild=${player?.guildId || 'unknown'}; title=${track?.info?.title || 'unknown'}; destroyed=${Boolean(player?.destroyed)}`);
        if (!track || !track.info) {
            const lang = getLangSync();
            console.error(`[ LAVALINK ] ${lang.console?.player?.trackNull?.replace('{guildId}', player.guildId) || `Track is null or missing info for guild ${player.guildId} - ignoring event`}`);
            return;
        }

        await new Promise(resolve => setTimeout(resolve, 200));

        const currentPlayer = getActiveRiffy(client)?.players?.get(player.guildId);
        if (!currentPlayer || currentPlayer !== player || player.destroyed) {
            const lang = getLangSync();
            console.error(`[ LAVALINK ] ${lang.console?.player?.playerInvalid?.replace('{guildId}', player.guildId) || `Player invalid or destroyed for guild ${player.guildId} - ignoring event`}`);
            return;
        }

        if (client.statusManager && track.info.title) {
            await client.statusManager.onTrackStart(player.guildId).catch(() => {});
        }

        const channel = client.channels.cache.get(player.textChannel);
        if (!channel) {
            const lang = getLangSync();
            console.error(`[ LAVALINK ] ${lang.console?.player?.channelNotFound?.replace('{guildId}', player.guildId) || `Channel not found for guild ${player.guildId}`}`);
            return;
        }

        const guildId = player.guildId;
        const trackUri = track.info.uri;
        const requester = requesters.get(trackUri);
        const lang = await getLang(guildId).catch(() => {
            const langSync = getLangSync();
            console.error(`[ PLAYER ] Failed to load language for guild ${guildId}, using default: ${langSync.console ? 'loaded' : 'failed'}`);
            return langSync;
        });
        const t = lang.console?.player || {};
        
        if (!t.trackInfo && !t.controls) {
            const langSync = getLangSync();
            console.warn(`[ PLAYER ] Language object missing player keys for guild ${guildId}. Using sync fallback.`);
            if (langSync.console?.player) {
                Object.assign(t, langSync.console.player);
            }
        }

        try {
            if (playlistCollection) {
                await playlistCollection.updateOne(
                    { guildId, name: '__HISTORY__' },
                    {
                        $push: {
                            songs: {
                                $each: [trackUri],
                                $slice: -100
                            }
                        }
                    },
                    { upsert: true }
                );
            }
        } catch (error) {
            const lang = getLangSync();
            console.error(lang.console?.player?.errorSavingHistory || "Error saving to history:", error);
        }

        try {
            await cleanupPreviousTrackMessages(channel, guildId);
            
            await new Promise(resolve => setTimeout(resolve, 500));
            const canAttachFiles = channel.permissionsFor(channel.guild.members.me)?.has(PermissionsBitField.Flags.AttachFiles);
            
            let attachment = null;
            let cardBufferForCache = null;

            if (useGeneratedSongCard) {
                // Extract YouTube ID from track URI for better thumbnail fetching
                let thumbnailURL = track.info.thumbnail || '';
                const trackUri = track.info.uri || '';
                
                // If thumbnail is missing or invalid, try to extract from URI
                if ((!thumbnailURL || !thumbnailURL.startsWith('http')) && trackUri) {
                    // Pass the URI so we can extract YouTube ID from it
                    thumbnailURL = trackUri;
                }
                
                try {
                    const cardBuffer = await musicCard.generateCard({
                        thumbnailURL: thumbnailURL,
                        trackURI: trackUri, // Pass URI separately for YouTube ID extraction
                        songTitle: track.info.title,
                        songArtist: track.info.author || 'Unknown Artist',
                        trackRequester: requester,
                        isPlaying: true,
                        showVisualizer: config.showVisualizer !== false,
                        currentPositionMs: 0,
                        totalDurationMs: track.info.length || 0,
                    });
                    if (cardBuffer && cardBuffer.length > 0) {
                        cardBufferForCache = cardBuffer;
                        attachment = new AttachmentBuilder(cardBuffer, { name: 'song-banner.png' });
                    }
                } catch (error) {
                    const langSync = getLangSync();
                    console.warn(langSync.console?.player?.errorMusicCard?.replace('{message}', error.message) || `Music card render failed, sending embed without card: ${error.message}`);
                }
            }

            const commandMentionMap = await getCommandMentionMap(client);
            const actionRows = buildPlayerActionRows(player.paused, player.loop, guildActiveFilter.get(guildId) || null);
            const nowPlayingContainer = buildNowPlayingContainer(
                track,
                requester,
                t,
                config.showProgressBar !== false ? createProgressBar(0, track.info.length) : null,
                0,
                attachment && canAttachFiles ? 'attachment://song-banner.png' : null,
                actionRows,
                { paused: player.paused, loop: player.loop, currentPosition: 0, queueLength: player.queue.length, commandMentionMap }
            );
            const components = [nowPlayingContainer];

            const message = await sendMessageWithPermissionsCheck(channel, components, canAttachFiles ? attachment : null);
            
            if (!message) {
                const langSync = getLangSync();
                console.error(langSync.console?.player?.errorSendingEmbed?.replace('{guildId}', guildId) || `Failed to send embed for track ${track.info.title} in guild ${guildId}`);
                return;
            }

            const sentMediaUrl = message.attachments?.first()?.url || null;
            if (sentMediaUrl || cardBufferForCache) {
                setTrackMediaCache(guildId, track.info.uri, sentMediaUrl, cardBufferForCache);
            } else {
                clearTrackMediaCache(guildId);
            }
            
            if (!guildTrackMessages.has(guildId)) {
                guildTrackMessages.set(guildId, []);
            }
            guildTrackMessages.get(guildId).push({
                messageId: message.id,
                channelId: channel.id,
                type: 'track'
            });

            nowPlayingMessages.set(guildId, {
                messageId: message.id,
                channelId: channel.id,
                player: player,
                trackUri: track.info.uri
            });

            // startProgressUpdates is async; store the actual interval handle, not its Promise.
            const intervalId = await startProgressUpdates(client, guildId, message, player, track);
            if (intervalId) {
                progressUpdateIntervals.set(guildId, intervalId);
            }

            const collector = setupCollector(client, player, channel, message);

        } catch (error) {
            const langSync = getLangSync();
            console.error(langSync.console?.player?.errorMusicCard?.replace('{message}', error.message) || "Error creating or sending music card:", error.message);
            const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};
            const loadCardError = cardFromMessage(
                `${t.unableToLoadCard?.title || '## ⚠️ Unable to Load Track Card'}\n\n` +
                `${t.unableToLoadCard?.message || 'Unable to load track card. Continuing playback...'}`,
                'Track Card Error'
            );
            await channel.send({ 
                components: [loadCardError],
                flags: MessageFlags.IsComponentsV2
            }).catch(() => {});
        }
    };

    // EventEmitter does not await async listeners. Keep the full track-start
    // lifecycle rejection-safe, including operations before the inner
    // message/card error handler.
    client.riffy.on("trackStart", (player, track) => {
        handleTrackStart(player, track).catch((error) => {
            console.error(`[ PLAYER EVENT ] trackStart handler failed; guild=${player?.guildId || "unknown"}; error=${error?.stack || error}`);
        });
    });

    // Sample Riffy player updates so silent playback can be distinguished from a stalled track.
    // Riffy emits playerUpdate frequently; throttle logs per guild to avoid flooding the host console.
    client.riffy.on("playerUpdate", (player, payload) => {
        const guildId = player?.guildId || 'unknown';
        const now = Date.now();
        const lastLoggedAt = lastPlayerUpdateDebug.get(guildId) || 0;
        if (now - lastLoggedAt < 10000) return;
        lastPlayerUpdateDebug.set(guildId, now);

        const state = payload?.state || {};
        const position = Number.isFinite(state.position) ? state.position : player?.position;
        const connected = typeof state.connected === 'boolean' ? state.connected : player?.connected;
        const ping = state.ping ?? player?.ping ?? 'unknown';
        const voice = player?.connection?.voice || {};
        const connectionReady = Boolean(player?.connection?.isReady);
        const nodeConnected = Boolean(player?.node?.connected);
        console.log(
            `[ MUSIC DEBUG ] playerUpdate guild=${guildId} position=${Number.isFinite(position) ? position : 'unknown'}ms connected=${Boolean(connected)} playing=${Boolean(player?.playing)} paused=${Boolean(player?.paused)} volume=${player?.volume ?? 'unknown'} connectionReady=${connectionReady} establishing=${Boolean(player?.connection?.establishing)} session=${Boolean(voice.sessionId)} endpoint=${Boolean(voice.endpoint)} token=${Boolean(voice.token)} nodeConnected=${nodeConnected} ping=${ping} current="${player?.current?.info?.title || 'none'}" queue=${player?.queue?.length ?? 'unknown'} payloadState=${JSON.stringify(state).slice(0, 500)}`
        );
    });

    client.riffy.on("trackEnd", async (player, track, payload) => {
        const guildId = player?.guildId || 'unknown';
        try {
            console.log(`[ MUSIC DEBUG ] trackEnd guild=${guildId} title="${track?.info?.title || 'unknown'}" reason=${payload?.reason || payload?.type || 'unknown'} queue=${player?.queue?.length ?? 'unknown'}`);
            clearTrackMediaCache(guildId);

            if (client.statusManager) {
                await client.statusManager.onTrackEnd(guildId).catch(() => {});
            }

            clearProgressUpdates(guildId);
            const channel = client.channels.cache.get(player?.textChannel);
            if (channel) {
                const settings = await getAutoplaySettings(guildId).catch(() => ({}));
                const hasNextTrack = (player?.queue?.length || 0) > 0 || player?.loop === "queue" || player?.loop === "track" || settings?.autoplay;

                if (!hasNextTrack) {
                    await cleanupTrackMessages(client, player);
                } else {
                    clearTrackMediaCache(guildId);
                }
            }
        } catch (error) {
            console.error(`[ PLAYER EVENT ] trackEnd handler failed; guild=${guildId}; error=${error?.stack || error}`);
        }
    });

    client.riffy.on("socketClosed", (player, payload) => {
        console.warn(`[ VOICE DEBUG ] socketClosed guild=${player?.guildId || 'unknown'} payload=${JSON.stringify(payload || {}).slice(0, 1200)}`);
    });

    client.riffy.on("playerDisconnect", async (player) => {
        const guildId = player?.guildId || 'unknown';
        try {
            console.warn(`[ VOICE DEBUG ] playerDisconnect guild=${guildId} channel=${player?.voiceChannel || 'unknown'}`);
            clearTrackMediaCache(guildId);

            if (client.statusManager) {
                await client.statusManager.onPlayerDisconnect(guildId).catch(() => {});
            }

            clearProgressUpdates(guildId);
            await cleanupTrackMessages(client, player);
        } catch (error) {
            console.error(`[ PLAYER EVENT ] playerDisconnect handler failed; guild=${guildId}; error=${error?.stack || error}`);
        }
    });

    client.riffy.on("queueEnd", async (player) => {
        const guildId = player?.guildId || 'unknown';
        let channel = null;

        try {
            channel = player?.textChannel
                ? client.channels.cache.get(player.textChannel)
                : null;
            clearTrackMediaCache(guildId);
            const settings = await getAutoplaySettings(guildId);
            const is24_7 = settings?.twentyfourseven;
    
            if (settings?.autoplay) {
                await cleanupPreviousTrackMessages(channel, guildId);
                
                try {
                    const nextTrack = await player.autoplay(player);

                    if (!nextTrack) {
                        await cleanupTrackMessages(client, player);
                        const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
                        const t = lang.console?.player || {};
                        if (!is24_7) {
                            await player.destroy();
                            await sendTransientCard(channel, t.queueEnd?.noMoreAutoplay || "⚠️ **No more tracks to autoplay. Disconnecting...**", 5000, 'Autoplay Ended');
                        } else {
                            await sendTransientCard(channel, t.queueEnd?.twentyfoursevenEmpty || "🔄 **24/7 Mode: Bot will stay in voice channel. Queue is empty.**", 5000, 'Queue Empty');
                        }
                    }
                } catch (autoplayError) {
                    // Autoplay failed - handle gracefully
                    const langSync = getLangSync();
                    console.warn(`${colors.yellow}[ AUTOPLAY ]${colors.reset} Autoplay failed for guild ${guildId}: ${autoplayError.message}`);
                    await cleanupTrackMessages(client, player);
                    const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
                    const t = lang.console?.player || {};
                    if (!is24_7) {
                        await player.destroy();
                        await sendTransientCard(channel, t.queueEnd?.noMoreAutoplay || "⚠️ **No more tracks to autoplay. Disconnecting...**", 5000, 'Autoplay Ended');
                    } else {
                        await sendTransientCard(channel, t.queueEnd?.twentyfoursevenEmpty || "🔄 **24/7 Mode: Bot will stay in voice channel. Queue is empty.**", 5000, 'Queue Empty');
                    }
                }
            } else {
                await cleanupTrackMessages(client, player);
                const lang = await getLang(guildId).catch(() => ({ player: {}, console: {} }));
                const t = lang.console?.player || {};
                const langSync = getLangSync();
                console.log(langSync.console?.player?.autoplayDisabled?.replace('{guildId}', guildId) || `Autoplay is disabled for guild: ${guildId}`);
                if (!is24_7) {
                    await player.destroy();
                    await sendTransientCard(channel, t.queueEnd?.queueEndedAutoplayDisabled || "🎶 **Queue has ended. Autoplay is disabled.**", 5000, 'Queue Ended');
                } else {
                    await sendTransientCard(channel, t.queueEnd?.twentyfoursevenEmpty || "🔄 **24/7 Mode: Bot will stay in voice channel. Queue is empty.**", 5000, 'Queue Empty');
                }
            }
        } catch (error) {
            const langSync = getLangSync();
            console.error(langSync.console?.player?.errorQueueEnd || "Error handling queue end:", error);

            // Do not query MongoDB again here: the original failure may mean
            // the database topology is closed, and a second query can become
            // an unhandled rejection. Treat unavailable settings as disabled.
            await cleanupTrackMessages(client, player).catch(() => {});
            const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};

            try {
                if (typeof player.destroy === 'function') await player.destroy();
            } catch (destroyError) {
                console.warn(`[ PLAYER ] Failed to destroy ended player for guild ${guildId}: ${destroyError.message}`);
            }

            if (channel) {
                await sendTransientCard(
                    channel,
                    t.queueEnd?.queueEmpty || "👾 **Queue Empty! Disconnecting...**",
                    5000,
                    'Queue Empty'
                ).catch(() => {});
            }
        }
    });
}

async function cleanupPreviousTrackMessages(channel, guildId) {
    const messages = guildTrackMessages.get(guildId) || [];
    
    for (const messageInfo of messages) {
        try {
            const fetchChannel = channel.client.channels.cache.get(messageInfo.channelId);
            if (fetchChannel) {
                const message = await fetchChannel.messages.fetch(messageInfo.messageId).catch(() => null);
                if (message) {
                    await message.delete().catch(() => {});
                }
            }
        } catch (error) {
            const lang = getLangSync();
            console.error(lang.console?.player?.errorCleanupPrevious || "Error cleaning up previous track message:", error);
        }
    }

    guildTrackMessages.set(guildId, []);
}

async function cleanupTrackMessages(client, player) {
    const guildId = player.guildId;
    clearTrackMediaCache(guildId);
    clearProgressUpdates(guildId);
    
    const messages = guildTrackMessages.get(guildId) || [];
    
    for (const messageInfo of messages) {
        try {
            const channel = client.channels.cache.get(messageInfo.channelId);
            if (channel) {
                const message = await channel.messages.fetch(messageInfo.messageId).catch(() => null);
                if (message) {
                    await message.delete().catch(() => {});
                }
            }
        } catch (error) {
            const lang = getLangSync();
            console.error(lang.console?.player?.errorCleanupTrack || "Error cleaning up track message:", error);
        }
    }

    guildTrackMessages.set(guildId, []);
    nowPlayingMessages.delete(guildId);
}
function formatDuration(ms) {
    const seconds = Math.floor((ms / 1000) % 60);
    const minutes = Math.floor((ms / (1000 * 60)) % 60);
    const hours = Math.floor((ms / (1000 * 60 * 60)) % 24);

    return [
        hours > 0 ? `${hours}h` : null,
        minutes > 0 ? `${minutes}m` : null,
        `${seconds}s`,
    ]
        .filter(Boolean)
        .join(' ');
}

async function refreshNowPlayingPanel(client, guildId) {
    const stored = nowPlayingMessages.get(guildId);
    if (!stored) return;

    const player = getActiveRiffy(client)?.players?.get(guildId);
    if (!player || player.destroyed || !player.current) return;

    const channel = client.channels.cache.get(stored.channelId);
    if (!channel) return;

    const msg = await channel.messages.fetch(stored.messageId).catch(() => null);
    if (!msg) return;

    const track = player.current;
    const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
    const t = lang.console?.player || {};
    const requester = requesters.get(track.info.uri) || (t.trackInfo?.unknown || 'Unknown');
    const commandMentionMap = await getCommandMentionMap(client);
    const progressBar = createProgressBar(player.position || 0, track.info.length || 1);
    const canAttachFiles = channel.permissionsFor(channel.guild.members.me)?.has(PermissionsBitField.Flags.AttachFiles);
    const cachedMedia = useGeneratedSongCard ? getTrackMediaCache(guildId, track.info.uri) : null;
    let mediaUrl = null;
    let mediaAttachment = null;
    if (useGeneratedSongCard) {
        if (cachedMedia?.cardBuffer && canAttachFiles) {
            mediaAttachment = new AttachmentBuilder(cachedMedia.cardBuffer, { name: 'song-banner.png' });
            mediaUrl = 'attachment://song-banner.png';
        } else if (cachedMedia?.mediaUrl) {
            mediaUrl = cachedMedia.mediaUrl;
        }
        if (!mediaUrl) {
            mediaUrl = msg.attachments?.first()?.url || null;
            if (mediaUrl) {
                setTrackMediaCache(guildId, track.info.uri, mediaUrl, cachedMedia?.cardBuffer || null);
            }
        }
    }
    const actionRows = buildPlayerActionRows(player.paused, player.loop, guildActiveFilter.get(guildId) || null);

    const container = buildNowPlayingContainer(
        track,
        requester,
        t,
        config.showProgressBar !== false ? progressBar : null,
        Math.min(100, Math.round(((player.position || 0) / (track.info.length || 1)) * 100)),
        mediaUrl,
        actionRows,
        {
            paused: player.paused,
            loop: player.loop,
            currentPosition: player.position || 0,
            queueLength: player.queue.length,
            commandMentionMap
        }
    );

    const editPayload = {
        components: [container],
        flags: MessageFlags.IsComponentsV2
    };
    if (mediaAttachment) {
        editPayload.files = [mediaAttachment];
    }

    await msg.edit(editPayload).catch(() => {});
}

function setupCollector(client, player, channel, message) {
    const filter = i => [
        'loopToggle', 'skipTrack', 'stopTrack', 'togglePlayback',
        'player_favorite', 'player_add_song', 'player_volume', 'player_save_song',
        'player_queue', 'player_shuffle', 'player_filter_select', 'player_filter_clear'
    ].includes(i.customId);

    // Keep the controls active for the full lifetime of this now-playing message.
    const collector = message.createMessageComponentCollector({ filter });

    collector.on('collect', async i => {
        try {
            const member = i.member?.voice
                ? i.member
                : await channel.guild.members.fetch(i.user.id).catch(() => null);
            const voiceChannel = member?.voice?.channel;
            const playerChannel = player.voiceChannel;

            if (!voiceChannel || voiceChannel.id !== playerChannel) {
                await i.reply({
                    content: '🔒 You need to be in the same voice channel as the bot to use music controls.',
                    flags: MessageFlags.Ephemeral
                }).catch(() => {});
                return;
            }

        if (i.customId === 'player_add_song') {
            try {
                await i.showModal(createAddSongModal());
            } catch (error) {
                await i.reply({ content: '⚠️ Could not open the Add Song form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                return;
            }
            const modal = await i.awaitModalSubmit({
                filter: (m) => m.customId === 'player_modal_addsong' && m.user.id === i.user.id,
                time: 60000
            }).catch(() => null);
            if (modal) {
                await handlePlayerModalSubmit(client, modal, player, channel);
            }
            return;
        }

        if (i.customId === 'player_volume') {
            try {
                await i.showModal(createVolumeModal(player.volume));
            } catch (error) {
                await i.reply({ content: '⚠️ Could not open the Volume form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                return;
            }
            const modal = await i.awaitModalSubmit({
                filter: (m) => m.customId === 'player_modal_volume' && m.user.id === i.user.id,
                time: 60000
            }).catch(() => null);
            if (modal) {
                await handlePlayerModalSubmit(client, modal, player, channel);
            }
            return;
        }

        if (i.customId === 'player_save_song') {
            try {
                await i.showModal(createSaveSongModal());
            } catch (error) {
                await i.reply({ content: '⚠️ Could not open the Save Song form. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
                return;
            }
            const modal = await i.awaitModalSubmit({
                filter: (m) => m.customId === 'player_modal_save_song' && m.user.id === i.user.id,
                time: 60000
            }).catch(() => null);
            if (modal) {
                await handlePlayerModalSubmit(client, modal, player, channel);
            }
            return;
        }

            const activePlayer = getActiveRiffy(client)?.players?.get(player.guildId);
            if (!player || player.destroyed || activePlayer !== player) {
                await i.reply({ content: '⚠️ This music panel is no longer active. Start playback again with /play.', flags: MessageFlags.Ephemeral }).catch(() => {});
                return;
            }

            const deferred = await safeDeferUpdate(i);
            if (!deferred && !i.deferred && !i.replied) return;

            await handleInteraction(client, i, player, channel);
        } catch (error) {
            console.error('[ MUSIC PANEL ] Button handler failed:', error);
            const payload = { content: '⚠️ This music control could not be completed. Please try again.', flags: MessageFlags.Ephemeral };
            if (i.deferred || i.replied) {
                await i.followUp(payload).catch(() => {});
            } else {
                await i.reply(payload).catch(() => {});
            }
        }
    });

    collector.on('end', () => {
    });

    return collector;
}

function saveSongToRuntime(serverId, userId, playlistName, songUrl) {
    const key = `${serverId}:${userId}:${playlistName}`;
    const saved = runtimeSavedPlaylists.get(key) || [];
    const alreadySaved = saved.some(song => song.url === songUrl);
    if (!alreadySaved) {
        saved.push({ url: songUrl });
        runtimeSavedPlaylists.set(key, saved);
    }
    return { alreadySaved, count: saved.length };
}

async function handleInteraction(client, i, player, channel) {
    const lang = await getLang(channel.guildId).catch(() => ({ console: { player: {} } }));
    const t = lang.console?.player || {};
    
    switch (i.customId) {
        case 'loopToggle':
            await toggleLoop(player, channel, t);
            await refreshNowPlayingPanel(client, player.guildId);
            break;
        case 'skipTrack':
            const guildId = player.guildId;
            clearProgressUpdates(guildId);
            await player.stop();
            await sendEmbed(channel, t.controls?.skip || "⏭️ **Skipping to next song...**");
            break;
        case 'disableLoop':
            await disableLoop(player, channel, t);
            break;
        case 'showLyrics':
            await showLyrics(client, channel, player);
            break;
        case 'clearQueue':
            player.queue.clear();
            await sendEmbed(channel, t.controls?.queueCleared || "🗑️ **Queue has been cleared!**");
            break;
        case 'stopTrack': {
            if (!player || player.destroyed) {
                await sendEmbed(channel, t.controls?.playerDestroyed || '❌ **Player is not available!**');
                break;
            }
            const settings = await getAutoplaySettings(player.guildId).catch(() => ({}));
            const is24_7 = settings?.twentyfourseven === true;
            await cleanupTrackMessages(client, player);
            player.queue.clear();
            await player.stop();
            if (!is24_7) {
                await player.destroy();
            }
            await sendEmbed(
                channel,
                is24_7
                    ? '⏹️ **Playback stopped. 24/7 mode is enabled, so I will stay in the voice channel.**'
                    : (t.controls?.playbackStopped || '⏹️ **Playback stopped and the player disconnected.**')
            );
            break;
        }
        case 'togglePlayback':
            try {
                if (!player || player.destroyed) {
                    await sendEmbed(channel, t.controls?.playerDestroyed || '❌ **Player is not available!**');
                    return;
                }
                if (player.paused) {
                    await player.pause(false);
                    await sendEmbed(channel, t.controls?.playbackResumed || '▶️ **Playback has been resumed!**');
                } else {
                    await player.pause(true);
                    await sendEmbed(channel, t.controls?.playbackPaused || '⏸️ **Playback has been paused!**');
                }
                await refreshNowPlayingPanel(client, player.guildId);
            } catch (error) {
                const langSync = getLangSync();
                console.warn(`${colors.cyan}[ PLAYER ]${colors.reset} ${colors.yellow}Toggle playback error: ${error.message}${colors.reset}`);
                await sendEmbed(channel, t.controls?.resumeError || '⚠️ **Failed to change playback state. Please try again.**');
            }
            break;
        case 'player_favorite': {
            try {
                const current = player.current?.info;
                if (!current?.uri) {
                    await sendEmbed(channel, '❌ **No active song to favorite.**');
                    return;
                }

                const userId = i.user.id;
                const serverId = channel.guild.id;
                const serverName = channel.guild.name;
                const playlistName = PLAYER_FAVORITES_NAME;
                const legacyPlaylistName = `${LEGACY_PLAYER_FAVORITES_NAME}_${userId}`;
                if (!playlistCollection) {
                    const result = saveSongToRuntime(serverId, userId, playlistName, current.uri);
                    await sendEmbed(channel, result.alreadySaved
                        ? 'ℹ️ **This song is already in your Favorites (session only).**'
                        : '⭐ **Added to Favorites for this session. Configure MONGODB_URI to keep it after restarts.**');
                    break;
                }
                let existing = await playlistCollection.findOne({ name: playlistName, userId, serverId });

                if (!existing) {
                    const legacy = await playlistCollection.findOne({ name: legacyPlaylistName, userId, serverId });
                    if (legacy) {
                        await playlistCollection.updateOne(
                            { _id: legacy._id },
                            { $set: { name: playlistName, isPrivate: true } }
                        );
                        existing = await playlistCollection.findOne({ _id: legacy._id });
                    }
                }

                if (!existing) {
                    await playlistCollection.insertOne({
                        name: playlistName,
                        songs: [],
                        isPrivate: true,
                        userId,
                        serverId,
                        serverName
                    });
                }

                const songEntry = { url: current.uri };
                await playlistCollection.updateOne(
                    { name: playlistName, userId, serverId },
                    { $addToSet: { songs: songEntry } }
                );

                await sendEmbed(channel, '✅ **Added to Favorites.**');
            } catch (error) {
                const fallbackTrack = player?.current?.info;
                if (fallbackTrack?.uri) {
                    const result = saveSongToRuntime(channel.guild.id, i.user.id, PLAYER_FAVORITES_NAME, fallbackTrack.uri);
                    console.warn(`[ MUSIC PANEL ] Favorite saved to runtime memory after database error: ${error.message}`);
                    await sendEmbed(channel, result.alreadySaved
                        ? 'ℹ️ **This song is already in your Favorites (session only).**'
                        : '⭐ **Added to Favorites for this session. Database is unavailable, so it will not survive a restart.**');
                } else {
                    await sendEmbed(channel, '⚠️ **Failed to add favorite: no active song is available.**');
                }
            }
            break;
        }
        case 'player_filter_select': {
            const selectedFilter = i.values?.[0];
            if (selectedFilter === '__clear__') {
                await player.filters.clearFilters();
                guildActiveFilter.delete(player.guildId);
                await refreshNowPlayingPanel(client, player.guildId);
                await sendEmbed(channel, '🧹 **Filters cleared.**');
                break;
            }
            const applied = await applyFilterByKey(player, selectedFilter);
            if (!applied) {
                await sendEmbed(channel, '⚠️ **Invalid filter selection.**');
                return;
            }
            guildActiveFilter.set(player.guildId, selectedFilter);
            await refreshNowPlayingPanel(client, player.guildId);
            await sendEmbed(channel, `🎛️ **Filter applied:** ${selectedFilter}`);
            break;
        }
        case 'player_filter_clear': {
            await player.filters.clearFilters();
            guildActiveFilter.delete(player.guildId);
            await refreshNowPlayingPanel(client, player.guildId);
            await sendEmbed(channel, '🧹 **Filters cleared.**');
            break;
        }
        case 'player_queue': {
            if (!player.queue.length) {
                await sendEmbed(channel, '📭 **Queue is empty.**');
                return;
            }
            const preview = player.queue.slice(0, 8)
                .map((item, index) => `${index + 1}. ${item.info?.title || 'Unknown title'}`)
                .join('\n');
            await sendEmbed(channel, `📄 **Upcoming Queue**\n\n${preview}`);
            break;
        }
        case 'player_shuffle': {
            if (player.queue.length < 2) {
                await sendEmbed(channel, '🔀 **Need at least 2 songs in queue to shuffle.**');
                return;
            }
            player.queue.shuffle();
            await refreshNowPlayingPanel(client, player.guildId);
            await sendEmbed(channel, '🔀 **Queue shuffled.**');
            break;
        }
        case 'volumeUp':
            await adjustVolume(player, channel, 10, t);
            await refreshNowPlayingPanel(client, player.guildId);
            break;
        case 'volumeDown':
            await adjustVolume(player, channel, -10, t);
            await refreshNowPlayingPanel(client, player.guildId);
            break;
    }
}

async function handlePlayerModalSubmit(client, modal, player, channel) {
    await modal.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

    const activePlayer = player && getActiveRiffy(client)?.players?.get(player.guildId);
    if (!player || player.destroyed || activePlayer !== player) {
        await modal.editReply({ content: '⚠️ This music session has ended. Start playback again with /play.' }).catch(() => {});
        return;
    }

    try {
        if (modal.customId === 'player_modal_addsong') {
            const query = modal.fields.getTextInputValue('query')?.trim();
            if (!query) {
                await modal.editReply({ content: '❌ Please provide a valid song name or URL.' }).catch(() => {});
                return;
            }

            const resolve = await getActiveRiffy(client).resolve({ query, requester: modal.user.username });
            if (!resolve || !Array.isArray(resolve.tracks) || !resolve.tracks.length) {
                await modal.editReply({ content: '❌ No results found for that query.' }).catch(() => {});
                return;
            }

            let added = 0;
            if (resolve.loadType === 'playlist') {
                for (const track of resolve.tracks) {
                    track.info.requester = modal.user.username;
                    player.queue.add(track);
                    requesters.set(track.info.uri, modal.user.username);
                    added++;
                }
            } else {
                const track = resolve.tracks[0];
                track.info.requester = modal.user.username;
                player.queue.add(track);
                requesters.set(track.info.uri, modal.user.username);
                added = 1;
            }

            if (!player.playing && !player.paused && !player.current && player.queue.length > 0) {
                await player.play();
            }

            await refreshNowPlayingPanel(client, player.guildId);
            await modal.editReply({ content: `✅ Added ${added} track${added === 1 ? '' : 's'} to queue.` }).catch(() => {});
            return;
        }

        if (modal.customId === 'player_modal_volume') {
            const raw = modal.fields.getTextInputValue('volume')?.trim();
            const volume = Number.parseInt(raw, 10);
            if (Number.isNaN(volume) || volume < 0 || volume > 200) {
                await modal.editReply({ content: '❌ Volume must be a number between 0 and 200.' }).catch(() => {});
                return;
            }

            await player.setVolume(volume);
            await refreshNowPlayingPanel(client, player.guildId);
            await modal.editReply({ content: `🔊 Volume set to ${volume}%.` }).catch(() => {});
            return;
        }

        if (modal.customId === 'player_modal_save_song') {
            const current = player.current?.info;
            if (!current?.uri) {
                await modal.editReply({ content: '❌ No active song to save.' }).catch(() => {});
                return;
            }

            const rawPlaylistName = modal.fields.getTextInputValue('playlistName')?.trim();
            const playlistName = rawPlaylistName?.slice(0, 80);
            if (!playlistName) {
                await modal.editReply({ content: '❌ Playlist name is required.' }).catch(() => {});
                return;
            }

            const userId = modal.user.id;
            const serverId = channel.guild.id;
            const serverName = channel.guild.name;

            if (!playlistCollection) {
                saveSongToRuntime(serverId, userId, playlistName, current.uri);
                await modal.editReply({ content: `💾 Saved current song to "${playlistName}" for this session. Configure MONGODB_URI to keep it after restarts.` }).catch(() => {});
                return;
            }

            const existing = await playlistCollection.findOne({ name: playlistName, userId, serverId });
            if (!existing) {
                await playlistCollection.insertOne({
                    name: playlistName,
                    songs: [],
                    isPrivate: false,
                    userId,
                    serverId,
                    serverName
                });
            }

            await playlistCollection.updateOne(
                { name: playlistName, userId, serverId },
                { $addToSet: { songs: { url: current.uri } } }
            );

            await modal.editReply({ content: `💾 Saved current song to playlist: ${playlistName}` }).catch(() => {});
        }
    } catch (error) {
        if (modal.customId === 'player_modal_save_song') {
            try {
                const current = player?.current?.info;
                const rawName = modal.fields.getTextInputValue('playlistName')?.trim();
                const playlistName = rawName?.slice(0, 80);
                if (current?.uri && playlistName) {
                    saveSongToRuntime(channel.guild.id, modal.user.id, playlistName, current.uri);
                    console.warn(`[ MUSIC PANEL ] Playlist saved to runtime memory after database error: ${error.message}`);
                    await modal.editReply({ content: `💾 Database unavailable. Saved "${playlistName}" for this session only; it will not survive a restart.` }).catch(() => {});
                    return;
                }
            } catch (_) {}
        }
        await modal.editReply({ content: '⚠️ Failed to process modal action. Please try again.' }).catch(() => {});
    }
}

async function sendEmbed(channel, message) {
    const container = cardFromMessage(message, 'Player Update');
    const sentMessage = await channel.send({ 
        components: [container],
        flags: MessageFlags.IsComponentsV2
    });
    setTimeout(() => sentMessage.delete().catch(console.error), config.embedTimeout * 1000);
}

async function adjustVolume(player, channel, amount, t = {}) {
    const currentVolume = Number.isFinite(Number(player.volume)) ? Number(player.volume) : 100;
    const newVolume = Math.min(200, Math.max(0, currentVolume + amount));
    if (newVolume === currentVolume) {
        await sendEmbed(channel, amount > 0 ? (t.controls?.volumeMax || '🔊 **Volume is already at maximum!**') : (t.controls?.volumeMin || '🔉 **Volume is already at minimum!**'));
    } else {
        await player.setVolume(newVolume);
        await sendEmbed(channel, (t.controls?.volumeChanged || '🔊 **Volume changed to {volume}%!**').replace('{volume}', newVolume));
    }
}


async function toggleLoop(player, channel, t = {}) {
    const currentMode = player.loop || "none";
    const nextMode = currentMode === "none"
        ? "track"
        : currentMode === "track"
            ? "queue"
            : "none";

    await Promise.resolve(player.setLoop(nextMode));

    if (nextMode === "track") {
        await sendEmbed(channel, t.controls?.trackLoopActivated || "🔁 **Track loop is activated!**");
    } else if (nextMode === "queue") {
        await sendEmbed(channel, t.controls?.queueLoopActivated || "🔁 **Queue loop is activated!**");
    } else {
        await sendEmbed(channel, t.controls?.loopDisabled || "❌ **Loop is disabled!**");
    }
}

async function disableLoop(player, channel, t = {}) {
    await Promise.resolve(player.setLoop("none"));
    await sendEmbed(channel, t.controls?.loopDisabled || "❌ **Loop is disabled!**");
}



async function getLyrics(trackName, artistName, duration) {
    try {
        trackName = trackName
            .replace(/\b(Official|Audio|Video|Lyrics|Theme|Soundtrack|Music|Full Version|HD|4K|Visualizer|Radio Edit|Live|Remix|Mix|Extended|Cover|Parody|Performance|Version|Unplugged|Reupload)\b/gi, "") 
            .replace(/\s*[-_/|]\s*/g, " ") 
            .replace(/\s+/g, " ") 
            .trim();

        artistName = artistName
            .replace(/\b(Topic|VEVO|Records|Label|Productions|Entertainment|Ltd|Inc|Band|DJ|Composer|Performer)\b/gi, "")
            .replace(/ x /gi, " & ") 
            .replace(/\s+/g, " ") 
            .trim();

        if (!trackName || !artistName) {
            return null;
        }

        let response = await axios.get(`https://lrclib.net/api/get`, {
            params: { track_name: trackName, artist_name: artistName, duration },
            timeout: 5000
        });

        if (response.data && (response.data.syncedLyrics || response.data.plainLyrics)) {
            return response.data.syncedLyrics || response.data.plainLyrics;
        }

        response = await axios.get(`https://lrclib.net/api/get`, {
            params: { track_name: trackName, artist_name: artistName },
            timeout: 5000
        });

        if (response.data && (response.data.syncedLyrics || response.data.plainLyrics)) {
            return response.data.syncedLyrics || response.data.plainLyrics;
        }

        return null;
    } catch (error) {
        console.error("Lyrics fetch error:", error.response?.data?.message || error.message);
        return null;
    }
}



async function showLyrics(client, channel, player) {
            const lang = await getLang(player.guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};
    
    if (!player || !player.current || !player.current.info) {
        await sendEmbed(channel, t.lyrics?.noSongPlaying || "🚫 **No song is currently playing.**");
        return;
    }

    const track = player.current.info;
    const lyrics = await getLyrics(track.title, track.author, Math.floor(track.length / 1000));

    if (!lyrics) {
        await sendEmbed(channel, t.lyrics?.notFound || "❌ **Lyrics not found!**");
        return;
    }

    
    const lines = lyrics.split('\n').map(line => line.trim()).filter(Boolean);
    const songDuration = Math.floor(track.length / 1000); 

    const components = [];

    const lyricsContainer = new ContainerBuilder()
        .addTextDisplayComponents(
            (textDisplay) => textDisplay.setContent(
                `${(t.lyrics?.liveTitle || '## 🎵 Live Lyrics: {title}').replace('{title}', track.title)}\n\n` +
                `${t.lyrics?.syncing || '🔄 Syncing lyrics...'}`
            )
        );
    components.push(lyricsContainer);

    const stopButton = new ButtonBuilder()
        .setCustomId("stopLyrics")
        .setLabel(t.lyrics?.stopButton || "Stop Lyrics")
        .setStyle(ButtonStyle.Danger);

    const fullButton = new ButtonBuilder()
        .setCustomId("fullLyrics")
        .setLabel(t.lyrics?.fullButton || "Full Lyrics")
        .setStyle(ButtonStyle.Primary);

    const row = new ActionRowBuilder().addComponents(fullButton, stopButton);
    
    const message = await channel.send({ 
        components: [...components, row],
        flags: MessageFlags.IsComponentsV2
    });

    const guildId = player.guildId;
    if (!guildTrackMessages.has(guildId)) {
        guildTrackMessages.set(guildId, []);
    }
    guildTrackMessages.get(guildId).push({
        messageId: message.id,
        channelId: channel.id,
        type: 'lyrics'
    });

        let interval;
        const updateLyrics = async () => {
        // Stop updating this panel once its player or track is no longer active.
        const activePlayer = getActiveRiffy(client)?.players?.get(guildId);
        if (!activePlayer || activePlayer !== player || player.destroyed ||
            player.current?.info?.uri !== track.uri) {
            if (interval) clearInterval(interval);
            return;
        }

        const totalLines = lines.length;
        if (!totalLines) return;

        const currentPosition = Number(player.position);
        const safePosition = Number.isFinite(currentPosition) ? Math.max(0, currentPosition) : 0;
        const safeDuration = Number.isFinite(songDuration) && songDuration > 0 ? songDuration : 0;
        const currentLineIndex = safeDuration > 0
            ? Math.min(totalLines - 1, Math.floor((safePosition / 1000) * (totalLines / safeDuration)))
            : 0;

        const start = Math.max(0, currentLineIndex - 3);
        const end = Math.min(totalLines, currentLineIndex + 3);
        const visibleLines = lines.slice(start, end).join('\n');

        const lang = await getLang(player.guildId).catch(() => ({ console: { player: {} } }));
        const t = lang.console?.player || {};
        const updatedContainer = new ContainerBuilder()
            .addTextDisplayComponents(
                (textDisplay) => textDisplay.setContent(
                    `${(t.lyrics?.liveTitle || '## 🎵 Live Lyrics: {title}').replace('{title}', track.title)}\n\n` +
                    visibleLines
                )
            );
        await message.edit({
            components: [updatedContainer, row],
            flags: MessageFlags.IsComponentsV2
        }).catch(error => {
            console.warn(`[ LYRICS ] Live update failed; guild=${guildId}; error=${error?.message || error}`);
        });
    };

    interval = setInterval(() => {
        updateLyrics().catch(error => {
            console.warn(`[ LYRICS ] Update cycle failed; guild=${guildId}; error=${error?.message || error}`);
        });
    }, 3000);
    updateLyrics().catch(error => {
        console.warn(`[ LYRICS ] Initial update failed; guild=${guildId}; error=${error?.message || error}`);
    });

    const collector = message.createMessageComponentCollector({ time: 300000 });

    collector.on('collect', async i => {
        try {
        const deferred = await safeDeferUpdate(i);
        if (!deferred && !i.deferred && !i.replied) return;
    
        if (i.customId === "stopLyrics") {
            clearInterval(interval);
            await message.delete();
        } else if (i.customId === "fullLyrics") {
            clearInterval(interval);
            const lang = await getLang(player.guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};
            const fullLyricsContainer = new ContainerBuilder()
                .addTextDisplayComponents(
                    (textDisplay) => textDisplay.setContent(
                        `${(t.lyrics?.fullTitle || '## 🎵 Full Lyrics: {title}').replace('{title}', track.title)}\n\n` +
                        lines.join('\n')
                    )
                );
    
            const deleteButton = new ButtonBuilder()
                .setCustomId("deleteLyrics")
                .setLabel(t.lyrics?.deleteButton || "Delete")
                .setStyle(ButtonStyle.Danger);
    
            const deleteRow = new ActionRowBuilder().addComponents(deleteButton);
    
            await message.edit({ 
                components: [fullLyricsContainer, deleteRow],
                flags: MessageFlags.IsComponentsV2
            });
        } else if (i.customId === "deleteLyrics") {
            await message.delete();
        }
        } catch (handlerError) {
            console.error(`[ LYRICS ] Collector handler failed; guild=${player?.guildId || 'unknown'}; error=${handlerError?.stack || handlerError}`);
            if (i.deferred || i.replied) {
                await i.followUp({ content: '⚠️ The lyrics control could not be completed. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
            } else {
                await i.reply({ content: '⚠️ The lyrics control could not be completed. Please try again.', flags: MessageFlags.Ephemeral }).catch(() => {});
            }
        }
    });

    collector.on('end', () => {
        clearInterval(interval);
        message.delete().catch(() => {});
    });
}



function createPlaybackActionRow(disabled, paused = false, loopMode = 'none') {
    const playEmoji = getButtonEmoji('play') || '▶️';
    const pauseEmoji = getButtonEmoji('pause') || '⏸️';
    const skipEmoji = getButtonEmoji('next') || '⏭️';
    const volumeEmoji = getButtonEmoji('volume') || '🔊';
    const loopEmoji = getButtonEmoji('settings') || '🔁';
    const stopEmoji = getButtonEmoji('stop') || '⏹️';
    const loopEnabled = loopMode !== 'none';
    const playbackEmoji = paused ? playEmoji : pauseEmoji;
    const playbackLabel = paused ? 'Play' : 'Pause';
    const playbackStyle = paused ? ButtonStyle.Success : ButtonStyle.Secondary;

    return new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setCustomId("togglePlayback").setEmoji(playbackEmoji).setLabel(playbackLabel).setStyle(playbackStyle).setDisabled(disabled),
            new ButtonBuilder().setCustomId("skipTrack").setEmoji(skipEmoji).setLabel("Skip").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId('player_volume').setEmoji(volumeEmoji).setLabel('Volume').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("loopToggle").setEmoji(loopEmoji).setLabel("Loop").setStyle(loopEnabled ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("stopTrack").setEmoji(stopEmoji).setLabel("Stop").setStyle(ButtonStyle.Danger).setDisabled(disabled)
        );
}

function createManageSongActionRow(disabled) {
    const favoriteEmoji = getButtonEmoji('welcome') || '⭐';
    const addEmoji = getButtonEmoji('play') || '➕';
    const queueEmoji = getButtonEmoji('queue') || '📄';
    const saveEmoji = getButtonEmoji('folder') || '💾';
    const shuffleEmoji = getButtonEmoji('servers') || '🌐';

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('player_favorite').setEmoji(favoriteEmoji).setLabel('Favorite').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('player_add_song').setEmoji(addEmoji).setLabel('Add').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('player_queue').setEmoji(queueEmoji).setLabel('Queue').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('player_save_song').setEmoji(saveEmoji).setLabel('Save').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
        new ButtonBuilder().setCustomId('player_shuffle').setEmoji(shuffleEmoji).setLabel('Shuffle').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
    );
}

function createFilterRow(disabled, activeFilter = null) {
    const select = new StringSelectMenuBuilder()
        .setCustomId('player_filter_select')
        .setPlaceholder(activeFilter ? `Filter: ${activeFilter}` : 'Select audio filter')
        .setDisabled(disabled)
        .addOptions(
            [
                { label: 'Clear Filters', value: '__clear__' },
                ...PLAYER_FILTER_OPTIONS
            ].map((item) => ({
                label: item.label,
                value: item.value,
                default: item.value === activeFilter
            }))
        );

    return new ActionRowBuilder().addComponents(select);
}

function buildPlayerActionRows(paused, loopMode, activeFilter) {
    return {
        playbackRow: createPlaybackActionRow(false, paused, loopMode),
        manageRow: createManageSongActionRow(false),
        filterRow: createFilterRow(false, activeFilter)
    };
}

async function applyFilterByKey(player, selectedFilter) {
    switch (selectedFilter) {
        case 'karaoke':
            player.filters.setKaraoke(true);
            break;
        case 'timescale':
            player.filters.setTimescale(true, { speed: 1.2, pitch: 1.2 });
            break;
        case 'tremolo':
            player.filters.setTremolo(true, { frequency: 4, depth: 0.75 });
            break;
        case 'vibrato':
            player.filters.setVibrato(true, { frequency: 4, depth: 0.75 });
            break;
        case 'rotation':
            player.filters.setRotation(true, { rotationHz: 0.2 });
            break;
        case 'distortion':
            player.filters.setDistortion(true, { sinScale: 1, cosScale: 1 });
            break;
        case 'channelmix':
            player.filters.setChannelMix(true, { leftToLeft: 0.5, leftToRight: 0.5, rightToLeft: 0.5, rightToRight: 0.5 });
            break;
        case 'lowpass':
            player.filters.setLowPass(true, { smoothing: 0.5 });
            break;
        case 'bassboost':
            player.filters.setBassboost(true, { value: 3 });
            break;
        case 'nightcore':
            player.filters.setTimescale(true, { speed: 1.25, pitch: 1.25, rate: 1.0 });
            break;
        case 'daycore':
            player.filters.setTimescale(true, { speed: 1.0, pitch: 0.8, rate: 1.0 });
            break;
        default:
            return false;
    }
    return true;
}

function createProgressBar(current, total, length = 20) {
    const safeLength = Number.isFinite(length) ? Math.max(1, Math.floor(length)) : 20;
    const safeCurrent = Number.isFinite(Number(current)) ? Math.max(0, Number(current)) : 0;
    const safeTotal = Number.isFinite(Number(total)) ? Math.max(0, Number(total)) : 0;
    // Streams and resolver results may report unknown duration. Clamp progress
    // so NaN, Infinity or a position overrun cannot break String.repeat().
    const ratio = safeTotal > 0 ? safeCurrent / safeTotal : 0;
    const progress = Math.min(safeLength, Math.max(0, Math.round(ratio * safeLength)));
    const emptyProgress = safeLength - progress;
    const progressText = '▓'.repeat(progress);
    const emptyProgressText = '░'.repeat(emptyProgress);
    const currentTime = formatDuration(safeCurrent);
    const totalTime = formatDuration(safeTotal);
    return `\`${currentTime}\` ${progressText}${emptyProgressText} \`${totalTime}\``;
}

async function startProgressUpdates(client, guildId, message, player, track) {
    if (config.lowMemoryMode === true) {
        // Keep the original now-playing card untouched in low-memory mode.
        return null;
    }

    const boundMessageId = message.id;
    const boundChannelId = message.channelId;
    const boundTrackUri = track.info.uri;
    let updateCount = 0;
    let updateInFlight = false;
    const updateInterval = setInterval(async () => {
        // Prevent overlapping Discord fetch/edit operations when the API is slow.
        if (updateInFlight) return;
        updateInFlight = true;
        try {
            const currentPlayer = getActiveRiffy(client)?.players?.get(guildId);
            if (!currentPlayer || currentPlayer !== player) {
                clearInterval(updateInterval);
                progressUpdateIntervals.delete(guildId);
                return;
            }
            
            const stored = nowPlayingMessages.get(guildId);
            if (!stored || stored.messageId !== boundMessageId || stored.channelId !== boundChannelId) {
                clearInterval(updateInterval);
                progressUpdateIntervals.delete(guildId);
                return;
            }

            if (!player || !player.current || player.current.info.uri !== boundTrackUri) {
                clearInterval(updateInterval);
                progressUpdateIntervals.delete(guildId);
                return;
            }

            const currentPosition = player.position;
            const totalDuration = track.info.length;
            const progress = Number.isFinite(totalDuration) && totalDuration > 0
                ? Math.min(100, Math.max(0, Math.round((currentPosition / totalDuration) * 100)))
                : 0;

            const progressBar = createProgressBar(currentPosition, totalDuration);
            const lang = await getLang(guildId).catch(() => ({ console: { player: {} } }));
            const t = lang.console?.player || {};
            const requester = requesters.get(track.info.uri) || (t.trackInfo?.unknown || 'Unknown');
            const commandMentionMap = await getCommandMentionMap(client);
            const actionRows = buildPlayerActionRows(player.paused, player.loop, guildActiveFilter.get(guildId) || null);

            const channel = client.channels.cache.get(stored.channelId);
            if (channel) {
                const msg = await channel.messages.fetch(stored.messageId).catch(() => null);
                if (msg) {
                    try {
                        const canAttachFiles = channel.permissionsFor(channel.guild.members.me)?.has(PermissionsBitField.Flags.AttachFiles);
                        const cachedMedia = useGeneratedSongCard ? getTrackMediaCache(guildId, track.info.uri) : null;
                        let mediaUrl = null;
                        let mediaAttachment = null;
                        if (useGeneratedSongCard) {
                            if (cachedMedia?.cardBuffer && canAttachFiles) {
                                mediaAttachment = new AttachmentBuilder(cachedMedia.cardBuffer, { name: 'song-banner.png' });
                                mediaUrl = 'attachment://song-banner.png';
                            } else if (cachedMedia?.mediaUrl) {
                                mediaUrl = cachedMedia.mediaUrl;
                            }
                            if (!mediaUrl) {
                                mediaUrl = msg.attachments?.first()?.url || null;
                                if (mediaUrl) {
                                    setTrackMediaCache(guildId, track.info.uri, mediaUrl, cachedMedia?.cardBuffer || null);
                                }
                            }
                        }

                        const nowPlayingContainer = buildNowPlayingContainer(
                            track,
                            requester,
                            t,
                            config.showProgressBar !== false ? progressBar : null,
                            progress,
                            mediaUrl,
                            actionRows,
                            { paused: player.paused, loop: player.loop, currentPosition, queueLength: player.queue.length, commandMentionMap }
                        );
                        const editPayload = {
                            components: [nowPlayingContainer],
                            flags: MessageFlags.IsComponentsV2
                        };
                        if (mediaAttachment) {
                            editPayload.files = [mediaAttachment];
                        }
                        await msg.edit(editPayload);
                        updateCount++;
                    } catch (cardError) {
                        try {
                            let fallbackMediaUrl = null;
                            if (useGeneratedSongCard) {
                                const fallbackCached = getTrackMediaCache(guildId, track.info.uri);
                                fallbackMediaUrl = fallbackCached?.mediaUrl || msg.attachments?.first()?.url || null;
                            }
                            const fallbackContainer = buildNowPlayingContainer(
                                track,
                                requester,
                                t,
                                config.showProgressBar !== false ? progressBar : null,
                                progress,
                                fallbackMediaUrl,
                                actionRows,
                                { paused: player.paused, loop: player.loop, currentPosition, queueLength: player.queue.length, commandMentionMap }
                            );
                            await msg.edit({
                                components: [fallbackContainer],
                                flags: MessageFlags.IsComponentsV2
                            });
                        } catch (_) {
                            // Final fallback: keep message alive with base components only.
                            const bareContainer = buildNowPlayingContainer(
                                track,
                                requester,
                                t,
                                config.showProgressBar !== false ? progressBar : null,
                                progress,
                                null,
                                actionRows,
                                { paused: player.paused, loop: player.loop, currentPosition, queueLength: player.queue.length, commandMentionMap }
                            );
                            await msg.edit({
                                components: [bareContainer],
                                flags: MessageFlags.IsComponentsV2
                            }).catch(() => {});
                        }
                    }
                }
            }
        } catch (error) {
            console.warn('[ PLAYER ][PROGRESS ] Stopping progress updates for guild ' + guildId + ', message ' + boundMessageId + ': ' + (error?.message || error));
            clearInterval(updateInterval);
            if (progressUpdateIntervals.get(guildId) === updateInterval) {
                progressUpdateIntervals.delete(guildId);
            }
        } finally {
            updateInFlight = false;
        }
    }, 15000); // 5000ms to 15000ms (15 seconds) to reduce CPU/memory usage
    
    return updateInterval;
}

module.exports = { initializePlayer, cleanupTrackMessages };
