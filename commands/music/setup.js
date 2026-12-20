const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { saveMusicControlPanel, getMusicControlPanel, deleteMusicControlPanel } = require('../../sqlite');
const { buildMusicControlPanel } = require('../../utils/musicControlPanel');
const { safeDeferReply } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Create or remove the persistent Sonic music control panel')
  .addStringOption(option => option.setName('action').setDescription('Setup action').setRequired(false)
    .addChoices({ name: 'Create / Refresh', value: 'create' }, { name: 'Remove', value: 'remove' }));

module.exports = {
  data,
  permissions: PermissionFlagsBits.ManageChannels,
  run: async (client, interaction) => {
    await safeDeferReply(interaction, { flags: MessageFlags.Ephemeral });
    try {
      const action = String(interaction.options.getString('action') || 'create').toLowerCase();
      const existing = getMusicControlPanel(interaction.guildId);
      if (action === 'remove') {
        if (existing) {
          const oldChannel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
          if (oldChannel) await oldChannel.delete('Sonic control panel removed by administrator').catch(() => {});
          deleteMusicControlPanel(interaction.guildId);
        }
        return interaction.editReply({ content: existing ? 'Removed the Sonic control channel and saved setup.' : 'No Sonic control panel setup was saved.' });
      }
      if (existing) {
        const oldChannel = await interaction.guild.channels.fetch(existing.channel_id).catch(() => null);
        if (oldChannel) {
          const oldMessage = await oldChannel.messages.fetch(existing.message_id).catch(() => null);
          if (oldMessage) {
            await oldMessage.edit({ components: [buildMusicControlPanel(client.riffy?.players?.get(interaction.guildId))], flags: MessageFlags.IsComponentsV2 });
            return interaction.editReply({ content: 'Updated the existing Sonic control panel. No duplicate panel was created.' });
          }
          const replacementMessage = await oldChannel.send({
            components: [buildMusicControlPanel(client.riffy?.players?.get(interaction.guildId))],
            flags: MessageFlags.IsComponentsV2
          });
          saveMusicControlPanel(interaction.guildId, oldChannel.id, replacementMessage.id);
          return interaction.editReply({ content: 'Restored the panel message in the existing #sonic-control channel. No duplicate channel was created.' });
        }
        deleteMusicControlPanel(interaction.guildId);
      }
      const me = interaction.guild.members.me;
      if (!me?.permissions?.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ViewChannel])) {
        return interaction.editReply({ content: 'I need Manage Channels, View Channel, and Send Messages permissions to create the panel.' });
      }
      const channel = await interaction.guild.channels.create({
        name: 'sonic-control',
        type: ChannelType.GuildText,
        topic: 'Your music, your space. Play tracks, manage your queue, control playback, adjust volume and explore audio filters using the controls below.',
        reason: 'Sonic persistent music control panel'
      });
      const message = await channel.send({ components: [buildMusicControlPanel(client.riffy?.players?.get(interaction.guildId))], flags: MessageFlags.IsComponentsV2 });
      saveMusicControlPanel(interaction.guildId, channel.id, message.id);
      return interaction.editReply({ content: 'Created the persistent music panel in ' + channel + '. The same message will update when playback changes.' });
    } catch (error) {
      console.error('[ SETUP ] Music control panel setup failed:', error);
      return interaction.editReply({ content: 'Could not create the music control panel: ' + String(error.message || error).slice(0, 300) });
    }
  }
};
