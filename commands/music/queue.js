const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { checkQueueOrTrack } = require('../../utils/playerValidation.js');
const { handleCommandError, safeDeferReply, buildPaleCard, sanitizeTitle, stripLeadingIcons } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');

const data = new SlashCommandBuilder()
  .setName("queue")
  .setDescription("Show the current song queue");

function getActiveRiffy(client) {
    const activeRiffy = getLavalinkManager()?.riffy || client.riffy;
    if (activeRiffy && client.riffy !== activeRiffy) client.riffy = activeRiffy;
    return activeRiffy;
}

module.exports = {
    data: data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const lang = await getLang(interaction.guildId);
            const t = lang.music.queue;

            const player = getActiveRiffy(client)?.players?.get(interaction.guildId);
            const check = await checkVoiceChannel(interaction, player);
            
            if (!check.allowed) {
                const reply = await interaction.editReply({
                    ...check.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const queueCheck = await checkQueueOrTrack(player, null, interaction.guildId);
            
            if (!queueCheck.valid) {
                const reply = await interaction.editReply({
                    ...queueCheck.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const currentTrack = player.current;
            const queue = player.queue;
            const songsPerPage = 10;
            const totalPages = Math.ceil(queue.length / songsPerPage) || 1;
            let currentPage = 1;

            function generateQueuePage(page) {
                const queueItems = [];
                
                if (page === 1 && currentTrack) {
                    queueItems.push(
                        `### ${getEmoji('play')} Now Playing` + '\n' +
                        t.track
                            .replace('{title}', currentTrack.info.title)
                            .replace('{uri}', currentTrack.info.uri) + '\n' +
                        `${getEmoji('users')} ` + t.requestedBy.replace('{requester}', currentTrack.info.requester || 'Unknown')
                    );
                }

                const queueStartIndex = (page - 1) * songsPerPage;
                const queueEndIndex = Math.min(queueStartIndex + songsPerPage, queue.length);
                const paginatedQueue = queue.slice(queueStartIndex, queueEndIndex);

                if (paginatedQueue.length) {
                    queueItems.push(`### ${getEmoji('queue')} Up Next`);
                }
                
                paginatedQueue.forEach((track, index) => {
                    const position = queueStartIndex + index + 1;
                    queueItems.push(
                        `${getEmoji('music')} ` + t.trackNumber.replace('{number}', position) + ' ' +
                        t.track
                            .replace('{title}', track.info.title)
                            .replace('{uri}', track.info.uri) + '\n   ' +
                        `${getEmoji('users')} ` + t.requestedBy.replace('{requester}', track.info.requester || 'Unknown')
                    );
                });

                return queueItems.join('\n\n') || t.noMoreSongs;
            }

            const initialTitle = totalPages > 1
                ? t.titlePaginated
                    .replace('{currentPage}', currentPage)
                    .replace('{totalPages}', totalPages)
                : t.title;
            const queueContainer = buildPaleCard(
                `${getEmoji('queue')} ${sanitizeTitle(initialTitle, 'Queue')}`,
                [generateQueuePage(currentPage)]
            );

            const prevButton = new ButtonBuilder()
                .setCustomId(`queue_prev_${interaction.id}`)
                .setLabel(stripLeadingIcons(t.buttons.previous))
                .setStyle(ButtonStyle.Primary)
                .setDisabled(currentPage === 1);
            const prevEmoji = getButtonEmoji('back');
            if (prevEmoji) prevButton.setEmoji(prevEmoji);

            const nextButton = new ButtonBuilder()
                .setCustomId(`queue_next_${interaction.id}`)
                .setLabel(stripLeadingIcons(t.buttons.next))
                .setStyle(ButtonStyle.Primary)
                .setDisabled(currentPage === totalPages);
            const nextEmoji = getButtonEmoji('next');
            if (nextEmoji) nextButton.setEmoji(nextEmoji);

            const row = new ActionRowBuilder().addComponents(prevButton, nextButton);

            const response = await interaction.editReply({ 
                components: [queueContainer, row], 
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true 
            });
            // Keep the last rendered page so collector expiry removes controls
            // without unexpectedly jumping the user back to page one.
            let currentQueueContainer = queueContainer;
            setTimeout(() => response.delete().catch(() => {}), 30000);

            if (totalPages > 1) {
                const collector = response.createMessageComponentCollector({
                    filter: (i) => i.user.id === interaction.user.id && (i.customId.startsWith('queue_prev_') || i.customId.startsWith('queue_next_')),
                    time: 60000
                });

                collector.on('collect', async (i) => {
                try {
                    if (i.customId.startsWith('queue_prev_') && currentPage > 1) {
                        currentPage--;
                    } else if (i.customId.startsWith('queue_next_') && currentPage < totalPages) {
                        currentPage++;
                    }

                    const updatedTitle = t.titlePaginated
                        .replace('{currentPage}', currentPage)
                        .replace('{totalPages}', totalPages);
                    const updatedContainer = buildPaleCard(
                        `${getEmoji('queue')} ${sanitizeTitle(updatedTitle, 'Queue')}`,
                        [generateQueuePage(currentPage)]
                    );

                    prevButton.setDisabled(currentPage === 1);
                    nextButton.setDisabled(currentPage === totalPages);

                    try {
                        await i.update({ 
                            components: [updatedContainer, row],
                            flags: MessageFlags.IsComponentsV2,
                        });
                        currentQueueContainer = updatedContainer;
                    } catch (error) {
                        console.warn(`[ QUEUE ] Pagination update failed; guild=${interaction.guildId}; user=${i.user?.id || 'unknown'}; error=${error?.message || error}`);
                        collector.stop('update_failed');
                    }

                } catch (handlerError) {
                    console.error('[ QUEUE ] Pagination collector handler failed:', handlerError);
                    collector.stop('handler_error');
                }
                });

                collector.on('end', async () => {
                    try {
                        await response.edit({ components: [currentQueueContainer] }).catch(() => {});
                    } catch (error) {
                        console.warn(`[ QUEUE ] Failed to remove expired pagination controls; guild=${interaction.guildId}; error=${error?.message || error}`);
                    }
                });
            }

        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { queue: { errors: {} } } }));
            const t = lang.music?.queue?.errors || {};
            
            return await handleCommandError(
                interaction,
                error,
                'queue',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while fetching the queue.\nPlease try again later.')
            );
        }
    }
};
