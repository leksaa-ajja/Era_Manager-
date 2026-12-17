const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ContainerBuilder
} = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');

const STYLES = {
    normal: value => value,
    bold: value => mapText(value, 'bold'),
    script: value => mapText(value, 'script'),
    monospace: value => mapText(value, 'monospace'),
    'double-struck': value => mapText(value, 'double')
};

const data = new SlashCommandBuilder()
    .setName('customize')
    .setDescription('Customize Era Manager’s nickname and preview name styles')
    .addSubcommand(subcommand =>
        subcommand
            .setName('nickname')
            .setDescription('Set Era Manager’s nickname in this server')
            .addStringOption(option =>
                option
                    .setName('name')
                    .setDescription('Nickname to display in this server (1–32 characters)')
                    .setRequired(true)
                    .setMaxLength(32))
            .addStringOption(option =>
                option
                    .setName('style')
                    .setDescription('Choose a nickname style')
                    .setRequired(false)
                    .addChoices(
                        { name: 'Normal', value: 'normal' },
                        { name: 'Bold', value: 'bold' },
                        { name: 'Script', value: 'script' },
                        { name: 'Monospace', value: 'monospace' },
                        { name: 'Double-Struck', value: 'double-struck' }
                    )))
    .addSubcommand(subcommand =>
        subcommand
            .setName('reset')
            .setDescription('Reset Era Manager’s server nickname'))
    .addSubcommand(subcommand =>
        subcommand
            .setName('preview')
            .setDescription('Preview a nickname style without applying it')
            .addStringOption(option =>
                option
                    .setName('name')
                    .setDescription('Name to preview')
                    .setRequired(true)
                    .setMaxLength(32))
            .addStringOption(option =>
                option
                    .setName('style')
                    .setDescription('Style to preview')
                    .setRequired(true)
                    .addChoices(
                        { name: 'Normal', value: 'normal' },
                        { name: 'Bold', value: 'bold' },
                        { name: 'Script', value: 'script' },
                        { name: 'Monospace', value: 'monospace' },
                        { name: 'Double-Struck', value: 'double-struck' }
                    )));

function mapText(value, style) {
    const ranges = {
        bold: [0x1D400, 0x1D41A],
        script: [0x1D4D0, 0x1D4EA],
        monospace: [0x1D670, 0x1D68A],
        double: [0x1D538, 0x1D552]
    };
    const [upper, lower] = ranges[style];
    const doubleUpper = [0x1D538, 0x1D539, 0x2102, 0x1D53B, 0x1D53C, 0x1D53D, 0x1D53E, 0x210D, 0x1D540, 0x1D541, 0x1D542, 0x1D543, 0x1D544, 0x2115, 0x1D546, 0x2119, 0x211A, 0x211D, 0x1D54A, 0x1D54B, 0x1D54C, 0x1D54D, 0x1D54E, 0x1D54F, 0x1D550, 0x2124];
    return Array.from(value, character => {
        const code = character.codePointAt(0);
        if (style === 'double' && code >= 65 && code <= 90) {
            return String.fromCodePoint(doubleUpper[code - 65]);
        }
        if (code >= 65 && code <= 90) return String.fromCodePoint(upper + code - 65);
        if (code >= 97 && code <= 122) return String.fromCodePoint(lower + code - 97);
        return character;
    }).join('');
}

function buildCard(title, sections) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(display => display.setContent(`## ${title}`));

    for (const section of sections) {
        container
            .addSeparatorComponents(separator => separator)
            .addTextDisplayComponents(display => display.setContent(section));
    }

    return container;
}

async function replyCard(interaction, title, sections, ephemeral = true) {
    const card = buildCard(title, sections);
    return interaction.reply({
        components: [card],
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0)
    });
}

module.exports = {
    data,
    permissions: PermissionFlagsBits.ManageNicknames,
    run: async (client, interaction) => {
        const subcommand = interaction.options.getSubcommand();
        const botMember = interaction.guild.members.me;

        if (subcommand === 'preview') {
            const name = interaction.options.getString('name', true).trim();
            const style = interaction.options.getString('style', true);
            const preview = STYLES[style](name);

            return replyCard(interaction, `${getEmoji('settings')} Customize Preview`, [
                `${getEmoji('member')} **Original**\n${name}`,
                `${getEmoji('success')} **Preview**\n${preview}`,
                'Preview only — your server nickname has not been changed.'
            ]);
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
            return replyCard(interaction, `${getEmoji('error')} Permission Required`, [
                'You need the **Manage Nicknames** permission to customize the bot nickname.'
            ]);
        }

        if (!botMember?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
            return replyCard(interaction, `${getEmoji('error')} Missing Bot Permission`, [
                'I need the **Change Nickname** permission to update my nickname in this server.'
            ]);
        }

        if (subcommand === 'reset') {
            await botMember.setNickname(null, `Nickname reset by ${interaction.user.tag}`);
            return replyCard(interaction, `${getEmoji('success')} Nickname Reset`, [
                'Era Manager’s server nickname has been reset to its account username.'
            ], false);
        }

        const rawName = interaction.options.getString('name', true).trim();
        const style = interaction.options.getString('style') || 'normal';
        if (!rawName) {
            return replyCard(interaction, `${getEmoji('error')} Invalid Nickname`, [
                'Please provide a nickname containing at least one visible character.'
            ]);
        }

        const nickname = STYLES[style](rawName).trim();
        if (!nickname || nickname.length > 32) {
            return replyCard(interaction, `${getEmoji('error')} Invalid Nickname`, [
                'The styled nickname must contain between 1 and 32 characters. Try a shorter name or another style.'
            ]);
        }

        await botMember.setNickname(nickname, `Nickname customized by ${interaction.user.tag}`);
        return replyCard(interaction, `${getEmoji('success')} Nickname Updated`, [
            `${getEmoji('member')} **New nickname**\n${nickname}`,
            `Style: **${style}**\nThis change applies only to this server.`
        ], false);
    }
};
