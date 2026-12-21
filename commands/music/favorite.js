const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { playlistCollection } = require('../../sqlite');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder().setName('favorite').setDescription('Save the currently playing track to your favorites');

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const player = client.riffy.players.get(interaction.guildId);
      const track = player?.current;
      if (!track?.info?.uri) return interaction.editReply({
        components: [buildPaleCard('Nothing to Save', ['There is no currently playing track to add to your favorites.'])],
        flags: MessageFlags.IsComponentsV2
      });
      const key = { name: '__FAVORITES__', serverId: String(interaction.guildId), userId: String(interaction.user.id) };
      const song = { title: track.info.title || 'Unknown track', url: track.info.uri, author: track.info.author || 'Unknown artist', duration: Number(track.info.length) || 0, savedAt: new Date().toISOString() };
      const saved = await playlistCollection.findOne(key);
      if (saved?.songs?.some(item => item.url === song.url)) {
        return interaction.editReply({ components: [buildPaleCard('Already in Favorites', ['This track is already saved in your favorites.'])], flags: MessageFlags.IsComponentsV2 });
      }
      await playlistCollection.updateOne(key, { $push: { songs: song } }, { upsert: true });
      return interaction.editReply({ components: [buildPaleCard('Added to Favorites', [
        `${getEmoji('success', client) || '✅'} **[${song.title}](${song.url})**`,
        `Artist: **${song.author}**`,
        'Use `?favorites` or `/favorites` to view your saved tracks.'
      ])], flags: MessageFlags.IsComponentsV2 });
    } catch (error) { return handleCommandError(interaction, error, 'favorite'); }
  }
};
