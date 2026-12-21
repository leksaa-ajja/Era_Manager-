const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
  .setName('loop')
  .setDescription('Set the music loop mode')
  .addStringOption(option => option.setName('mode').setDescription('Choose loop mode').setRequired(true)
    .addChoices(
      { name: 'Track', value: 'track' },
      { name: 'Queue', value: 'queue' },
      { name: 'Off', value: 'off' }
    ));

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const mode = String(interaction.options.getString('mode') || '').toLowerCase();
      if (!['track', 'queue', 'off'].includes(mode)) {
        return interaction.editReply({ components: [buildPaleCard('Invalid Loop Option', [
          `${getEmoji('warning', client) || '⚠️'} Choose \`track\`, \`queue\`, or \`off\`.`
        ])], flags: MessageFlags.IsComponentsV2 });
      }
      const player = client.riffy.players.get(interaction.guildId);
      const check = await checkVoiceChannel(interaction, player);
      if (!check.allowed) return interaction.editReply(check.response);
      if (!player) return interaction.editReply({ components: [buildPaleCard('No Active Player', ['Start playing a track before changing loop mode.'])], flags: MessageFlags.IsComponentsV2 });
      if (typeof player.setLoop !== 'function') throw new Error('This Lavalink player does not expose setLoop().');
      await player.setLoop(mode === 'off' ? 'none' : mode);
      const label = mode === 'track' ? 'Track' : mode === 'queue' ? 'Queue' : 'Off';
      return interaction.editReply({ components: [buildPaleCard('Loop Mode Updated', [
        `${getEmoji('success', client) || '✅'} Loop mode is now **${label}**.`,
        mode === 'track' ? 'The current track will repeat.' : mode === 'queue' ? 'The queue will repeat after its last track.' : 'Tracks will play without repeating.'
      ])], flags: MessageFlags.IsComponentsV2 });
    } catch (error) { return handleCommandError(interaction, error, 'loop'); }
  }
};
