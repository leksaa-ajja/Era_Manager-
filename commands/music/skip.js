const { SlashCommandBuilder } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { sendSuccessResponse, handleCommandError, safeDeferReply } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');

const data = new SlashCommandBuilder()
  .setName("skip")
  .setDescription("Skip the current song");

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
            const t = lang.music.skip;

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

            await player.stop();

            return await sendSuccessResponse(
                interaction,
                t.success.title + '\n\n' +
                t.success.message + '\n' +
                (player.queue.length > 0 ? t.success.nextSong : t.success.queueEmpty)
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
