const { SlashCommandBuilder } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const config = require('../../config.js');
const { playlistCollection } = require('../../mongodb.js');
const { sendErrorResponse, sendSuccessResponse, handleCommandError, safeDeferReply } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader.js');

const data = new SlashCommandBuilder()
  .setName("savequeue")
  .setDescription("Save the current queue as a playlist")
  .addStringOption(option =>
    option.setName("name")
      .setDescription("Name for the playlist")
      .setRequired(true)
  );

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

            const player = getActiveRiffy(client)?.players?.get(interaction.guildId);
            const playlistName = interaction.options.getString('name');

            if (!player || player.queue.length === 0) {
                return sendErrorResponse(
                    interaction,
                    `${lang.playlist.savequeue.queueEmpty.title}\n\n` +
                    `${lang.playlist.savequeue.queueEmpty.message}\n` +
                    `${lang.playlist.savequeue.queueEmpty.note}`,
                    5000
                );
            }

            const serverId = interaction.guildId;
            const serverName = interaction.guild.name;
            const userId = interaction.user.id;

            const existingPlaylist = await playlistCollection.findOne({
                serverId,
                userId,
                name: playlistName
            });

            if (existingPlaylist) {
                return sendErrorResponse(
                    interaction,
                    `${lang.playlist.savequeue.alreadyExists.title}\n\n` +
                    `${lang.playlist.savequeue.alreadyExists.message.replace('{name}', playlistName)}\n` +
                    `${lang.playlist.savequeue.alreadyExists.note}`,
                    5000
                );
            }

            const songs = [];
            if (player.current) {
                songs.push({ url: player.current.info.uri });
            }
            player.queue.forEach(track => {
                songs.push({ url: track.info.uri });
            });

            await playlistCollection.insertOne({
                serverId,
                serverName,
                userId,
                name: playlistName,
                songs,
                isPrivate: true,
                createdAt: new Date()
            });

            return sendSuccessResponse(
                interaction,
                `${lang.playlist.savequeue.success.title}\n\n` +
                `${lang.playlist.savequeue.success.message.replace('{name}', playlistName)}\n\n` +
                `${lang.playlist.savequeue.success.tracks.replace('{count}', songs.length)}`,
                config.embedColor,
                3000
            );

        } catch (error) {
            const lang = await getLang(interaction.guildId);
            return handleCommandError(
                interaction,
                error,
                'savequeue',
                `${lang.playlist.savequeue.errors.title}\n\n` +
                `${lang.playlist.savequeue.errors.message}`
            );
        }
    }
};
