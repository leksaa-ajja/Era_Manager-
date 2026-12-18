const { SlashCommandBuilder } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { checkVoiceChannel } = require('../../utils/voiceChannelCheck.js');
const { sendErrorResponse, sendSuccessResponse, handleCommandError, safeDeferReply } = require('../../utils/responseHandler.js');
const { getLang } = require('../../utils/languageLoader');

const data = new SlashCommandBuilder()
  .setName("volume")
  .setDescription("Set the volume of the current song (0-200%)")
  .addIntegerOption(option =>
    option.setName("level")
      .setDescription("Volume level (0-200)")
      .setRequired(true)
      .setMinValue(0)
      .setMaxValue(200)
  );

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
            const t = lang.music.volume;

            const player = getActiveRiffy(client)?.players?.get(interaction.guildId);
            const volume = interaction.options.getInteger('level');

            if (!player || player.destroyed || !player.current) {
                return await sendErrorResponse(
                    interaction,
                    '## ❌ No Active Player\n\nStart a song with /play before changing the volume.'
                );
            }

            const check = await checkVoiceChannel(interaction, player);
            
            if (!check.allowed) {
                const reply = await interaction.editReply({
                    ...check.response,
                    fetchReply: true
                });
                setTimeout(() => reply.delete().catch(() => {}), 5000);
                return reply;
            }

            if (volume < 0 || volume > 200) {
                return await sendErrorResponse(
                    interaction,
                    t.invalid.title + '\n\n' +
                    t.invalid.message + '\n' +
                    t.invalid.note
                );
            }

            await player.setVolume(volume);

            let volumeLevel;
            if (volume === 0) volumeLevel = t.success.muted;
            else if (volume < 30) volumeLevel = t.success.low;
            else if (volume < 70) volumeLevel = t.success.medium;
            else volumeLevel = t.success.high;

            return await sendSuccessResponse(
                interaction,
                t.success.title + '\n\n' +
                t.success.message.replace('{volume}', volume) + '\n\n' +
                volumeLevel
            );

        } catch (error) {
            const lang = await getLang(interaction.guildId).catch(() => ({ music: { volume: { errors: {} } } }));
            const t = lang.music?.volume?.errors || {};
            
            return await handleCommandError(
                interaction,
                error,
                'volume',
                (t.title || '## ❌ Error') + '\n\n' + (t.message || 'An error occurred while setting the volume.\nPlease try again later.')
            );
        }
    }
};
