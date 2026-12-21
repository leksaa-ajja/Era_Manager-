const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder().setName('uptime').setDescription('Show Sonic uptime information');

function duration(ms) {
  let seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400); seconds %= 86400;
  const hours = Math.floor(seconds / 3600); seconds %= 3600;
  const minutes = Math.floor(seconds / 60); seconds %= 60;
  return [days && days + 'd', hours && hours + 'h', minutes && minutes + 'm', seconds + 's'].filter(Boolean).join(' ');
}

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const uptime = Number(client.uptime) || 0;
      const started = Math.floor((Date.now() - uptime) / 1000);
      const card = buildPaleCard('Uptime Overview', [
        `${getEmoji('uptime', client) || '⏱️'} **Current Uptime**\n${duration(uptime)}`,
        `**Started**\n<t:${started}:F> • <t:${started}:R>`,
        `**Gateway Ping**\n${Math.max(0, Math.round(client.ws.ping))} ms`,
        'Sonic uptime snapshot • updates each time this command is used.'
      ]);
      return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
    } catch (error) { return handleCommandError(interaction, error, 'uptime'); }
  }
};
