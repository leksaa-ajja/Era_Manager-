const {
  SlashCommandBuilder,
  MessageFlags,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder
} = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
  .setName('uptime')
  .setDescription('Show Sonic uptime information');

function duration(ms) {
  let seconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(seconds / 86400); seconds %= 86400;
  const hours = Math.floor(seconds / 3600); seconds %= 3600;
  const minutes = Math.floor(seconds / 60); seconds %= 60;
  return [
    days && days + 'd',
    hours && hours + 'h',
    minutes && minutes + 'm',
    seconds + 's'
  ].filter(Boolean).join(' ');
}

function emoji(key, client, fallback) {
  return getEmoji(key, client) || fallback;
}

function uptimeCard(client) {
  const uptime = Math.max(0, Number(client.uptime) || 0);
  const started = Math.floor((Date.now() - uptime) / 1000);
  return buildPaleCard('Uptime Overview', [
    `${emoji('uptime', client, '⏱️')} **Current Uptime**\\n${duration(uptime)}`,
    `${emoji('calendar', client, '🗓️')} **Started**\\n<t:${started}:F> • <t:${started}:R>`,
    `${emoji('ping', client, '📡')} **Gateway Ping**\\n${Math.max(0, Math.round(client.ws?.ping ?? 0))} ms`,
    'Select **View Snapshot** below to inspect Sonic\'s live runtime details.'
  ]);
}

function snapshotCard(client) {
  const uptime = Math.max(0, Number(client.uptime) || 0);
  const started = Math.floor((Date.now() - uptime) / 1000);
  const memory = process.memoryUsage();
  const toMB = bytes => (bytes / 1024 / 1024).toFixed(1) + ' MB';
  const guildCount = client.guilds?.cache?.size ?? 0;
  const userCount = client.guilds?.cache?.reduce((total, guild) => total + (guild.memberCount || 0), 0) ?? 0;
  const ping = Math.max(0, Math.round(client.ws?.ping ?? 0));

  return buildPaleCard('Uptime Snapshot', [
    `${emoji('uptime', client, '⏱️')} **Process Uptime**\\n${duration(uptime)}`,
    `${emoji('calendar', client, '🗓️')} **Process Started**\\n<t:${started}:F> • <t:${started}:R>`,
    `${emoji('ping', client, '📡')} **Gateway Latency**\\n${ping} ms`,
    `${emoji('server', client, '🖥️')} **Runtime**\\nNode.js ${process.version} • ${process.platform} • ${process.arch}`,
    `${emoji('memory', client, '🧠')} **Memory Usage**\\nRSS: ${toMB(memory.rss)} • Heap: ${toMB(memory.heapUsed)} / ${toMB(memory.heapTotal)}`,
    `${emoji('server', client, '🌐')} **Discord Network**\\nServers: ${guildCount.toLocaleString()} • Cached Members: ${userCount.toLocaleString()}`,
    `Snapshot captured <t:${Math.floor(Date.now() / 1000)}:R>.`
  ]);
}

function snapshotMenu(client, interactionId) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`sonic_uptime_snapshot:${interactionId}`)
      .setPlaceholder('View Snapshot')
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel('View Snapshot')
          .setDescription('Show live runtime, memory and Discord statistics')
          .setValue('snapshot')
          .setEmoji(getEmoji('uptime', client) || '⏱️')
      )
  );
}

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const row = snapshotMenu(client, interaction.id);
      const response = await interaction.editReply({
        components: [uptimeCard(client), row],
        flags: MessageFlags.IsComponentsV2,
        fetchReply: true
      });

      const collector = response.createMessageComponentCollector({
        time: 120000,
        filter: i => i.user.id === interaction.user.id &&
          i.customId === `sonic_uptime_snapshot:${interaction.id}`
      });

      collector.on('collect', async componentInteraction => {
        if (componentInteraction.values?.[0] !== 'snapshot') return;
        await componentInteraction.update({
          components: [snapshotCard(client), row],
          flags: MessageFlags.IsComponentsV2
        });
      });

      collector.on('end', () => {
        row.components[0].setDisabled(true);
        response.edit({ components: [uptimeCard(client), row], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
      });

      return response;
    } catch (error) {
      return handleCommandError(interaction, error, 'uptime');
    }
  }
};
