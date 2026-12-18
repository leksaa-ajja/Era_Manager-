const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { checkCurrentTrack } = require('../../utils/playerValidation.js');
const { handleCommandError, safeDeferReply, buildPaleCard, sanitizeTitle } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji } = require('../../UI/emojis/emoji');

const data = new SlashCommandBuilder()
  .setName("np")
  .setDescription("Displays the currently playing song with a progress bar");

function createProgressBar(current, total, length = 20) {
    const safeLength = Number.isFinite(length) ? Math.max(1, Math.floor(length)) : 20;
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
    const safeCurrent = Number.isFinite(current) ? Math.max(0, current) : 0;
    const progress = safeTotal > 0
        ? Math.min(safeLength, Math.max(0, Math.round((safeCurrent / safeTotal) * safeLength)))
        : 0;
    const emptyProgress = safeLength - progress;
    const formatClock = (seconds) => {
        const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
        const hours = Math.floor(safeSeconds / 3600);
        const minutes = Math.floor((safeSeconds % 3600) / 60);
        const remainder = safeSeconds % 60;
        return hours > 0
            ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
            : `${minutes}:${String(remainder).padStart(2, '0')}`;
    };

    return `\`${formatClock(safeCurrent)}\` ${'▓'.repeat(progress)}${'░'.repeat(emptyProgress)} \`${formatClock(safeTotal)}\``;
}

function getActiveRiffy(client) {
    const activeRiffy = getLavalinkManager()?.riffy || client.riffy;
    if (activeRiffy && client.riffy !== activeRiffy) client.riffy = activeRiffy;
    return activeRiffy;
}

module.exports = {
    data: data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const lang = await getLang(interaction.guildId);
            const t = lang.music.np;

            const player = getActiveRiffy(client)?.players?.get(interaction.guildId);
            const check = await checkVoiceChannel(interaction, player);
            
            if (!check.allowed) {
                const reply = await interaction.editReply({
                    ...check.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const trackCheck = await checkCurrentTrack(player, null, interaction.guildId);
            
            if (!trackCheck.valid) {
                const reply = await interaction.editReply({
                    ...trackCheck.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            const progressBar = createProgressBar(player.position / 1000, player.current.info.length / 1000);
            const card = buildPaleCard(
                `${getEmoji('music')} ${sanitizeTitle(t.title, 'Now Playing')}`,
                [
                    `### ${getEmoji('play')} Track\n` +
                    t.nowPlaying
                        .replace('{title}', player.current.info.title)
                        .replace('{uri}', player.current.info.uri) + '\n' +
                    `${getEmoji('users')} ` + t.by.replace('{author}', player.current.info.author),
                    `### ${getEmoji('uptime')} Progress\n${progressBar}`
                ]
            );

            const reply = await interaction.editReply({
                components: [card],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true
            });
            setTimeout(() => reply.delete().catch(() => {}), 3000);
            return reply;

        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { np: { errors: {} } } }));
            const t = lang.music?.np?.errors || {};
            
            return await handleCommandError(
                interaction,
                error,
                'np',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while fetching the current track.\nPlease try again later.')
            );
        }
    },
};
