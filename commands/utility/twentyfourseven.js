const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { setAutoplaySetting, getAutoplaySettings } = require('../../mongodb.js');
const { handleCommandError, safeDeferReply, buildPaleCard } = require('../../utils/responseHandler.js');

const data = new SlashCommandBuilder()
  .setName('247')
  .setDescription('Toggle 24/7 mode (keep bot in voice channel)')
  .addBooleanOption(option =>
    option.setName('enable')
      .setDescription('Enable or disable 24/7 mode')
      .setRequired(false)
  );

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const requestedValue = interaction.options.getBoolean('enable');
            const currentSettings = await getAutoplaySettings(interaction.guildId);
            const enable = requestedValue === null || requestedValue === undefined
                ? currentSettings?.twentyfourseven !== true
                : requestedValue;
            const settingResult = await setAutoplaySetting(interaction.guildId, 'twentyfourseven', enable);
            const successEmoji = getEmoji('success', client) || '✅';
            const warningEmoji = getEmoji('warning', client) || '⚠️';

            const sections = enable
                ? [
                    `${successEmoji} 24/7 mode has been activated successfully. The bot will stay connected to the voice channel continuously, allowing instant playback anytime without reconnecting.`
                ]
                : [
                    `${successEmoji} 24/7 mode has been deactivated successfully. The bot will automatically disconnect from the voice channel during inactive periods to save resources.`
                ];

            if (!settingResult.persisted) {
                sections.push(`${warningEmoji} This setting is active only until the bot restarts because the database is unavailable.`);
            }

            const card = buildPaleCard(enable ? '247 Mode Enabled' : '247 Mode Deactivated', sections);
            return await interaction.editReply({
                components: [card],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true
            });
        } catch (error) {
            return handleCommandError(interaction, error, '247');
        }
    }
};
