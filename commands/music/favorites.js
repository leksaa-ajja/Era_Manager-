const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { playlistCollection } = require('../../sqlite');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder().setName('favorites').setDescription('Show your saved favorite tracks');

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const key = { name: '__FAVORITES__', serverId: String(interaction.guildId), userId: String(interaction.user.id) };
      const record = await playlistCollection.findOne(key);
      const songs = Array.isArray(record?.songs) ? record.songs : [];
      if (!songs.length) return interaction.editReply({
        components: [buildPaleCard('Your Favorites', ['You have not saved any tracks yet. Use `?favorite` while a song is playing to save it.'])],
        flags: MessageFlags.IsComponentsV2
      });
      const pageSize = 8;
      const pages = Math.ceil(songs.length / pageSize);
      let page = 0;
      const makeCard = () => {
        const entries = songs.slice(page * pageSize, (page + 1) * pageSize).map((song, index) =>
          `${getEmoji('music', client) || '🎵'} **${page * pageSize + index + 1}. [${String(song.title || 'Unknown track').slice(0, 150)}](${song.url})**\n   ${getEmoji('users', client) || '👤'} ${song.author || 'Unknown artist'} • ${Math.floor((song.duration || 0) / 60000)}:${String(Math.floor(((song.duration || 0) % 60000) / 1000)).padStart(2, '0')}`
        );
        return buildPaleCard(`Your Favorites • ${page + 1}/${pages}`, [entries.join('\n\n')]);
      };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`sonic_favorites_prev:${interaction.id}`).setStyle(ButtonStyle.Secondary).setEmoji(getButtonEmoji('back', client) || '⬅️').setDisabled(true),
        new ButtonBuilder().setCustomId(`sonic_favorites_next:${interaction.id}`).setStyle(ButtonStyle.Secondary).setEmoji(getButtonEmoji('next', client) || '➡️').setDisabled(pages <= 1)
      );
      const response = await interaction.editReply({ components: pages > 1 ? [makeCard(), row] : [makeCard()], flags: MessageFlags.IsComponentsV2, fetchReply: true });
      if (pages > 1) {
        const collector = response.createMessageComponentCollector({ time: 90000, filter: i => i.user.id === interaction.user.id && i.customId.startsWith('sonic_favorites_') });
        collector.on('collect', async i => {
          if (i.customId.includes('_next') && page < pages - 1) page++;
          else if (i.customId.includes('_prev') && page > 0) page--;
          row.components[0].setDisabled(page === 0);
          row.components[1].setDisabled(page === pages - 1);
          await i.update({ components: [makeCard(), row], flags: MessageFlags.IsComponentsV2 });
        });
        collector.on('end', () => { row.components.forEach(button => button.setDisabled(true)); response.edit({ components: [makeCard(), row] }).catch(() => {}); });
      }
      return response;
    } catch (error) { return handleCommandError(interaction, error, 'favorites'); }
  }
};
