const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { get247Settings, set247Settings } = require('../../sqlite');
const { buildPaleCard, safeDeferReply, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('247')
    .setDescription('Keep Sonic connected to the current voice channel')
    .addBooleanOption(option => option
        .setName('enable')
        .setDescription('Enable or disable 24/7 mode; omit to toggle')
        .setRequired(false));

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const current = await get247Settings(interaction.guildId);
            const requested = interaction.options.getBoolean('enable');
            const enable = requested === null || requested === undefined ? !current : requested;
            const success = getEmoji('success', client) || '✅';
            const warning = getEmoji('warning', client) || '⚠️';

            if (!enable) {
                await set247Settings(interaction.guildId, { enabled: false });
                const card = buildPaleCard('247 Mode Disabled', [
                    `${success} 24/7 mode has been disabled successfully. Sonic will no longer automatically reconnect to the saved voice channel after a disconnect or restart.`,
                    'Use /247 to enable it again whenever you want.'
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            const player = client.riffy?.players?.get(interaction.guildId);
            const channelId = player && !player.destroyed
                ? player.voiceChannel
                : interaction.guild?.members?.me?.voice?.channelId;
            if (!channelId) {
                const card = buildPaleCard('Voice Channel Required', [
                    `${warning} Join a voice channel and connect Sonic with /join or /play first. Then run /247 ON in that same server.`,
                    '24/7 mode saves the exact voice channel Sonic is currently connected to.'
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            await set247Settings(interaction.guildId, {
                enabled: true,
                voiceChannelId: channelId,
                textChannelId: interaction.channelId
            });
            const card = buildPaleCard('247 Mode Enabled', [
                `${success} 24/7 mode has been activated successfully. Sonic will stay connected to <#${channelId}> continuously, allowing instant playback anytime without reconnecting.`,
                'Your voice channel is saved in SQLite. Sonic will automatically rejoin it after /leave or a bot restart until you turn 247 mode OFF.'
            ]);
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, '247');
        }
    }
};
