const { ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SectionBuilder, ThumbnailBuilder } = require('discord.js');
const { getMusicControlPanel } = require('../sqlite');
const { getEmoji, getButtonEmoji } = require('../UI/emojis/emoji');

const groups = [
  [['back','Rewind'],['previous','Previous'],['pause','Pause / Resume'],['forward','Next'],['skip','Skip']],
  [['queue','Queue'],['shuffle','Shuffle'],['clear','Clear'],['loop','Repeat']],
  [['mute','Mute'],['volume_down','Volume -'],['volume_reset','Reset'],['volume_up','Volume +'],['max_volume','Max']],
  [['join','Join / Move'],['stop','Stop'],['favorite','Add to Favorites'],['filters','Filter Mixer']]
];

function makeButton(id, label, disabled) {
  const styles = {
    pause: ButtonStyle.Primary,
    clear: ButtonStyle.Danger,
    stop: ButtonStyle.Danger,
    join: ButtonStyle.Success
  };
  const button = new ButtonBuilder()
    .setCustomId('sonic_music:' + id)
    .setLabel(label)
    .setStyle(styles[id] || ButtonStyle.Secondary)
    .setDisabled(disabled);
  const emoji = getButtonEmoji(id);
  if (emoji) button.setEmoji(emoji);
  return button;
}

function formatTime(ms) {
  const seconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0')
    : minutes + ':' + String(remainder).padStart(2, '0');
}

function safeText(value, fallback, max = 100) {
  return String(value || fallback).replace(/[\r\n]/g, ' ').slice(0, max);
}

function buildMusicControlPanel(player) {
  const active = Boolean(player && !player.destroyed && player.current?.info);
  const info = active ? player.current.info : null;
  const emoji = key => getEmoji(key) || '';
  const container = new ContainerBuilder()
    .addTextDisplayComponents(text => text.setContent('## Control Panel'))
    .addSeparatorComponents(separator => separator);

  if (active) {
    const title = safeText(info.title, 'Unknown Track', 180);
    const uri = /^https?:\/\//i.test(info.uri || '') ? info.uri : null;
    const linkedTitle = uri ? '[' + title.replace(/\]/g, '\\]') + '](' + uri + ')' : title;
    const thumbnail = /^https?:\/\//i.test(info.thumbnail || '')
      ? info.thumbnail
      : (info.identifier ? 'https://img.youtube.com/vi/' + info.identifier + '/hqdefault.jpg' : null);

    const nowPlaying = new SectionBuilder().addTextDisplayComponents(text => text.setContent(
      '### ' + emoji('music') + ' Now Playing\n' +
      '**' + linkedTitle + '**\n' +
      emoji('users') + ' Requested by **' + safeText(info.requester, 'Unknown', 80) + '**\n' +
      emoji('uptime') + ' Duration **' + (info.isStream ? 'LIVE' : formatTime(info.length)) + '**'
    ));
    if (thumbnail) nowPlaying.setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnail));
    container.addSectionComponents(nowPlaying);
    container.addTextDisplayComponents(text => text.setContent(
      (player.paused ? '⏸️ Paused' : '▶️ Playing') +
      (player.loop && player.loop !== 'none' ? ' · 🔁 Repeat on' : '')
    ));
  } else {
    container.addTextDisplayComponents(text => text.setContent(
      '### ' + emoji('music') + ' No Active Music Session\n' +
      'You can add songs by using the search command, a song link, or the play command.\n\n' +
      '**Quick Start**\n' +
      '• Use **/play** followed by a song name or link.\n' +
      '• Use **/search** to find a track.\n' +
      '• Use **/queue** to view upcoming songs.'
    ));
  }

  const disabled = !active;
  const sections = [
    ['Playback', groups[0]],
    ['Queue', groups[1]],
    ['Volume', groups[2]],
    ['Other Controls', groups[3]]
  ];

  for (const [heading, buttons] of sections) {
    container
      .addSeparatorComponents(separator => separator)
      .addTextDisplayComponents(text => text.setContent('### ' + heading))
      .addActionRowComponents(new ActionRowBuilder().addComponents(
        ...buttons.map(([id, label]) => makeButton(id, label, disabled && id !== 'join'))
      ));
  }

  container
    .addSeparatorComponents(separator => separator)
    .addTextDisplayComponents(text => text.setContent('*Your music, your space · Open Web Player*'));

  return container;
}

async function refreshMusicControlPanel(client, guildId, playerOverride = null) {
  const setup = getMusicControlPanel(guildId);
  if (!setup) return false;

  const channel = await client.channels.fetch(setup.channel_id).catch(() => null);
  if (!channel?.isTextBased()) return false;

  const message = await channel.messages.fetch(setup.message_id).catch(() => null);
  if (!message) return false;

  const player = playerOverride || client.riffy?.players?.get(String(guildId)) || null;
  await message.edit({
    components: [buildMusicControlPanel(player)],
    flags: MessageFlags.IsComponentsV2
  });
  return true;
}

module.exports = { buildMusicControlPanel, refreshMusicControlPanel };
