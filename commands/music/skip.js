const { SlashCommandBuilder } = require('discord.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { handleCommandError, safeDeferReply, buildPaleCard } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');
const { getEmoji } = require('../../UI/emojis/emoji');

const data = new SlashCommandBuilder()
  .setName("skip")
  .setDescription("Skip the current song");

module.exports = {
    data: data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const lang = await getLang(interaction.guildId);
            const t = lang.music.skip;

            const player = client.riffy.players.get(interaction.guildId);
            const check = await checkVoiceChannel(interaction, player);
            
            if (!check.allowed) {
                const reply = await interaction.editReply({
                    ...check.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return r            const nextTrack = player.queue[0] || null;
            return interaction.editReply({
                components: [buildPaleCard('Track Advancement Confirmed', [
                    `${getEmoji('success', client) || '✅'} The current track has been skipped.`,
                    nextTrack
                        ? `${getEmoji('play', client) || '▶️'} Up next: **[${nextTrack.info.title}](${nextTrack.info.uri})**`
                        : `${getEmoji('queue', client) || '🎵'} The queue is now empty.`
                ])],
                flags: require('discord.js').MessageFlags.IsComponentsV2
            });s.nextSong : t.success.queueEmpty)
            );

        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { skip: { errors: {} } } }));
            const t = lang.music?.skip?.errors || {};
            
            return await handleCommandError(
                interaction,
                error,
                'skip',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while skipping the song.\nPlease try again later.')
            );
        }
    }
};
