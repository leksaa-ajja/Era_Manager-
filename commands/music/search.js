const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { requesters } = require('./play');
const { sendErrorResponse, handleCommandError, safeDeferReply, safeDeferUpdate, buildPaleCard, sanitizeTitle, stripLeadingIcons } = require('../../utils/responseHandler.js');
const { checkVoiceChannel: checkVC } = require('../../utils/voiceChannelCheck.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');

const data = new SlashCommandBuilder()
  .setName("search")
  .setDescription("Search for a song and select from results")
  .addStringOption(option =>
    option.setName("query")
      .setDescription("Search query for the song")
      .setRequired(true)
  );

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

module.exports = {
    data: data,
    run: async (client, interaction) => {
        let player = null;
        let createdPlayer = false;
        const cleanupUnusedPlayer = async () => {
            if (!createdPlayer || !player || player.destroyed || player.current ||
                player.playing || player.queue?.length > 0) return;
            try {
                await Promise.resolve(player.destroy());
            } catch (cleanupError) {
                console.warn('[ SEARCH ] Failed to clean up unused player:', cleanupError?.message || cleanupError);
            }
        };
        try {
            const lang = await getLang(interaction.guildId);
            const t = lang.music.search;

            const query = interaction.options.getString('query');

            const deferred = await safeDeferReply(interaction);

            if (!deferred && !interaction.deferred && !interaction.replied) return;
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

            const existingPlayer = getActiveRiffy(client)?.players?.get(interaction.guildId);
            const voiceCheck = await checkVC(interaction, existingPlayer);
            if (!voiceCheck.allowed) {
                const reply = await interaction.editReply(voiceCheck.response);
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const userVoiceChannel = interaction.member.voice.channelId;
            createdPlayer = !existingPlayer || existingPlayer.destroyed || existingPlayer.voiceChannel !== userVoiceChannel;

            if (existingPlayer && existingPlayer.voiceChannel !== userVoiceChannel) {
                try {
                    const { cleanupTrackMessages } = require('../../player.js');
                    await cleanupTrackMessages(client, existingPlayer);
                    existingPlayer.queue.clear();
                    await existingPlayer.stop();
                    await new Promise(resolve => setTimeout(resolve, 300));
                    await existingPlayer.destroy();
                    await new Promise(resolve => setTimeout(resolve, 500));
                } catch (error) {
                    console.error('Error destroying old player:', error);
                    try {
                        if (!existingPlayer.destroyed) {
                            await existingPlayer.destroy();
                            await new Promise(resolve => setTimeout(resolve, 500));
                        }
                    } catch (e) {}
                }
            }

            await nodeManager.checkAllNodesHealth().catch(() => {});
            await nodeManager.forceConnectAllNodes().catch(() => {});
            await new Promise(res => setTimeout(res, 400));
            let attempts = 0;
            const maxAttempts = 3;
            while (attempts < maxAttempts) {
                await nodeManager.ensureNodeAvailable();
                try {
                    player = getActiveRiffy(client).createConnection({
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
                        player = getActiveRiffy(client).createConnection({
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

            let resolve;
            try {
                resolve = await getActiveRiffy(client).resolve({ query, requester: interaction.user.username });
            } catch (err) {
                const msg = err?.message || '';
                if (msg.includes('fetch failed') || msg.includes('No nodes are available') || (err.cause && err.cause.code === 'ECONNREFUSED')) {
                    await nodeManager.reconnectNodesNow?.(5000).catch(() => {});
                    await nodeManager.ensureNodeAvailable();
                    resolve = await getActiveRiffy(client).resolve({ query, requester: interaction.user.username });
                } else {
                    throw err;
                }
            }

            if (!resolve || typeof resolve !== 'object' || !Array.isArray(resolve.tracks)) {
                await cleanupUnusedPlayer();
                return sendErrorResponse(
                    interaction,
                    t.noResults.title + '\n\n' +
                    t.noResults.message + '\n' +
                    t.noResults.note,
                    5000
                );
            }

            if (resolve.loadType === 'playlist') {
                await cleanupUnusedPlayer();
                return sendErrorResponse(
                    interaction,
                    t.playlistNotSupported.title + '\n\n' +
                    t.playlistNotSupported.message + '\n' +
                    t.playlistNotSupported.note,
                    5000
                );
            }

            const tracks = resolve.tracks.slice(0, 5);
            
            if (tracks.length === 0) {
                await cleanupUnusedPlayer();
                return sendErrorResponse(
                    interaction,
                    t.noResults.title + '\n\n' +
                    t.noResults.message + '\n' +
                    t.noResults.note,
                    5000
                );
            }

            const searchResults = tracks.map((track, index) => {
                return t.results.track
                    .replace('{number}', index + 1)
                    .replace('{title}', track.info.title)
                    .replace('{uri}', track.info.uri)
                    .replace('{author}', track.info.author || 'Unknown')
                    .replace('{duration}', formatDuration(track.info.length));
            }).join('\n\n');

            const resultsContainer = buildPaleCard(
                `${getEmoji('search')} ${sanitizeTitle(t.results.title, 'Search Results')}`,
                [
                    `### ${getEmoji('search')} Query\n` + t.results.query.replace('{query}', query),
                    `### ${getEmoji('music')} Results\n` + searchResults
                ]
            );

            const buttons = [];
            for (let i = 0; i < tracks.length; i++) {
                buttons.push(
                    new ButtonBuilder()
                        .setCustomId(`search_select_${i}_${interaction.id}`)
                        .setLabel(`${i + 1}`)
                        .setStyle(ButtonStyle.Primary)
                        .setEmoji(getButtonEmoji('music') || undefined)
                );
            }

            const cancelButton = new ButtonBuilder()
                .setCustomId(`search_cancel_${interaction.id}`)
                .setLabel(stripLeadingIcons(t.buttons.cancel))
                .setStyle(ButtonStyle.Danger);
            const cancelEmoji = getButtonEmoji('stop');
            if (cancelEmoji) cancelButton.setEmoji(cancelEmoji);

            buttons.push(cancelButton);

            const rows = [];
            for (let i = 0; i < buttons.length; i += 5) {
                rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
            }

            const message = await interaction.editReply({ 
                components: [resultsContainer, ...rows], 
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true 
            });

            const collector = message.createMessageComponentCollector({
                filter: (i) => i.user.id === interaction.user.id && (i.customId.startsWith('search_select_') || i.customId.startsWith('search_cancel_')) && i.customId.endsWith(`_${interaction.id}`),
                time: 15000
            });

            let selectionHandled = false;

            collector.on('collect', async (i) => {
                try {
                // Lock synchronously, before acknowledging the interaction.
                // safeDeferUpdate() is async, so placing the lock after it still
                // allows two rapid component clicks to pass the guard.
                if (selectionHandled) {
                    await safeDeferUpdate(i);
                    return;
                }

                const isCancel = i.customId.startsWith('search_cancel_');
                const trackIndex = isCancel ? -1 : parseInt(i.customId.split('_')[2]);
                if (!isCancel && (isNaN(trackIndex) || trackIndex < 0 || trackIndex >= tracks.length)) {
                    await safeDeferUpdate(i);
                    return;
                }

                selectionHandled = true;
                const deferredUpdate = await safeDeferUpdate(i);
                if (!deferredUpdate && !i.deferred && !i.replied) {
                    selectionHandled = false;
                    return;
                }

                if (isCancel) {
                    collector.stop('cancelled');
                    setTimeout(() => {
                        message.delete().catch(() => {});
                    }, 1000);
                    return;
                }

                const selectedTrack = tracks[trackIndex];
                selectedTrack.info.requester = interaction.user.username;
                player.queue.add(selectedTrack);
                requesters.set(selectedTrack.info.uri, interaction.user.username);

                let connectionAttempts = 0;
                while ((!player.connected || player.connection?.isReady === false) && connectionAttempts < 100 && !player.destroyed) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    connectionAttempts++;
                }

                if (!player.connected || player.connection?.isReady === false || player.destroyed) {
                    // Other play commands can enqueue while this collector waits.
                    // Remove this exact object, never blindly remove the queue tail.
                    const queue = player?.queue;
                    const selectedQueueIndex = typeof queue?.indexOf === 'function'
                        ? queue.indexOf(selectedTrack)
                        : -1;
                    if (selectedQueueIndex !== -1) {
                        queue.remove(selectedQueueIndex);
                    }
                    const sameUriStillQueued = Array.isArray(queue) &&
                        queue.some(track => track?.info?.uri === selectedTrack.info.uri);
                    const sameUriIsCurrent = player?.current?.info?.uri === selectedTrack.info.uri;
                    if (!sameUriStillQueued && !sameUriIsCurrent) {
                        requesters.delete(selectedTrack.info.uri);
                    }
                    selectionHandled = false;
                    await interaction.editReply({
                        components: [buildPaleCard(
                            '⚠️ Voice Connection Failed',
                            ['The bot could not establish a Discord voice connection. Please try again.']
                        )],
                        flags: MessageFlags.IsComponentsV2
                    }).catch(() => {});
                    collector.stop('voice_connection_failed');
                    return;
                }

                if (!player.playing && !player.paused && player.queue.length > 0) {
                    try {
                        await Promise.resolve(player.play());
                    } catch (playError) {
                        // Keep the selected track queued: Riffy may have already
                        // promoted it to current before rejecting the play call.
                        // Removing the tail here could delete a different request.
                        console.error('[ SEARCH ] Failed to start selected track:', {
                            guildId: interaction.guildId,
                            track: selectedTrack.info?.title || selectedTrack.info?.uri || 'unknown',
                            error: playError?.message || playError
                        });
                        await interaction.editReply({
                            components: [buildPaleCard(
                                '⚠️ Playback Could Not Start',
                                ['The track was added, but playback could not be started. Please use play or forcefix to retry.']
                            )],
                            flags: MessageFlags.IsComponentsV2
                        }).catch(() => {});
                        collector.stop('play_failed');
                        return;
                    }
                }

                collector.stop('selected');
                setTimeout(() => {
                    message.delete().catch(() => {});
                }, 500);

                } catch (handlerError) {
                    console.error('[ SEARCH ] Selection collector handler failed:', handlerError);
                    selectionHandled = false;
                    collector.stop('handler_error');
                }
            });

            collector.on('end', async () => {
                if (!selectionHandled && player && !player.destroyed &&
                    player.queue.length === 0 && !player.playing && !player.paused) {
                    try {
                        await player.destroy();
                    } catch (cleanupError) {
                        console.warn('[ SEARCH ] Failed to clean up unused voice player:', cleanupError.message);
                    }
                }

                try {
                    setTimeout(() => {
                        message.delete().catch(() => {});
                    }, 500);
                } catch (error) {
                }
            });

        } catch (error) {
            await cleanupUnusedPlayer();
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { search: { errors: {} } } }));
            const t = lang.music?.search?.errors || {};
            
            return handleCommandError(
                interaction,
                error,
                'search',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while searching.\nPlease try again later.')
            );
        }
    }
};
