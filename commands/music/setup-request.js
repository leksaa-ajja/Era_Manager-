const { SlashCommandBuilder, ChannelType, PermissionsBitField, ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { getMusicRequestSetup, saveMusicRequestSetup } = require('../../sqlite');

const data = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configure Sonic server features')
  .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageChannels)
  .addSubcommand(subcommand =>
    subcommand.setName('request').setDescription('Set up the single-channel music request and control panel')
  );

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
      'Request songs in this channel using a song name, link, or any play command.\n' +
      'Use the controls below in this same channel to manage Sonic’s music player.'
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
  for (const guild of client.guilds.cache.values()) {
    const saved = getMusicRequestSetup(guild.id);
    if (!saved) continue;
    try {
      const channelId = saved.request_channel_id || saved.panel_channel_id;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.() || !channel.send) {
        console.warn('[ MUSIC PANEL ] Saved request channel missing in guild ' + guild.id + '; run /setup request again.');
        continue;
      }
      let message = saved.panel_message_id
        ? await channel.messages.fetch(saved.panel_message_id).catch(() => null)
        : null;
      if (!message) {
        message = await channel.send({ components: [buildPanel(client, channel.id)], flags: MessageFlags.IsComponentsV2 });
        saveMusicRequestSetup(guild.id, {
          categoryId: saved.category_id || guild.id,
          requestChannelId: channel.id,
          panelChannelId: channel.id,
          panelMessageId: message.id
        });
        console.log('[ MUSIC PANEL ] Persistent single-channel control panel restored in ' + channel.id);
      } else if (saved.panel_channel_id !== channel.id) {
        await message.edit({ components: [buildPanel(client, channel.id)], flags: MessageFlags.IsComponentsV2 });
      }
      saveMusicRequestSetup(guild.id, {
        categoryId: saved.category_id || guild.id,
        requestChannelId: channel.id,
        panelChannelId: channel.id,
        panelMessageId: message.id
      });
    } catch (error) {
      console.error('[ MUSIC PANEL ] Restore failed for guild ' + guild.id + ':', error);
    }
  }
}  run: async (client, interaction) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    const me = guild.members.me;
    if (!me.permissions.has(PermissionsBitField.Flags.ManageChannels) ||
        !me.permissions.has(PermissionsBitField.Flags.ViewChannel) ||
        !me.permissions.has(PermissionsBitField.Flags.SendMessages)) {
      return interaction.editReply('I need Manage Channels, View Channels and Send Messages permissions to set up the music request channel.');
    }

    const saved = getMusicRequestSetup(guild.id);
    let channel = saved
      ? await guild.channels.fetch(saved.request_channel_id || saved.panel_channel_id).catch(() => null)
      : null;

    // Migrate the previous two-channel setup by reusing the request channel
    // and moving the persistent panel into it. Remove only the old bot-created
    // #music-panel channel when it is distinct from the request channel.
    const oldPanelChannel = saved?.panel_channel_id && saved.panel_channel_id !== channel?.id
      ? await guild.channels.fetch(saved.panel_channel_id).catch(() => null)
      : null;

    const overwrites = [
      { id: guild.roles.everyone.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
      { id: me.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.EmbedLinks, PermissionsBitField.Flags.UseExternalEmojis, PermissionsBitField.Flags.ManageChannels] }
    ];

    if (!channel) {
      channel = await guild.channels.create({
        name: 'music-requests',
        type: ChannelType.GuildText,
        topic: '🎶 Sonic Music Hub — request songs and control playback in this same channel. Use /play or your prefix play command, then use the persistent controls below.',
        permissionOverwrites: overwrites,
        reason: 'Sonic single-channel music request and control setup'
      });
    } else {
      await channel.setTopic('🎶 Sonic Music Hub — request songs and control playback in this same channel. Use /play or your prefix play command, then use the persistent controls below.').catch(() => {});
    }

    let panelMessage = null;
    if (saved?.panel_message_id) {
      const oldPanelTarget = oldPanelChannel || channel;
      panelMessage = await oldPanelTarget.messages.fetch(saved.panel_message_id).catch(() => null);
      if (panelMessage && oldPanelTarget.id !== channel.id) {
        await panelMessage.delete().catch(() => {});
        panelMessage = null;
      }
    }

    const panel = buildPanel(client, channel.id);
    if (panelMessage) {
      await panelMessage.edit({ components: [panel], flags: MessageFlags.IsComponentsV2 });
    } else {
      panelMessage = await channel.send({ components: [panel], flags: MessageFlags.IsComponentsV2 });
    }

    saveMusicRequestSetup(guild.id, {
      categoryId: saved?.category_id || guild.id,
      requestChannelId: channel.id,
      panelChannelId: channel.id,
      panelMessageId: panelMessage.id
    });

    if (oldPanelChannel && oldPanelChannel.name === 'music-panel') {
      await oldPanelChannel.delete('Sonic migrated to single-channel music setup').catch(() => {});
    }
    const oldCategory = saved?.category_id ? guild.channels.cache.get(saved.category_id) : null;
    if (oldCategory?.type === ChannelType.GuildCategory && oldCategory.children.cache.size === 0) {
      await oldCategory.delete('Sonic single-channel music setup migration').catch(() => {});
    }

    return interaction.editReply('Sonic music setup is ready!\nRequests and persistent control panel: ' + channel);
  }t { SlashCommandBuilder, ChannelType, PermissionsBitField, ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { getMusicRequestSetup, saveMusicRequestSetup } = require('../../sqlite');

const data = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configure Sonic server features')
  .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageChannels)
  .addSubcommand(subcommand =>
    subcommand.setName('request').setDescription('Set up the single-channel music request and control panel')
  );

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
      'Request songs in this channel using a song name, link, or any play command.\n' +
      'Use the controls below in this same channel to manage Sonic’s music player.'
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
  for (const guild of client.guilds.cache.values()) {
    const saved = getMusicRequestSetup(guild.id);
    if (!saved) continue;
    try {
      const channelId = saved.request_channel_id || saved.panel_channel_id;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.() || !channel.send) {
        console.warn('[ MUSIC PANEL ] Saved request channel missing in guild ' + guild.id + '; run /setup request again.');
        continue;
      }
      let message = saved.panel_message_id
        ? await channel.messages.fetch(saved.panel_message_id).catch(() => null)
        : null;
      if (!message) {
        message = await channel.send({ components: [buildPanel(client, channel.id)], flags: MessageFlags.IsComponentsV2 });
        saveMusicRequestSetup(guild.id, {
          categoryId: saved.category_id || guild.id,
          requestChannelId: channel.id,
          panelChannelId: channel.id,
          panelMessageId: message.id
        });
        console.log('[ MUSIC PANEL ] Persistent single-channel control panel restored in ' + channel.id);
      } else if (saved.panel_channel_id !== channel.id) {
        await message.edit({ components: [buildPanel(client, channel.id)], flags: MessageFlags.IsComponentsV2 });
      }
      saveMusicRequestSetup(guild.id, {
        categoryId: saved.category_id || guild.id,
        requestChannelId: channel.id,
        panelChannelId: channel.id,
        panelMessageId: message.id
      });
    } catch (error) {
      console.error('[ MUSIC PANEL ] Restore failed for guild ' + guild.id + ':', error);
    }
  }
}
