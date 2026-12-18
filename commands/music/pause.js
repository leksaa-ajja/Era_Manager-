const { SlashCommandBuilder } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { sendSuccessResponse, handleCommandError, safeDeferReply } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');

const data = new SlashCommandBuilder()
  .setName("pause")
  .setDescription("Pause the current song");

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
            const t = lang.music.pause;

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

            // Validate player before pausing
            if (!player || player.destroyed) {
                return await handleCommandError(
                    interaction,
                    new Error('Player not available'),
                    'pause',
                    (t.errors?.title || '## ❌ Error') + '\n\n' + (t.errors?.message || 'Player is not available. Please start playing a song first.')
                );
            }

            // Check if already paused
            if (player.paused) {
                return await sendSuccessResponse(
                    interaction,
                    '## ⏸️ Already Paused\n\n' +
                    'The music is already paused.\n' +
                    'Use `/resume` to continue playback.'
                );
            }

            // Try to pause with error handling
            try {
                await player.pause(true);
            } catch (pauseError) {
                console.error(`[ PAUSE ] Error pausing player: ${pauseError.message}`);
                throw pauseError;
            }

            return await sendSuccessResponse(
                interaction,
                t.success.title + '\n\n' +
                t.success.message + '\n' +
                t.success.note
            );

        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { pause: { errors: {} } } }));
            const t = lang.music?.pause?.errors || {};
            
            return await handleCommandError(
                interaction,
                error,
                'pause',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while pausing the music.\nPlease try again later.')
            );
        }
    }
};
