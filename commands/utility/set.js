const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { setRelocateSettings } = require('../../sqlite');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('set')
    .setDescription('Configure Sonic server settings')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
        .setName('relocate')
        .setDescription('Set the voice channel Sonic should return to')
        .addChannelOption(option => option
            .setName('channel')
            .setDescription('Preferred Relocate voice channel')
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
            .setRequired(true)));

module.exports = {
    data,
    permissions: PermissionFlagsBits.ManageGuild,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction, { flags: MessageFlags.Ephemeral });
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const action = interaction.options.getSubcommand();
            const success = getEmoji('success', client) || '✅';
            const warning = getEmoji('warning', client) || '⚠️';
            if (action !== 'relocate') {
                return interaction.editReply({
                    components: [buildPaleCard('Unknown Setting', [`${warning} This setting is not supported.`])],
                    flags: MessageFlags.IsComponentsV2
                });
            }
            const channel = interaction.options.getChannel('channel');
            if (!channel?.isVoiceBased?.()) {
                return interaction.editReply({
                    components: [buildPaleCard('Voice Channel Required', [`${warning} Please select a voice or stage channel.`])],
                    flags: MessageFlags.IsComponentsV2
                });
            }
            const botMember = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
            const permissions = channel.permissionsFor(botMember);
            if (!permissions?.has('Connect') || !permissions?.has('Speak')) {
                return interaction.editReply({
                    components: [buildPaleCard('Voice Permissions Required', [`${warning} Sonic needs Connect and Speak permissions in <#${channel.id}>.`])],
                    flags: MessageFlags.IsComponentsV2
                });
            }
            await setRelocateSettings(interaction.guildId, channel.id, interaction.channelId);
            return interaction.editReply({
                components: [buildPaleCard('Relocate Channel Updated', [
                    `${success} Preferred Relocate channel saved as <#${channel.id}>.`,
                    '',
                    `Use \`/relocate\`, \`?relocate\`, or \`@Sonic relocate\` to move Sonic there.`,
                    'When 24/7 mode is enabled, automatic reconnects will also prefer this channel. Your 24/7 setting remains enabled.'
                ])],
                flags: MessageFlags.IsComponentsV2
            });
        } catch (error) {
            return handleCommandError(interaction, error, 'set');
        }
    }
};
