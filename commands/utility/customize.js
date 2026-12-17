const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ContainerBuilder
} = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');

const STYLE_CHOICES = [
    { name: 'Normal', value: 'normal' },
    { name: 'Sakura', value: 'sakura' },
    { name: 'Rounded', value: 'rounded' },
    { name: 'Bold', value: 'bold' },
    { name: 'Script', value: 'script' },
    { name: 'Monospace', value: 'monospace' },
    { name: 'Double-Struck', value: 'double-struck' }
];

const EFFECT_CHOICES = [
    { name: 'Solid', value: 'solid' },
    { name: 'Gradient', value: 'gradient' },
    { name: 'Neon', value: 'neon' },
    { name: 'Toon', value: 'toon' },
    { name: 'Pop', value: 'pop' },
    { name: 'Glow', value: 'glow' }
];

const THEME_CHOICES = [
    { name: 'Lavender', value: 'lavender' },
    { name: 'Ocean', value: 'ocean' },
    { name: 'Rose', value: 'rose' },
    { name: 'Emerald', value: 'emerald' },
    { name: 'Sunset', value: 'sunset' },
    { name: 'Midnight', value: 'midnight' }
];

const THEME_COLORS = {
    lavender: '#B9A1E8',
    ocean: '#3298C8',
    rose: '#E88FA8',
    emerald: '#36A879',
    sunset: '#F08A55',
    midnight: '#53617D'
};

const data = new SlashCommandBuilder()
    .setName('customize')
    .setDescription('Customize and preview Era Manager’s server nickname style')
    .addSubcommand(subcommand =>
        subcommand
            .setName('nickname')
            .setDescription('Apply a styled nickname for Era Manager in this server')
            .addStringOption(option => option.setName('name').setDescription('Nickname (1–32 characters)').setRequired(true).setMaxLength(32))
            .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES))
            .addStringOption(option => option.setName('effect').setDescription('Preview effect').addChoices(...EFFECT_CHOICES))
            .addStringOption(option => option.setName('theme').setDescription('Color palette').addChoices(...THEME_CHOICES))
            .addStringOption(option => option.setName('custom_color').setDescription('Custom hex color, e.g. #B9A1E8').setMaxLength(7)))
    .addSubcommand(subcommand =>
        subcommand
            .setName('preview')
            .setDescription('Preview the full name styling without applying it')
            .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32))
            .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES))
            .addStringOption(option => option.setName('effect').setDescription('Visual effect').addChoices(...EFFECT_CHOICES))
            .addStringOption(option => option.setName('theme').setDescription('Color palette').addChoices(...THEME_CHOICES))
            .addStringOption(option => option.setName('custom_color').setDescription('Custom hex color, e.g. #B9A1E8').setMaxLength(7))
            .addStringOption(option => option.setName('about_me').setDescription('Optional text to include in the preview').setMaxLength(190)))
    .addSubcommand(subcommand =>
        subcommand
            .setName('surprise')
            .setDescription('Generate a random style, effect and palette preview')
            .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32)))
    .addSubcommand(subcommand =>
        subcommand
            .setName('reset')
            .setDescription('Reset Era Manager’s nickname in this server'));

function mapText(value, style) {
    const upperMaps = {
        bold: Array.from({ length: 26 }, (_, i) => 0x1D400 + i),
        script: [0x1D49C,0x212C,0x1D49E,0x1D49F,0x2130,0x2131,0x1D4A2,0x210B,0x2110,0x1D4A5,0x1D4A6,0x2112,0x2133,0x1D4A9,0x1D4AA,0x1D4AB,0x1D4AC,0x211B,0x1D4AE,0x1D4AF,0x1D4B0,0x1D4B1,0x1D4B2,0x1D4B3,0x1D4B4,0x1D4B5],
        monospace: Array.from({ length: 26 }, (_, i) => 0x1D670 + i),
        'double-struck': [0x1D538,0x1D539,0x2102,0x1D53B,0x1D53C,0x1D53D,0x1D53E,0x210D,0x1D540,0x1D541,0x1D542,0x1D543,0x1D544,0x2115,0x1D546,0x2119,0x211A,0x211D,0x1D54A,0x1D54B,0x1D54C,0x1D54D,0x1D54E,0x1D54F,0x1D550,0x2124]
    };
    const lowerStart = { bold: 0x1D41A, script: 0x1D4B6, monospace: 0x1D68A, 'double-struck': 0x1D552 };
    if (style === 'normal') return value;
    return Array.from(value, char => {
        const code = char.codePointAt(0);
        if (style === 'sakura') return char === ' ' ? '　' : char;
        if (style === 'rounded') {
            if (code >= 65 && code <= 90) return String.fromCodePoint(0x1F130 + code - 65);
            if (code >= 97 && code <= 122) return String.fromCodePoint(0x24D0 + code - 97);
            return char;
        }
        if (code >= 65 && code <= 90) return String.fromCodePoint(upperMaps[style][code - 65]);
        if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart[style] + code - 97);
        return char;
    }).join('');
}

