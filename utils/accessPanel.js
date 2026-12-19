const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ChannelType } = require('discord.js');
const { getAccessPanel, saveAccessPanel } = require('../sqlite');
const CHANNEL_ID = '1583923544319066142';
function buildPanel() {
  const embed = new EmbedBuilder().setColor('#e11d2e').setTitle('! ꜱᴏɴɪᴄ 💤 — Access Claims').setDescription(
    '**No-Prefix Access**\nClaim 3 weeks of command access without typing the ? prefix.\n\n' +
    '**Special Access**\nClaim the separate Special Access benefit for 3 weeks.\n\n' +
    '**How it works**\n• Choose the benefit below.\n• Your claim and expiry date are saved in persistent SQLite storage.\n• Each benefit can be claimed again after its current access expires.\n• Sonic will send confirmation by DM.'
  ).setFooter({ text: '! ꜱᴏɴɪᴄ 💤 • 21-day access' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sonic_claim:no_prefix').setLabel('Claim No-Prefix').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('sonic_claim:special').setLabel('Claim Special Access').setStyle(ButtonStyle.Primary)
  );
  return { embeds: [embed], components: [row] };
}
module.exports = async function publishAccessPanel(client) {
  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) { console.warn('[ ACCESS PANEL ] Configured channel unavailable or not a text channel.'); return; }
  const saved = getAccessPanel();
  const savedMessage = saved && saved.channel_id === CHANNEL_ID ? await channel.messages.fetch(saved.message_id).catch(() => null) : null;
  const recent = await channel.messages.fetch({ limit: 100 });
  const matching = [...recent.values()].filter(message => message.author.id === client.user.id && message.components.some(row => row.components.some(component => component.customId === 'sonic_claim:no_prefix' || component.customId === 'sonic_claim:special'))).sort((a,b) => b.createdTimestamp - a.createdTimestamp);
  const existing = savedMessage || matching[0] || null;
  await Promise.all(matching.filter(message => message.id !== existing?.id).map(message => message.delete().catch(() => null)));
  if (existing) { await existing.edit(buildPanel()); saveAccessPanel(CHANNEL_ID, existing.id); console.log('[ ACCESS PANEL ] Updated existing claim panel.'); }
  else { const sent = await channel.send(buildPanel()); saveAccessPanel(CHANNEL_ID, sent.id); console.log('[ ACCESS PANEL ] Published claim panel.'); }
}
