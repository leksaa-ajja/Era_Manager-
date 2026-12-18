const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { setAutoplaySetting, getAutoplaySettings } = require('../../mongodb.js');
const { handleCommandError, safeDeferReply, buildPaleCard } = require('../../utils/responseHandler.js');

const data = new SlashCommandBuilder()
  .setName('autoplay')
  .setDescription('Toggle autoplay for the server')
  .addBooleanOption(option =>
    option.setName('enable')
      .setDescription('Enable or disable autoplay; omit to toggle')
      .setRequired(false)
  );

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            // Match /247: no argument toggles the saved state; explicit true/false is respected.
            const requestedValue = interaction.options.getBoolean('enable');
            const currentSettings = await getAutoplaySettings(interaction.guildId);
            const enable = requestedValue === null || requestedValue === undefined
                ? currentSettings?.autoplay !== true
                : requestedValue;

            const settingResult = await setAutoplaySetting(interaction.guildId, 'autoplay', enable);
            const successEmoji = getEmoji('success', client) || '✅';
            const warningEmoji = getEmoji('warning', client) || '⚠️';

            const body = enable
                ? `${successEmoji} Autoplay is activated successfully — once your queue finishes, the player will automatically add recommended tracks so your listening session never stops.`
                : `${successEmoji} Autoplay is deactivated successfully. Playback will halt after the queued songs finish, giving you control to manually add the next selection.`;
            const tip = enable
                ? 'Tip: Keep adding songs or toggle autoplay again to pause the recommendation stream after a few songs.'
                : 'Tip: Enable autoplay to keep the music flowing with related tracks after your queue ends.';

            const sections = [body, tip];
            if (!settingResult.persisted) {
                sections.push(`${warningEmoji} This setting is active only until the bot restarts because the database is unavailable.`);
            }

            const card = buildPaleCard('Autoplay Toggled', sections);
            return await interaction.editReply({
                components: [card],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true
            });
        } catch (error) {
            return handleCommandError(interaction, error, 'autoplay');
        }
    }
};
