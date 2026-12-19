const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { cleanupTrackMessages } = require('../../player');
const { setAutoplaySetting } = require('../../sqlite');
const { buildVoiceSessionMismatch } = require('../../utils/voiceSessionGuard');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('leave')
    .setDescription('Disconnect from the current voice channel');

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            // Fail closed before deferring or touching the player. A user in a
            // different (or no) voice channel must never disconnect this session.
            const voiceMismatch = await buildVoiceSessionMismatch(client, interaction);
            if (voiceMismatch) return interaction.reply(voiceMismatch);

            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const player = client.riffy?.players?.get(interaction.guildId);
            if (!player || player.destroyed) {
                const card = buildPaleCard('Not Connected', [
                    `${getEmoji('warning', client) || '⚠️'} I am not connected to a voice channel right now.`
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            await cleanupTrackMessages(client, player);
            player.queue?.clear?.();
            player.stop?.();
            await setAutoplaySetting(interaction.guildId, 'twentyfourseven', false).catch(() => null);
            player.destroy();

            const card = buildPaleCard('Voice Channel Disconnected', [
                `${getEmoji('success', client) || '✅'} The playback session has been concluded and I have disconnected from the voice channel. 24/7 mode has also been turned off. Ready to reconnect whenever you need music again.`
            ]);
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, 'leave');
        }
    }
};
