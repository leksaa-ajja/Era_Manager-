const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ChannelType } = require('discord.js');
const { getAccessPanel, saveAccessPanel } = require('../sqlite');
const { getEmoji, getButtonEmoji } = require('../UI/emojis/emoji');

const CHANNEL_ID = '1583923544319066142';
const SUPPORT_INVITE = 'https://discord.gg/8tWau9HSMU';
const BRAND = '! ꜱᴏɴɪᴄ 💤';

function buildPanel(client) {
  const icon = key => getEmoji(key, client) || '';
  const embed = new EmbedBuilder()
    .setColor('#e11d2e')
    .setTitle('SONIC NO-PREFIX')
    .setDescription(
      '**Three weeks without a prefix.**\n' +
      'On the house.\n\n' +
      icon('success') + ' Run any command with no prefix - just `play ...`\n' +
      icon('success') + ' Works in every server Sonic is in\n' +
      icon('success') + ' No setup, no payment, no strings\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '## How to claim\n' +
      '> Press **Claim 3 weeks** below\n' +
      '> We DM you the exact expiry date\n' +
      '> When it ends, come back and press it again\n\n' +
      '*Keep your DMs open or the reminder will not reach you.*\n\n' +
      'Open to members of the [Sonic Support server](' + SUPPORT_INVITE + ').\n\n' +
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n' +
      '## Claim Special Access\n' +
      'Unlock premium-only commands and customization for **3 weeks**. Claim it again after the current access expires.'
    )
    .setFooter({ text: BRAND + ' • 3-week access' });

  const noPrefix = new ButtonBuilder()
    .setCustomId('sonic_claim:no_prefix')
    .setLabel('Claim 3 weeks')
    .setStyle(ButtonStyle.Success);
  const noPrefixEmoji = getButtonEmoji('success', client);
  if (noPrefixEmoji) noPrefix.setEmoji(noPrefixEmoji);

  const special = new ButtonBuilder()
    .setCustomId('sonic_claim:special')
    .setLabel('Claim Special Access')
    .setStyle(ButtonStyle.Success);
  const specialEmoji = getButtonEmoji('owner', client);
  if (specialEmoji) special.setEmoji(specialEmoji);

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(noPrefix, special)] };
}

module.exports = async function publishAccessPanel(client) {
  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    console.warn('[ ACCESS PANEL ] Configured channel unavailable or not a text channel.');
    return;
  }

  const saved = getAccessPanel();
  const savedMessage = saved && saved.channel_id === CHANNEL_ID
    ? await channel.messages.fetch(saved.message_id).catch(() => null)
    : null;
  const recent = await channel.messages.fetch({ limit: 100 });
  const matching = [...recent.values()]
    .filter(message => message.author.id === client.user.id &&
      message.components.some(row => row.components.some(component =>
        component.customId === 'sonic_claim:no_prefix' || component.customId === 'sonic_claim:special')))
    .sort((a, b) => b.createdTimestamp - a.createdTimestamp);

  const existing = savedMessage || matching[0] || null;
  await Promise.all(matching.filter(message => message.id !== existing?.id)
    .map(message => message.delete().catch(() => null)));

  if (existing) {
    await existing.edit(buildPanel(client));
    saveAccessPanel(CHANNEL_ID, existing.id);
    console.log('[ ACCESS PANEL ] Updated existing claim panel.');
  } else {
    const sent = await channel.send(buildPanel(client));
    saveAccessPanel(CHANNEL_ID, sent.id);
    console.log('[ ACCESS PANEL ] Published claim panel.');
  }
};