function buildCard(title, sections) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(display => display.setContent(`## ${title}`));
    for (const section of sections) {
        container.addSeparatorComponents(separator => separator)
            .addTextDisplayComponents(display => display.setContent(section));
    }
    return container;
}

function validColor(value) {
    return !value || /^#[0-9A-Fa-f]{6}$/.test(value);
}

async function replyCard(interaction, title, sections, ephemeral = true) {
    return interaction.reply({
        components: [buildCard(title, sections)],
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0)
    });
}

function getOptions(interaction) {
    const style = interaction.options.getString('style') || 'normal';
    const effect = interaction.options.getString('effect') || 'solid';
    const theme = interaction.options.getString('theme') || 'lavender';
    const customColor = interaction.options.getString('custom_color');
    return { style, effect, theme, color: customColor || THEME_COLORS[theme] };
}

module.exports = {
    data,
    run: async (client, interaction) => {
        const subcommand = interaction.options.getSubcommand();
        const botMember = interaction.guild?.members?.me;

        if (subcommand === 'reset') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
                return replyCard(interaction, `${getEmoji('error')} Permission Required`, ['You need **Manage Nicknames** to reset the bot nickname.']);
            }
            if (!botMember?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
                return replyCard(interaction, `${getEmoji('error')} Missing Permission`, ['I need **Change Nickname** permission in this server.']);
            }
            await botMember.setNickname(null, `Nickname reset by ${interaction.user.tag}`);
            return replyCard(interaction, `${getEmoji('success')} Profile Reset`, ['Era Manager’s server nickname has been reset.'], false);
        }

        const name = interaction.options.getString('name', true).trim();
        const surprise = subcommand === 'surprise';
        const selected = surprise ? {
            style: STYLE_CHOICES[Math.floor(Math.random() * STYLE_CHOICES.length)].value,
            effect: EFFECT_CHOICES[Math.floor(Math.random() * EFFECT_CHOICES.length)].value,
            theme: THEME_CHOICES[Math.floor(Math.random() * THEME_CHOICES.length)].value
        } : getOptions(interaction);
        selected.color = selected.color || THEME_COLORS[selected.theme];
        if (!validColor(selected.color)) {
            return replyCard(interaction, `${getEmoji('error')} Invalid Color`, ['Use a six-digit hex color such as **#B9A1E8**.']);
        }

        const styledName = mapText(name, selected.style);
        if (!styledName.trim() || styledName.length > 32) {
            return replyCard(interaction, `${getEmoji('error')} Nickname Too Long`, ['The styled nickname must fit Discord’s 32-character nickname limit. Please try a shorter name.']);
        }

        const aboutMe = subcommand === 'preview' ? interaction.options.getString('about_me') : null;
        const sections = [
            `${getEmoji('member')} **Name Preview**\n${styledName}`,
            `**Style:** ${selected.style}\n**Effect:** ${selected.effect}\n**Palette:** ${selected.theme}\n**Color:** ${selected.color}`,
            aboutMe ? `**About Me preview**\n${aboutMe}` : null,
            '**Avatar / Banner:** Discord does not provide a per-server bot avatar or banner setting through the standard bot API. This command cannot apply those profile changes.',
            '**About Me:** Shown here as a preview only; it cannot be saved per server through the standard bot API.'
        ].filter(Boolean);

        if (subcommand === 'preview' || surprise) {
            return replyCard(interaction, `${getEmoji('settings')} Customize Preview`, sections);
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
            return replyCard(interaction, `${getEmoji('error')} Permission Required`, ['You need **Manage Nicknames** to apply a bot nickname.']);
        }
        if (!botMember?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
            return replyCard(interaction, `${getEmoji('error')} Missing Permission`, ['I need **Change Nickname** permission in this server.']);
        }

        await botMember.setNickname(styledName, `Nickname customized by ${interaction.user.tag}`);
        return replyCard(interaction, `${getEmoji('success')} Nickname Applied`, [
            `${getEmoji('member')} **New nickname**\n${styledName}`,
            `**Style:** ${selected.style} • **Effect:** ${selected.effect}\n**Palette:** ${selected.theme} • **Color:** ${selected.color}`,
            'Only the nickname is applied to this server. Effects and colors are preview settings, not Discord nickname formatting.'
        ], false);
    }
};
