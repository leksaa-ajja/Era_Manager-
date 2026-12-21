const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { handleCommandError, safeDeferReply, buildPaleCard } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji } = require('../../UI/emojis/emoji');

const data = new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Skip the current song');

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const lang = await getLang(interaction.guildId);
            const player = client.riffy?.players?.get(interaction.guildId);
            const check = await checkVoiceChannel(interaction, player);

            if (!check.allowed) {
                const reply = await interaction.editReply({
                    ...check.response,
                    fetchReply: true
                });
                if (reply?.delete) setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            if (!player || player.destroyed || (!player.current && !player.playing)) {
                const message = lang?.music?.skip?.errors?.noTrack
                    || 'There is no track currently playing to skip.';
                return interaction.editReply({
                    components: [buildPaleCard('Nothing to Skip', [
                        `${getEmoji('info', client) || 'ℹ️'} ${message}`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            const nextTrack = player.queue?.[0] || null;
            await player.stop();

            return interaction.editReply({
                components: [buildPaleCard('Track Advancement Confirmed', [
                    `${getEmoji('success', client) || '✅'} The current track has been skipped.`,
                    nextTrack
                        ? `${getEmoji('play', client) || '▶️'} Up next: **[${nextTrack.info?.title || 'Unknown track'}](${nextTrack.info?.uri || ''})**`
                        : `${getEmoji('queue', client) || '🎵'} The queue is now empty.`
                ])],
                flags: MessageFlags.IsComponentsV2
            });
        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { skip: { errors: {} } } }));
            const t = lang.music?.skip?.errors || {};
            return handleCommandError(
                interaction,
                error,
                'skip',
                (t.title || '## ❌ Error') + '\n\n' +
                (t.message || 'An error occurred while skipping the song.\nPlease try again later.')
            );
        }
    }
};
