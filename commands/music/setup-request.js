const { SlashCommandBuilder, ChannelType, PermissionsBitField, ContainerBuilder, SectionBuilder, ThumbnailBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { getMusicRequestSetup, saveMusicRequestSetup } = require('../../sqlite');

const data = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configure Sonic server features')
  .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageChannels)
  .addSubcommand(subcommand =>
    subcommand.setName('request').setDescription('Set up the single-channel music request and control panel')
  );

function makeButton(client, id, label, emojiKey, fallback, style = ButtonStyle.Secondary) {
  const button = new ButtonBuilder().setCustomId('sonic_music:' + id).setStyle(style);
  if (label) button.setLabel(label);
  const parsed = getButtonEmoji(emojiKey, client);
  if (parsed) button.setEmoji(parsed);
  else if (fallback) button.setEmoji(fallback);
  return button;
}

function formatTrackDuration(milliseconds) {
  const totalSeconds = Math.floor(Number(milliseconds || 0) / 1000);
  if (!totalSeconds) return 'Unknown';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part, index) => index === 0 && !hours ? null : String(part).padStart(2, '0')).filter(Boolean).join(':') || '00:00';
}

function buildPanel(client, nowPlaying = null) {
  const icon = key => getEmoji(key, client) || '🎵';
  const button = (id, label, key, fallback, style) => makeButton(client, id, label, key, fallback, style);

  const panel = new ContainerBuilder()
    .addTextDisplayComponents(t => t.setContent('## Control Panel'))
    .addSeparatorComponents(s => s);

  if (nowPlaying?.track?.info) {
    const info = nowPlaying.track.info;
    const title = String(info.title || 'Unknown Track').slice(0, 180);
    const url = /^https?:\/\//i.test(info.uri || '') ? info.uri : null;
    const titleLine = url ? '[' + title.replace(/\[/g, '(').replace(/\]/g, ')') + '](' + url + ')' : '**' + title + '**';
    const details = '### ' + icon('music') + ' Now Playing\n' +
      titleLine + '\n' +
      (info.author || 'Unknown Artist') + '\n\n' +
      'Requester: ' + (nowPlaying.requester || 'Unknown') + '\n' +
      'Duration: ' + formatTrackDuration(info.length);
    const thumbnail = info.artworkUrl || info.thumbnail;
    if (thumbnail && /^https?:\/\//i.test(thumbnail)) {
      panel.addSectionComponents(new SectionBuilder()
        .addTextDisplayComponents(t => t.setContent(details))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnail)));
    } else {
      panel.addTextDisplayComponents(t => t.setContent(details));
    }
    panel.addSeparatorComponents(s => s);
  }

  panel.addTextDisplayComponents(t => t.setContent('Use the controls below to manage the music player.'))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Playback Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('back', null, 'back', '⏪'),
      button('previous', null, 'back', '⏮️'),
      button('pause', null, 'pause', '⏯️'),
      button('skip', null, 'next', '⏭️'),
      button('forward', null, 'next', '⏩')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Queue Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('queue', null, 'queue', '📜'),
      button('shuffle', null, 'shuffle', '🔀'),
      button('clear', null, 'stop', '🗑️'),
      button('loop', null, 'shuffle', '🔁'),
      button('add', null, 'voice', '🎤')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Volume Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('mute', null, 'mute', '🔇'),
      button('volume_down', null, 'mute', '🔉'),
      button('volume_reset', null, 'settings', '🔄'),
      button('volume_up', null, 'volume', '🔊'),
      button('max_volume', null, 'volume', '📢')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('### Other Controls'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('join', 'Join/Move', 'play', '▶️', ButtonStyle.Success),
      button('stop', 'Stop', 'stop', '⏹️', ButtonStyle.Secondary)
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('favorite', 'Add to Favorites', 'welcome', '❤️')
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button('filters', 'Filter Mixer', 'settings', '🎚️')
    ))
    .addSeparatorComponents(s => s)
    .addTextDisplayComponents(t => t.setContent('Your music, your space · Open Web Player ↗'));

  return panel;
}

async function restoreMusicPanels(client) {
  for (const guild of client.guilds.cache.values()) {
    const saved = getMusicRequestSetup(guild.id);
    if (!saved) continue;
    try {
      const channelId = saved.request_channel_id || saved.panel_channel_id;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.() || !channel.send) {
        console.warn('[ MUSIC PANEL ] Saved music channel missing in guild ' + guild.id + '; run /setup request again.');
        continue;
      }
      let message = saved.panel_message_id
        ? await channel.messages.fetch(saved.panel_message_id).catch(() => null)
        : null;
      if (!message) {
        message = await channel.send({ components: [buildPanel(client)], flags: MessageFlags.IsComponentsV2 });
        console.log('[ MUSIC PANEL ] Persistent single-channel control panel restored in ' + channel.id);
      } else {
        await message.edit({ components: [buildPanel(client)], flags: MessageFlags.IsComponentsV2 });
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

module.exports = {
  restoreMusicPanels,
  buildPanel,
  data,
  permissions: PermissionsBitField.Flags.ManageChannels,
  run: async (client, interaction) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    const me = guild.members.me;
    if (!me.permissions.has(PermissionsBitField.Flags.ManageChannels) ||
        !me.permissions.has(PermissionsBitField.Flags.ViewChannel) ||
        !me.permissions.has(PermissionsBitField.Flags.SendMessages)) {
      return interaction.editReply('I need Manage Channels, View Channels and Send Messages permissions to set up the music channel.');
    }

    const saved = getMusicRequestSetup(guild.id);
    let channel = saved
      ? await guild.channels.fetch(saved.request_channel_id || saved.panel_channel_id).catch(() => null)
      : null;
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
    if (channel.parentId) await channel.setParent(null, { reason: 'Sonic single-channel music setup' }).catch(() => {});

    let panelMessage = null;
    if (saved?.panel_message_id) {
      const oldTarget = oldPanelChannel || channel;
      panelMessage = await oldTarget.messages.fetch(saved.panel_message_id).catch(() => null);
      if (panelMessage && oldTarget.id !== channel.id) {
        await panelMessage.delete().catch(() => {});
        panelMessage = null;
      }
    }

    if (panelMessage) {
      await panelMessage.edit({ components: [buildPanel(client)], flags: MessageFlags.IsComponentsV2 });
    } else {
      panelMessage = await channel.send({ components: [buildPanel(client)], flags: MessageFlags.IsComponentsV2 });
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

    return interaction.editReply('Sonic music setup is ready!\nRequests and persistent control panel: <#' + channel.id + '>');
  }
};
