const { SlashCommandBuilder, ContainerBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, MessageFlags } = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, stripLeadingIcons } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('support')
    .setDescription('Get the Sonic support server link');

function createSupportButton(url) {
    const button = new ButtonBuilder()
        .setLabel('Join Support Server')
        .setStyle(ButtonStyle.Link)
        .setURL(url);

    const emoji = getButtonEmoji('support');
    if (emoji) button.setEmoji(emoji);

    return button;
}

function buildSupportCard(client, supportServerLink) {
    const supportEmoji = getEmoji('support');
    const infoEmoji = getEmoji('info');

    const container = new ContainerBuilder()
        .addTextDisplayComponents(text =>
            text.setContent(`## ${supportEmoji} Support Server`)
        )
        .addSeparatorComponents(separator => separator)
        .addTextDisplayComponents(text =>
            text.setContent(
                `**Need help with Sonic 💤?**\n\nJoin our official support server for setup help, bug reports, feature requests, and direct assistance from the team.\n\nGet help, report issues, and stay updated with Sonic 💤.`
            )
        )
        .addSeparatorComponents(separator => separator)
        .addTextDisplayComponents(text =>
            text.setContent(`${infoEmoji} **Sonic 💤**`)
        )
        .addSeparatorComponents(separator => separator)
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(createSupportButton(supportServerLink))
        );

    return container;
}

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const config = require('../../config.js');
            const supportServerLink = config.SupportServer || 'https://discord.gg/HFxkY3md6R';

            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const card = buildSupportCard(client, supportServerLink);
            return interaction.editReply({
                components: [card],
                flags: MessageFlags.IsComponentsV2,
            });
        } catch (error) {
            console.error('[ SUPPORT ] Failed to build support card:', error);

            const fallback = 'Unable to load the support link right now. Please try again later.';
            try {
                if (interaction.deferred || interaction.replied) {
                    return interaction.editReply({
                        content: fallback,
                        components: [],
                        flags: MessageFlags.Ephemeral,
                    });
                }
                return interaction.reply({ content: fallback, flags: MessageFlags.Ephemeral });
            } catch {
                return;
            }
        }
    },
};
