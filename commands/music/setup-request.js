const { SlashCommandBuilder, ChannelType, PermissionsBitField, ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { getMusicRequestSetup, saveMusicRequestSetup } = require('../../sqlite');

const data = new SlashCommandBuilder()
  .setName('setup-request')
  .setDescription('Create Sonic music request and control panel channels')
  .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageChannels);

function makeButton(client, id, label, emoji, style = ButtonStyle.Secondary) {
  const button = new ButtonBuilder().setCustomId('sonic_music:' + id).setLabel(label).setStyle(style);
  const parsed = getButtonEmoji(emoji, client);
  if (parsed) button.setEmoji(parsed);
  return button;
}

function buildPanel(client, requestChannelId) {
  const icon = key => getEmoji(key, client) || '🎵';
  const container = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent('## ' + icon('music') + ' Control Panel'))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent(
      'Add songs in <#' + requestChannelId + '> using a song name, link, or any play command.\n' +
      'Use the controls below to manage Sonic’s music player.'
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Playback Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      makeButton(client, 'back', 'Back 10s', 'rewind'),
      makeButton(client, 'previous', 'Previous', 'previous'),
      makeButton(client, 'pause', 'Pause / Resume', 'pause'),
      makeButton(client, 'skip', 'Skip', 'skip'),
      makeButton(client, 'forward', 'Forward 10s', 'forward')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Queue Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      makeButton(client, 'queue', 'Queue', 'queue'),
      makeButton(client, 'shuffle', 'Shuffle', 'shuffle'),
      makeButton(client, 'clear', 'Clear', 'delete'),
      makeButton(client, 'loop', 'Loop', 'loop'),
      makeButton(client, 'add', 'Add Song', 'play')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Volume Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      makeButton(client, 'mute', 'Mute', 'mute'),
      makeButton(client, 'volume_down', 'Volume -', 'volumeDown'),
      makeButton(client, 'volume_reset', 'Reset', 'reset'),
      makeButton(client, 'volume_up', 'Volume +', 'volumeUp'),
      makeButton(client, 'max_volume', 'Max', 'volume')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Other Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      makeButton(client, 'join', 'Join / Move', 'play', ButtonStyle.Success),
      makeButton(client, 'stop', 'Stop', 'stop', ButtonStyle.Danger),
      makeButton(client, 'favorite', 'Add to Favorites', 'welcome'),
      makeButton(client, 'filters', 'Filter Mixer', 'settings')
    ));
  return container;
}

async function restoreMusicPanels(client) {
  const { getMusicRequestSetup, saveMusicRequestSetup } = require('../../sqlite');
  for (const guild of client.guilds.cache.values()) {
    const saved = getMusicRequestSetup(guild.id);
    if (!saved) continue;
    try {
      const panelChannel = await client.channels.fetch(saved.panel_channel_id).catch(() => null);
      const requestChannel = await client.channels.fetch(saved.request_channel_id).catch(() => null);
      if (!panelChannel || !requestChannel || !panelChannel.isTextBased?.() || !panelChannel.send) {
        console.warn('[ MUSIC PANEL ] Saved channels missing in guild ' + guild.id + '; run /setup-request again.');
        continue;
      }
      let message = saved.panel_message_id
        ? await panelChannel.messages.fetch(saved.panel_message_id).catch(() => null)
        : null;
      if (!message) {
        message = await panelChannel.send({ components: [buildPanel(client, requestChannel.id)], flags: MessageFlags.IsComponentsV2 });
        saveMusicRequestSetup(guild.id, {
          categoryId: saved.category_id,
          requestChannelId: requestChannel.id,
          panelChannelId: panelChannel.id,
          panelMessageId: message.id
        });
        console.log('[ MUSIC PANEL ] Persistent control panel restored in ' + panelChannel.id);
      }
    } catch (error) {
      console.error('[ MUSIC PANEL ] Restore failed for guild ' + guild.id + ':', error);
    }
  }
}

module.exports = {
  restoreMusicPanels,
  data,
  permissions: PermissionsBitField.Flags.ManageChannels,
  run: async (client, interaction) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    const me = guild.members.me;
    if (!me.permissions.has(PermissionsBitField.Flags.ManageChannels) ||
        !me.permissions.has(PermissionsBitField.Flags.ViewChannel) ||
        !me.permissions.has(PermissionsBitField.Flags.SendMessages)) {
      return interaction.editReply('I need Manage Channels, View Channels and Send Messages permissions to set up the music channels.');
    }

    let saved = getMusicRequestSetup(guild.id);
    let category = saved ? guild.channels.cache.get(saved.category_id) : null;
    let requestChannel = saved ? guild.channels.cache.get(saved.request_channel_id) : null;
    let panelChannel = saved ? guild.channels.cache.get(saved.panel_channel_id) : null;

    if (!category) category = await guild.channels.create({
      name: '🎵 MUSIC',
      type: ChannelType.GuildCategory,
      reason: 'Sonic music request setup'
    });
    const overwrites = [
      { id: guild.roles.everyone.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
      { id: me.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.EmbedLinks, PermissionsBitField.Flags.UseExternalEmojis, PermissionsBitField.Flags.ManageChannels] }
    ];
    if (!requestChannel) requestChannel = await guild.channels.create({
      name: 'music-requests',
      type: ChannelType.GuildText,
      parent: category.id,
      topic: '🎶 Your song requests start here! Use /play or ?play with a song name or link. Sonic will post track details, requester and queue position in this channel.',
      permissionOverwrites: overwrites,
      reason: 'Sonic music request channel'
    });
    if (!panelChannel) panelChannel = await guild.channels.create({
      name: 'music-panel',
      type: ChannelType.GuildText,
      parent: category.id,
      topic: '🎛️ Sonic Control Centre — manage playback, queue, volume and audio controls here. Send song requests in #music-requests.',
      permissionOverwrites: overwrites,
      reason: 'Sonic music control panel channel'
    });

    let panelMessage = saved?.panel_message_id
      ? await panelChannel.messages.fetch(saved.panel_message_id).catch(() => null)
      : null;
    const panel = buildPanel(client, requestChannel.id);
    if (panelMessage) {
      await panelMessage.edit({ components: [panel], flags: MessageFlags.IsComponentsV2 });
    } else {
      panelMessage = await panelChannel.send({ components: [panel], flags: MessageFlags.IsComponentsV2 });
    }
    saveMusicRequestSetup(guild.id, {
      categoryId: category.id,
      requestChannelId: requestChannel.id,
      panelChannelId: panelChannel.id,
      panelMessageId: panelMessage.id
    });
    return interaction.editReply('Sonic music setup is ready!\nRequests: ' + requestChannel + '\nControl panel: ' + panelChannel);
  }
};
