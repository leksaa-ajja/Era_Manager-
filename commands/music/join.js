const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');
const { getLang } = require('../../utils/languageLoader');

const data = new SlashCommandBuilder()
    .setName('join')
    .setDescription('Join your current voice channel');

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const channelId = interaction.member?.voice?.channelId;
            if (!channelId) {
                const card = buildPaleCard('Voice Channel Required', [
                    `${getEmoji('warning', client) || '⚠️'} Join a voice channel first, then use \`/join\`.`
                ]);
                if (interaction.deferred || interaction.replied) return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
                return interaction.reply({ components: [card], flags: MessageFlags.IsComponentsV2 | (interaction.token ? MessageFlags.Ephemeral : 0) });
            }

            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            let player = client.riffy?.players?.get(interaction.guildId);
            if (player && !player.destroyed && player.voiceChannel === channelId) {
                // Re-apply the idle VC status if the bot is already connected.
                client.statusManager?.onPlayerConnect(interaction.guildId, channelId).catch(error => {
                    console.warn('[ VOICE STATUS ] Could not apply idle status after /join:', error.message);
                });
                const card = buildPaleCard('Already Connected', [
                    `${getEmoji('success', client) || '✅'} I am already connected to <#${channelId}>. You can start playing music.`
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            if (player && !player.destroyed && player.voiceChannel !== channelId) {
                const card = buildPaleCard('Voice Session Mismatch', [
                    `I am currently active in <#${player.voiceChannel}>. Use \`/leave\` first before moving me to another voice channel, so the current session is not interrupted unexpectedly.`
                ]);
                return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
            }

            player = client.riffy.createConnection({
                guildId: interaction.guildId,
                voiceChannel: channelId,
                textChannel: interaction.channelId,
                deaf: true
            });

            // Set the default VC status after Discord confirms the bot's voice state.
            client.statusManager?.onPlayerConnect(interaction.guildId, channelId).catch(error => {
                console.warn('[ VOICE STATUS ] Could not apply idle status after /join:', error.message);
            });

            const card = buildPaleCard('Voice Synchronization Success', [
                `${getEmoji('success', client) || '✅'} Successfully connected to <#${channelId}>. The voice session is ready for music playback.`
            ]);
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, 'join');
        }
    }
};
