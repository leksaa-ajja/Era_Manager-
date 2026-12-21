const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getAutoplaySettings, setAutoplaySetting } = require('../../sqlite');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('source')
    .setDescription('Set the server default music search source')
    .addStringOption(option => option
        .setName('platform')
        .setDescription('Choose the default music source')
        .setRequired(true)
        .addChoices(
            { name: 'YouTube', value: 'youtube' },
            { name: 'Spotify', value: 'spotify' }
        ));

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const platform = String(interaction.options.getString('platform') || '').toLowerCase();
            if (!['youtube', 'spotify'].includes(platform)) {
                const warning = getEmoji('warning', client) || '⚠️';
                return interaction.editReply({
                    components: [buildPaleCard('Invalid Source', [
                        `${warning} Choose one of the supported sources: ` + '`youtube` or `spotify`' + `.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }
            await setAutoplaySetting(interaction.guildId, 'defaultSource', platform);
            const success = getEmoji('success', client) || '✅';
            const icon = getEmoji('music', client) || '🎵';
            const settings = await getAutoplaySettings(interaction.guildId);
            const previous = settings.defaultSource && settings.defaultSource !== platform
                ? `Previous default: **${settings.defaultSource}**.`
                : 'This source will be used for new text searches.';
            return interaction.editReply({
                components: [buildPaleCard('Default Source Set', [
                    `${success} ${icon} Default music source is now **${platform === 'youtube' ? 'YouTube' : 'Spotify'}**.`,
                    previous,
                    'Direct YouTube and Spotify links continue to be recognized automatically.'
                ])],
                flags: MessageFlags.IsComponentsV2
            });
        } catch (error) {
            return handleCommandError(interaction, error, 'source');
        }
    }
};
