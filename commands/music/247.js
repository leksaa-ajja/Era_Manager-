const { SlashCommandBuilder, ContainerBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { get247Settings, set247Settings } = require('../../sqlite');
const { safeDeferReply, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('247')
    .setDescription('Keep Sonic connected to the current voice channel')
    .addBooleanOption(option => option
        .setName('enable')
        .setDescription('Enable or disable 24/7 mode; omit to toggle')
        .setRequired(false));

function build247Card(title, body) {
    return new ContainerBuilder()
        .addTextDisplayComponents(text => text.setContent(`## ${title}`))
        .addSeparatorComponents(separator => separator)
        .addTextDisplayComponents(text => text.setContent(body));
}

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            // Slash replies are private like the reference screenshot. The prefix
            // adapter ignores defer options and sends the same card in the channel.
            const deferred = await safeDeferReply(interaction, {
                flags: MessageFlags.Ephemeral
            });
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const current = await get247Settings(interaction.guildId);
            const requested = interaction.options.getBoolean('enable');
            const enable = requested === null || requested === undefined ? !current : requested;
            const success = getEmoji('success', client) || '✅';
            const warning = getEmoji('warning', client) || '⚠️';

            if (!enable) {
                await set247Settings(interaction.guildId, { enabled: false });
                const card = build247Card(
                    '247 Mode Deactivated',
                    `${success} 24/7 mode has been deactivated successfully. Sonic will no longer automatically reconnect to the saved voice channel after a disconnect or restart.`
                );
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            const player = client.riffy?.players?.get(interaction.guildId);
            const channelId = player && !player.destroyed
                ? player.voiceChannel
                : interaction.guild?.members?.me?.voice?.channelId;
            if (!channelId) {
                const card = build247Card(
                    'Voice Channel Required',
                    `${warning} Join a voice channel and connect Sonic with /join or /play first. Then run /247 in that same server.`
                );
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            await set247Settings(interaction.guildId, {
                enabled: true,
                voiceChannelId: channelId,
                textChannelId: interaction.channelId
            });
            const card = build247Card(
                '247 Mode Enabled',
                `${success} 24/7 mode has been activated successfully. Sonic will stay connected to <#${channelId}> continuously, allowing instant playback anytime without reconnecting.`
            );
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, '247');
        }
    }
};
