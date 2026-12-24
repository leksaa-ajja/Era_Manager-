const { SlashCommandBuilder, MessageFlags, EmbedBuilder } = require('discord.js');
const config = require('../../config.js');
const SpotifyWebApi = require('spotify-web-api-node');
const { getData } = require('spotify-url-info')(require('node-fetch'));
const { sendErrorResponse, handleCommandError, safeDeferReply, buildPaleCard, sanitizeTitle, stripLeadingIcons } = require('../../utils/responseHandler.js');
const { checkVoiceChannel: checkVC } = require('../../utils/voiceChannelCheck.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji } = require('../../UI/emojis/emoji');
const { getAutoplaySettings } = require('../../sqlite');
const requesters = new Map();

const data = new SlashCommandBuilder()
  .setName("play")
  .setDescription("Play a song from a name or link")
  .addStringOption(option =>
    option.setName("name")
      .setDescription("Enter song name / link or playlist")
      .setRequired(true)
  );

const spotifyApi = new SpotifyWebApi({
    clientId: config.spotifyClientId, 
    clientSecret: config.spotifyClientSecret,
});

async function waitForPlayerConnection(player, timeoutMs = 7000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (player?.connected) {
            return true;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
}

async function getSpotifyPlaylistTracks(playlistId) {
    try {
        const data = await spotifyApi.clientCredentialsGrant();
        spotifyApi.setAccessToken(data.body.access_token);

        let tracks = [];
        let offset = 0;
        let limit = 100;
        let total = 0;

        do {
            const response = await spotifyApi.getPlaylistTracks(playlistId, { limit, offset });
            total = response.body.total;
            offset += limit;

            for (const item of response.body.items) {
                if (item.track && item.track.name && item.track.artists) {
                    const trackName = `${item.track.name} - ${item.track.artists.map(a => a.name).join(', ')}`;
                    tracks.push(trackName);
                }
            }
        } while (tracks.length < total);

        return tracks;
    } catch (error) {
        console.error("Error fetching Spotify playlist tracks:", error);
        return [];
    }
}

module.exports = {
    data: data,
    run: async (client, interaction) => {
        let player = null;
        let createdPlayer = false;
        const cleanupUnstartedPlayer = async () => {
            if (!createdPlayer || !player || player.destroyed || player.playing) return;
            try {
                player.queue?.clear?.();
                player.destroy();
            } catch (cleanupError) {
                console.warn('[ PLAY ] Failed to clean up an unstarted player:', cleanupError?.message || cleanupError);
            }
        };
        try {
            const lang = await getLang(interaction.guildId);
            const t = lang.music.play;

            const query = interaction.options.getString('name')?.trim();

            const deferred = await safeDeferReply(interaction);

            if (!deferred && !interaction.deferred && !interaction.replied) return;

            // Prefix adapters can return null when ?play is used without a query.
            // Reject it before voice/player setup so the command never crashes on query.includes().
            if (!query) {
                return sendErrorResponse(
                    interaction,
                    'Please provide a song name, Spotify link, or playlist link to play.',
                    5000
                );
            }
            const guildSettings = await getAutoplaySettings(interaction.guildId).catch(() => ({}));
            const sourcePrefixes = { youtube: 'ytsearch', youtubemusic: 'ytmsearch', soundcloud: 'scsearch', bandcamp: 'bcsearch', spotify: 'spsearch', applemusic: 'amsearch', deezer: 'dzsearch', tidal: 'tdsearch', qobuz: 'qbsearch', jiosaavn: 'jssearch', gaana: 'gaanasearch', amazonmusic: 'amzsearch', audiomack: 'admsearch', pandora: 'pdsearch' };
            const defaultSource = guildSettings?.defaultSource || 'youtube';
            const defaultPrefix = sourcePrefixes[defaultSource] || 'ytsearch';
            const searchQuery = /^https?:\\/\\//i.test(query) || /^[a-z][a-z0-9_-]*:/i.test(query)
                ? query
                : `${defaultPrefix}:${query}`;
            const searchQueries = !/^https?:\\/\\//i.test(query) && !/^[a-z][a-z0-9_-]*:/i.test(query) && defaultSource === 'all'
                ? Object.values(sourcePrefixes).map(prefix => `${prefix}:${query}`)
                : [searchQuery];

            const existingPlayer = client.riffy.players.get(interaction.guildId);
            const voiceCheck = await checkVC(interaction, existingPlayer);
            if (!voiceCheck.allowed) {
                const reply = await interaction.editReply(voiceCheck.response);
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const nodeManager = getLavalinkManager();
            if (!nodeManager) {
                return sendErrorResponse(
                    interaction,
                    t.lavalinkManagerError.title + '\n\n' +
                    t.lavalinkManagerError.message + '\n' +
                    t.lavalinkManagerError.note,
                    5000
                );
            }
            
            try {
                await nodeManager.ensureNodeAvailable();
            } catch (error) {
                const nodeCount = nodeManager.getNodeCount();
                const totalCount = nodeManager.getTotalNodeCount();
                return sendErrorResponse(
                    interaction,
                    t.noNodes.title + '\n\n' +
                    t.noNodes.message
                        .replace('{connected}', nodeCount)
                        .replace('{total}', totalCount) + '\n' +
                    t.noNodes.note,
                    5000
                );
            }

            const userVoiceChannel = interaction.member.voice.channelId;
            createdPlayer = !existingPlayer || existingPlayer.voiceChannel !== userVoiceChannel;
            
            if (existingPlayer && existingPlayer.voiceChannel !== userVoiceChannel) {
                try {
                    const { cleanupTrackMessages } = require('../../player.js');
                    await cleanupTrackMessages(client, existingPlayer);
                    existingPlayer.queue.clear();
                    existingPlayer.stop();
                    await new Promise(resolve => setTimeout(resolve, 300));
                    existingPlayer.destroy();
                    await new Promise(resolve => setTimeout(resolve, 500));
                } catch (error) {
                    console.error('Error destroying old player:', error);
                    try {
                        if (!existingPlayer.destroyed) {
                            existingPlayer.destroy();
                            await new Promise(resolve => setTimeout(resolve, 500));
                        }
                    } catch (e) {}
                }
            }

            // Restore the pre-regression connection flow: verify/reconnect Lavalink
            // and let Riffy create/resolve the guild player for every play request.
            await nodeManager.checkAllNodesHealth().catch(() => {});
            await nodeManager.forceConnectAllNodes().catch(() => {});
            await new Promise(res => setTimeout(res, 400));
            let attempts = 0;
            const maxAttempts = 3;
            while (attempts < maxAttempts) {
                await nodeManager.ensureNodeAvailable();
                try {
                    player = client.riffy.createConnection({
                        guildId: interaction.guildId,
                        voiceChannel: userVoiceChannel,
                        textChannel: interaction.channelId,
                        deaf: true
                    });
                    break;
                } catch (err) {
                    attempts++;
                    const msg = err?.message || '';
                    if (attempts < maxAttempts && (msg.includes('No nodes are available') || msg.includes('fetch failed'))) {
                        await nodeManager.reconnectNodesNow?.(5000).catch(() => {});
                        await nodeManager.ensureNodeAvailable();
                        await new Promise(res => setTimeout(res, 700));
                        continue;
                    }
                    if (attempts >= maxAttempts) {
                        await nodeManager.refreshRiffy?.();
                        await nodeManager.ensureNodeAvailable();
                        player = client.riffy.createConnection({
                            guildId: interaction.guildId,
                            voiceChannel: userVoiceChannel,
                            textChannel: interaction.channelId,
                            deaf: true
                        });
                        break;
                    }
                    throw err;
                }
            }

            let tracksToQueue = [];
            let isPlaylist = false;

            if (query.includes('spotify.com')) {
                try {
                    const spotifyData = await getData(query);

                    if (spotifyData.type === 'track') {
                        const trackName = `${spotifyData.name} - ${spotifyData.artists.map(a => a.name).join(', ')}`;
                        tracksToQueue.push(trackName);
                    } else if (spotifyData.type === 'playlist') {
                        isPlaylist = true;
                        const playlistId = query.split('/playlist/')[1].split('?')[0]; 
                        tracksToQueue = await getSpotifyPlaylistTracks(playlistId);
                    }
                } catch (err) {
                    console.error('Error fetching Spotify data:', err);
                    await cleanupUnstartedPlayer();
                    return sendErrorResponse(
                        interaction,
                        t.spotifyError.title + '\n\n' +
                        t.spotifyError.message + '\n' +
                        t.spotifyError.note,
                        5000
                    );
                }
            } else {
                let resolve = null;
                let lastResolveError = null;
                const allSourceSearch = defaultSource === 'all' && searchQueries.length > 1;
                const combinedTracks = [];
                const seenTrackIds = new Set();
                for (const candidateQuery of searchQueries) {
                    try {
                        const candidate = await client.riffy.resolve({
                            query: candidateQuery,
                            requester: interaction.user.username
                        });
                        if (candidate && Array.isArray(candidate.tracks) && candidate.tracks.length > 0) {
                            if (!allSourceSearch) {
                                resolve = candidate;
                                break;
                            }
                            for (const track of candidate.tracks) {
                                const trackId = track?.info?.uri || track?.info?.identifier || track?.info?.title;
                                if (!trackId || seenTrackIds.has(trackId)) continue;
                                seenTrackIds.add(trackId);
                                combinedTracks.push(track);
                            }
                        }
                    } catch (err) {
                        lastResolveError = err;
                        const msg = err?.message || '';
                        if (msg.includes('fetch failed') || msg.includes('No nodes are available') || (err.cause && err.cause.code === 'ECONNREFUSED')) {
                            await nodeManager.reconnectNodesNow?.(5000).catch(() => {});
                            await nodeManager.ensureNodeAvailable().catch(() => {});
                        }
                        // A missing/disabled source should not prevent trying the next source.
                    }
                }
                if (allSourceSearch && combinedTracks.length) {
                    resolve = { loadType: 'search', tracks: combinedTracks };
                }
                if (!resolve && lastResolveError && searchQueries.length === 1) throw lastResolveError;

                if (!resolve || typeof resolve !== 'object' || !Array.isArray(resolve.tracks)) {
                    await cleanupUnstartedPlayer();
                    return sendErrorResponse(
                        interaction,
                        t.invalidResponse.title + '\n\n' +
                        t.invalidResponse.message + '\n' +
                        t.invalidResponse.note,
                        5000
                    );
                }

                if (resolve.loadType === 'playlist') {
                    isPlaylist = true;
                    for (const track of resolve.tracks) {
                        track.info.requester = interaction.user.username;
                        player.queue.add(track);
                        requesters.set(track.info.uri, interaction.user.username);
                    }
                } else if (resolve.loadType === 'search' || resolve.loadType === 'track') {
                    const track = resolve.tracks.shift();
                    track.info.requester = interaction.user.username;
                    player.queue.add(track);
                    requesters.set(track.info.uri, interaction.user.username);
                } else {
                    await cleanupUnstartedPlayer();
                    return sendErrorResponse(
                        interaction,
                        t.noResults.title + '\n\n' +
                        t.noResults.message + '\n' +
                        t.noResults.note,
                        5000
                    );
                }
            }

            let queuedTracks = 0;

            const maxTracks = 200;
            for (let i = 0; i < Math.min(tracksToQueue.length, maxTracks); i++) {
                const trackQuery = tracksToQueue[i];
                try {
                    const resolve = await client.riffy.resolve({ query: trackQuery, requester: interaction.user.username });
                    if (resolve && resolve.tracks && resolve.tracks.length > 0) {
                        const trackInfo = resolve.tracks[0];
                        player.queue.add(trackInfo);
                        requesters.set(trackInfo.info.uri, interaction.user.username);
                        queuedTracks++;
                    }
                } catch (error) {
                    console.error(`Error resolving track ${trackQuery}:`, error);
                }
            }
            
            if (tracksToQueue.length > maxTracks) {
                console.warn(`Playlist truncated: ${tracksToQueue.length} tracks requested, only ${maxTracks} queued`);
            }

            const connected = await waitForPlayerConnection(player);
            if (!connected) {
                await cleanupUnstartedPlayer();
                throw new Error('Voice connection was not established. The bot did not join the voice channel.');
            }

            if (!player.playing && !player.paused && player.queue.length > 0) {
                console.log(`[ PLAY DEBUG ] Starting playback for guild ${interaction.guildId}; queued=${player.queue.length}; connected=${Boolean(player.connected)}`);
                const playResult = player.play();
                if (playResult && typeof playResult.then === 'function') {
                    await playResult;
                }
                console.log(`[ PLAY DEBUG ] Playback request dispatched for guild ${interaction.guildId}; playing=${Boolean(player.playing)}; paused=${Boolean(player.paused)}`);
            } else if (player.queue.length === 0) {
                await cleanupUnstartedPlayer();
                return sendErrorResponse(
                    interaction,
                    t.noResults.title + '\n\n' +
                    t.noResults.message + '\n' +
                    t.noResults.note,
                    5000
                );
            }

            const addedTrack = player.queue?.length ? player.queue[player.queue.length - 1] : (player.current || null);
            const trackInfo = addedTrack?.info || {};
            const durationMs = Number(trackInfo.length || 0);
            const totalSeconds = Math.floor(durationMs / 1000);
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            const duration = trackInfo.isStream
                ? 'LIVE'
                : (durationMs
                    ? (hours > 0
                        ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0')
                        : minutes + ':' + String(seconds).padStart(2, '0'))
                    : 'Unknown');
            // Count the currently playing track as position #1.
            const currentOffset = player.current || player.playing ? 1 : 0;
            const position = Math.max(1, currentOffset + player.queue.length);
            const title = String(trackInfo.title || query).slice(0, 180).replace(/\[/g, '(').replace(/\]/g, ')');
            const trackUrl = trackInfo.uri;
            const author = String(trackInfo.author || 'Unknown Artist').slice(0, 180);
            const thumbnail = /^https?:\/\//i.test(trackInfo.thumbnail || '')
                ? trackInfo.thumbnail
                : (trackInfo.identifier ? `https://img.youtube.com/vi/${trackInfo.identifier}/hqdefault.jpg` : null);
            const container = new (require('discord.js').ContainerBuilder)();
            if (isPlaylist) {
                const addedCount = queuedTracks || (tracksToQueue.length ? Math.min(tracksToQueue.length, maxTracks) : 0);
                const firstPosition = Math.max(1, currentOffset + player.queue.length - addedCount + 1);
                const playlistName = String(trackInfo.playlistName || 'Playlist').slice(0, 100);
                const playlistUrl = /^https?:\/\//i.test(query) ? query : null;
                const playlistLabel = playlistUrl ? `[${playlistName}](${playlistUrl})` : playlistName;
                container.addTextDisplayComponents((textDisplay) => textDisplay.setContent(
                    `### Playlist Enqueued\nAdded playlist **${playlistLabel}** with **${addedCount}** tracks to the queue.\n\n• Requested by <@${interaction.user.id}>\n• Position \`#${firstPosition} - #${currentOffset + player.queue.length}\``
                ));
            } else {
                const linkedTitle = trackUrl && /^https?:\/\//i.test(trackUrl) ? `[${title}](${trackUrl})` : title;
                const section = new (require('discord.js').SectionBuilder)()
                    .addTextDisplayComponents((textDisplay) => textDisplay.setContent(
                        `### Track Enqueued\nAdded **${linkedTitle}** by **${author}** to the queue.\n\n• Requested by <@${interaction.user.id}>\n• Duration \`${duration}\`\n• Position \`#${position}\``
                    ));
                if (thumbnail) {
                    section.setThumbnailAccessory(new (require('discord.js').ThumbnailBuilder)().setURL(thumbnail));
                }
                container.addSectionComponents(section);
            }

            const message = await interaction.editReply({
                components: [container],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true
            });
            // Keep Track Enqueued / Playlist Enqueued confirmations in the channel.

        } catch (error) {
            if (typeof cleanupUnstartedPlayer === 'function') {
                await cleanupUnstartedPlayer();
            }
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { play: { errors: {} } } }));
            const t = lang.music?.play?.errors || {};
            
            return handleCommandError(
                interaction,
                error,
                'play',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while processing the request.\nPlease try again later.')
            );
        }
    },
    requesters: requesters,
};
