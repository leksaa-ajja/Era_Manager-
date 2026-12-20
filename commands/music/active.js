const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { cardFromMessage, buildPaleCard, safeDeferReply, handleCommandError } = require('../../utils/responseHandler.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { requesters } = require('./play');

const data = new SlashCommandBuilder()
    .setName('active')
    .setDescription('Show the current music session');

function formatDuration(milliseconds) {
    const ms = Number(milliseconds || 0);
    if (!Number.isFinite(ms) || ms <= 0) return 'Unknown';
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours > 0
        ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0')
        : minutes + ':' + String(seconds).padStart(2, '0');
}

module.exports = {
    data,
    permissions: '0x0000000000000800',
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const player = client.riffy?.players?.get(interaction.guildId);
            const track = player && !player.destroyed ? player.current : null;

            if (!track?.info) {
                const inactiveCard = cardFromMessage(
                    '## No Active Music Session\n\n' +
                    'No active music player within current server environment. The music system is currently inactive in this server.\n\n' +
                    '**Tip:** Use the `/play` command to initiate your musical experience.',
                    'No Active Music Session'
                );
                return interaction.editReply({
                    components: [inactiveCard],
                    flags: MessageFlags.IsComponentsV2,
                    fetchReply: true
                });
            }

            const info = track.info;
            const title = String(info.title || 'Unknown Track').slice(0, 180);
            const author = String(info.author || 'Unknown Artist').slice(0, 180);
            const uri = /^https?:\/\//i.test(info.uri || '') ? info.uri : null;
            const linkedTitle = uri ? '[' + title.replace(/\]/g, '\\]') + '](' + uri + ')' : title;
            const requester = requesters.get(info.uri) || info.requester || 'Unknown';
            const duration = info.isStream ? 'LIVE' : formatDuration(info.length);
            const position = formatDuration(player.position || 0);
            const state = player.paused ? 'Paused' : 'Playing';
            const musicIcon = getEmoji('music') || '🎵';
            const timeIcon = getEmoji('uptime') || '⏱️';
            const userIcon = getEmoji('users') || '👤';

            const card = buildPaleCard('Active Music Session', [
                '### ' + musicIcon + ' Now Playing\n' +
                '**' + linkedTitle + '**\n' +
                'by **' + author + '**',
                '### Session Details\n' +
                '**Status:** ' + state + '\n' +
                '**Duration:** ' + duration + '\n' +
                '**Position:** ' + position + '\n' +
                '**Requested by:** ' + requester,
                '**Tip:** Use `/np` to view track progress or `/queue` to see upcoming songs.'
            ]);

            return interaction.editReply({
                components: [card],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true
            });
        } catch (error) {
            return handleCommandError(interaction, error, 'active');
        }
    }
};
