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
  .setDescription('Show Sonic uptime and live system statistics');

const EMOJI_FALLBACKS = {
  uptime: '⏱️',
  ping: '📡',
  servers: '🌐',
  users: '👥',
  info: 'ℹ️',
  cloud: '☁️',
  success: '✅',
  settings: '⚙️',
  volume: '🧠'
};

function emoji(key, client) {
  return getEmoji(key, client) || EMOJI_FALLBACKS[key] || '•';
}

function formatDuration(ms) {
  let seconds = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;

  return [
    days ? `${days} day${days === 1 ? '' : 's'}` : null,
    hours ? `${hours} hour${hours === 1 ? '' : 's'}` : null,
    minutes ? `${minutes} minute${minutes === 1 ? '' : 's'}` : null,
    `${seconds} second${seconds === 1 ? '' : 's'}`
  ].filter(Boolean).join(', ');
}

function collectStats(client) {
  const uptime = Math.max(0, Number(client.uptime) || 0);
  const startedAt = Math.floor((Date.now() - uptime) / 1000);
  const guilds = client.guilds?.cache;
  const serverCount = guilds?.size || 0;
  const memberCount = guilds
    ? guilds.reduce((total, guild) => total + (Number(guild.memberCount) || 0), 0)
    : 0;

  return {
    uptime,
    startedAt,
    serverCount,
    memberCount,
    ping: Math.max(0, Math.round(Number(client.ws?.ping) || 0))
  };
}

function buildUptimeCard(client) {
  const stats = collectStats(client);
  const botName = client.user?.username || 'Sonic';
  const botTag = client.user?.tag || botName;
  const botId = client.user?.id || 'Unavailable';

  return buildPaleCard(`${emoji('uptime', client)} Sonic Uptime`, [
    [
      `**${botName} is online and operational.**`,
      'Here is the current live status of the bot.'
    ].join('\\n'),
    [
      `${emoji('success', client)} **System Status**`,
      '`ONLINE`'
    ].join('\\n'),
    [
      `${emoji('uptime', client)} **Bot Uptime**`,
      formatDuration(stats.uptime)
    ].join('\\n'),
    [
      `${emoji('info', client)} **Started At**`,
      `<t:${stats.startedAt}:F> • <t:${stats.startedAt}:R>`
    ].join('\\n'),
    [
      `${emoji('ping', client)} **Gateway Latency**`,
      `${stats.ping} ms`
    ].join('\\n'),
    [
      `${emoji('servers', client)} **Server Count**`,
      stats.serverCount.toLocaleString()
    ].join('\\n'),
    [
      `${emoji('users', client)} **Cached Members**`,
      stats.memberCount.toLocaleString()
    ].join('\\n'),
    [
      `${emoji('info', client)} **Bot Information**`,
      `Username: **${botTag}**`,
      `Bot ID: \`${botId}\``
    ].join('\\n'),
    'Use the **View Snapshot** menu below to open the detailed runtime snapshot.'
  ]);
}

function buildSnapshotCard(client) {
  const stats = collectStats(client);
  const memory = process.memoryUsage();
  const mb = value => `${(value / 1024 / 1024).toFixed(2)} MB`;
  const capturedAt = Math.floor(Date.now() / 1000);

  return buildPaleCard(`${emoji('info', client)} Sonic Runtime Snapshot`, [
    [
      '**Live process diagnostics**',
      `Snapshot captured <t:${capturedAt}:F> • <t:${capturedAt}:R>`
    ].join('\\n'),
    [
      `${emoji('uptime', client)} **Process Uptime**`,
      formatDuration(stats.uptime),
      `Started <t:${stats.startedAt}:F>`
    ].join('\\n'),
    [
      `${emoji('settings', client)} **Runtime Environment**`,
      `Node.js: \`${process.version}\``,
      `Platform: \`${process.platform}\` • Architecture: \`${process.arch}\``
    ].join('\\n'),
    [
      `${emoji('volume', client)} **Memory Usage**`,
      `RSS: **${mb(memory.rss)}**`,
      `Heap Used: **${mb(memory.heapUsed)}** / ${mb(memory.heapTotal)}`,
      `External: **${mb(memory.external)}**`
    ].join('\\n'),
    [
      `${emoji('ping', client)} **Discord Connection**`,
      `Gateway Latency: **${stats.ping} ms**`,
      `Servers: **${stats.serverCount.toLocaleString()}**`,
      `Cached Members: **${stats.memberCount.toLocaleString()}**`
    ].join('\\n')
  ]);
}

function buildSnapshotMenu(client, commandId) {
  const option = new StringSelectMenuOptionBuilder()
    .setLabel('View Snapshot')
    .setDescription('Open detailed uptime, runtime and memory statistics')
    .setValue('snapshot');

  const menuEmoji = getEmoji('uptime', client);
  if (menuEmoji) {
    try { option.setEmoji(menuEmoji); } catch (_) {}
  }

  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`sonic_uptime_snapshot:${commandId}`)
      .setPlaceholder('View Snapshot')
      .addOptions(option)
  );
}

module.exports = {
  data,
  run: async (client, interaction) => {
    try {
      await safeDeferReply(interaction);
      const customId = `sonic_uptime_snapshot:${interaction.id}`;
      const row = buildSnapshotMenu(client, interaction.id);

      const response = await interaction.editReply({
        components: [buildUptimeCard(client), row],
        flags: MessageFlags.IsComponentsV2,
        fetchReply: true
      });

      const collector = response.createMessageComponentCollector({
        time: 300000,
        filter: component => component.user.id === interaction.user.id &&
          component.customId === customId
      });

      collector.on('collect', async component => {
        if (component.values?.[0] !== 'snapshot') return;
        await component.update({
          components: [buildSnapshotCard(client), row],
          flags: MessageFlags.IsComponentsV2
        });
      });

      collector.on('end', () => {
        row.components[0].setDisabled(true);
        response.edit({
          components: [buildUptimeCard(client), row],
          flags: MessageFlags.IsComponentsV2
        }).catch(() => {});
      });

      return response;
    } catch (error) {
      return handleCommandError(interaction, error, 'uptime');
    }
  }
};
