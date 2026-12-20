const { ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SectionBuilder, ThumbnailBuilder } = require('discord.js');
const { getMusicControlPanel } = require('../sqlite');
const { getEmoji, getButtonEmoji } = require('../UI/emojis/emoji');

const groups = [
  [['back','-10s'],['previous','Previous'],['pause','Pause / Resume'],['forward','+10s'],['skip','Skip']],
  [['queue','Queue'],['shuffle','Shuffle'],['clear','Clear Queue'],['loop','Repeat']],
  [['mute','Mute'],['volume_down','Volume -'],['volume_reset','Reset'],['volume_up','Volume +'],['max_volume','Max']],
  [['join','Join / Move'],['stop','Stop'],['favorite','Add to Favorites'],['filters','Filter Mixer']]
];
function makeButton(id, label, disabled) {
  const styles = { pause: ButtonStyle.Primary, clear: ButtonStyle.Danger, stop: ButtonStyle.Danger, join: ButtonStyle.Success };
  const item = new ButtonBuilder().setCustomId('sonic_music:' + id).setLabel(label).setStyle(styles[id] || ButtonStyle.Secondary).setDisabled(disabled);
  const emoji = getButtonEmoji(id);
  if (emoji) item.setEmoji(emoji);
  return item;
}
function time(ms) {
  const n = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  return h ? h + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0') : m + ':' + String(s).padStart(2,'0');
}
function buildMusicControlPanel(player) {
  const active = Boolean(player && !player.destroyed && player.current?.info);
  const info = active ? player.current.info : null;
  const icon = key => getEmoji(key) || '';
  const box = new ContainerBuilder().addTextDisplayComponents(t => t.setContent('## Control Panel')).addSeparatorComponents(s => s);
  if (active) {
    const title = String(info.title || 'Unknown Track').slice(0, 180);
    const uri = /^https?:\/\//i.test(info.uri || '') ? info.uri : null;
    const linked = uri ? '[' + title.replace(/\]/g, '\\]') + '](' + uri + ')' : title;
    const thumb = /^https?:\/\//i.test(info.thumbnail || '') ? info.thumbnail : (info.identifier ? 'https://img.youtube.com/vi/' + info.identifier + '/hqdefault.jpg' : null);
    const section = new SectionBuilder().addTextDisplayComponents(t => t.setContent(
      '### ' + icon('music') + ' Now Playing\n**' + linked + '**\n' +
      '• Requested by **' + String(info.requester || 'Unknown').slice(0, 80) + '**\n' +
      '• Duration **' + (info.isStream ? 'LIVE' : time(info.length)) + '**\n' +
      '• Status **' + (player.paused ? 'Paused' : 'Playing') + '**'
    ));
    if (thumb) section.setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb));
    box.addSectionComponents(section);
  } else {
    box.addTextDisplayComponents(t => t.setContent(
      '### No Active Music Session\nThe player is currently idle. Start listening with /play or use the play command with a song name or link.\n\n' +
      '**Quick Start**\n• /play name — play a song or link\n• /queue — view upcoming tracks\n• /search — search for music'
    ));
  }
  const activeOrJoin = () => !active;
  box.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent('### Playback Controls'));
  box.addActionRowComponents(new ActionRowBuilder().addComponents(...groups[0].map(([id,label]) => makeButton(id,label,activeOrJoin(id)))));
  box.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent('### Queue Controls'));
  box.addActionRowComponents(new ActionRowBuilder().addComponents(...groups[1].map(([id,label]) => makeButton(id,label,!active))));
  box.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent('### Volume Controls'));
  box.addActionRowComponents(new ActionRowBuilder().addComponents(...groups[2].map(([id,label]) => makeButton(id,label,!active))));
  box.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent('### Other Controls'));
  box.addActionRowComponents(new ActionRowBuilder().addComponents(...groups[3].map(([id,label]) => makeButton(id,label,activeOrJoin(id)))));
  if (active) box.addTextDisplayComponents(t => t.setContent('Use the controls below to manage playback, your queue, volume and audio effects.'));\n  box.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent('*Your music, your space · Open Web Player*'));
  return box;
}
async function refreshMusicControlPanel(client, guildId, playerOverride = null) {
  const setup = getMusicControlPanel(guildId);
  if (!setup) return false;
  const channel = await client.channels.fetch(setup.channel_id).catch(() => null);
  if (!channel?.isTextBased()) return false;
  const message = await channel.messages.fetch(setup.message_id).catch(() => null);
  if (!message) return false;
  const player = playerOverride || client.riffy?.players?.get(String(guildId)) || null;
  await message.edit({ components: [buildMusicControlPanel(player)], flags: MessageFlags.IsComponentsV2 });
  return true;
}
module.exports = { buildMusicControlPanel, refreshMusicControlPanel };
