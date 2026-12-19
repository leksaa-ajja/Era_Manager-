const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { cleanupTrackMessages } = require('../../player');
const { get247Settings } = require('../../sqlite');
const { ensure247Connection } = require('../../utils/247Voice');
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
            const alwaysOn = await get247Settings(interaction.guildId);
            if (!player || player.destroyed) {
                if (alwaysOn) {
                    await ensure247Connection(client, interaction.guildId, { force: true });
                    const restoredCard = buildPaleCard('24/7 Voice Session Restored', [
                        `${getEmoji('success', client) || '✅'} 24/7 mode is ON, so Sonic is reconnecting to <#${alwaysOn.twentyfoursevenChannelId}>.`
                    ]);
                    return interaction.editReply({ components: [restoredCard], flags: MessageFlags.IsComponentsV2 });
                }
                const card = buildPaleCard('Not Connected', [
                    `${getEmoji('warning', client) || '⚠️'} I am not connected to a voice channel right now.`
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }
            await cleanupTrackMessages(client, player);
            player.queue?.clear?.();
            player.stop?.();

            if (alwaysOn) {
                await ensure247Connection(client, interaction.guildId, { force: true });
                const card = buildPaleCard('24/7 Voice Session Preserved', [
                    `${getEmoji('success', client) || '✅'} 24/7 mode is ON, so Sonic has rejoined <#${alwaysOn.twentyfoursevenChannelId}> instead of disconnecting.` ,
                    'Use /247 OFF first if you want /leave to disconnect Sonic permanently.'
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            await player.destroy();
            const card = buildPaleCard('Voice Channel Disconnected', [
                `${getEmoji('success', client) || '✅'} The playback session has been concluded and Sonic has disconnected from the voice channel.`
            ]);
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, 'leave');
        }
    }
};
