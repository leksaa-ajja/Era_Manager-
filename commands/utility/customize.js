const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ContainerBuilder,
    MediaGalleryBuilder,
    AttachmentBuilder
} = require('discord.js');
const { createCanvas } = require('@napi-rs/canvas');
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
    .setDescription('Customize and preview Era Manager’s server profile')
    .addSubcommand(subcommand => subcommand.setName('nickname')
        .setDescription('Apply a styled nickname for Era Manager in this server')
        .addStringOption(option => option.setName('name').setDescription('Nickname (1–32 characters)').setRequired(true).setMaxLength(32))
        .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES))
        .addStringOption(option => option.setName('effect').setDescription('Visual effect for the preview').addChoices(...EFFECT_CHOICES))
        .addStringOption(option => option.setName('theme').setDescription('Color palette').addChoices(...THEME_CHOICES))
        .addStringOption(option => option.setName('custom_color').setDescription('Custom hex color, e.g. #B9A1E8').setMaxLength(7)))
    .addSubcommand(subcommand => subcommand.setName('preview')
        .setDescription('Create a visual preview without applying changes')
        .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32))
        .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES))
        .addStringOption(option => option.setName('effect').setDescription('Visual effect').addChoices(...EFFECT_CHOICES))
        .addStringOption(option => option.setName('theme').setDescription('Color palette').addChoices(...THEME_CHOICES))
        .addStringOption(option => option.setName('custom_color').setDescription('Custom hex color, e.g. #B9A1E8').setMaxLength(7))
        .addStringOption(option => option.setName('about_me').setDescription('Text shown in the preview only').setMaxLength(190)))
    .addSubcommand(subcommand => subcommand.setName('surprise')
        .setDescription('Generate a random style and color preview')
        .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32)))
    .addSubcommand(subcommand => subcommand.setName('avatar')
        .setDescription('View Era Manager’s current bot avatar'))
    .addSubcommand(subcommand => subcommand.setName('reset')
        .setDescription('Reset Era Manager’s nickname in this server'));

const UPPER_MAPS = {
    bold: Array.from({ length: 26 }, (_, i) => 0x1D400 + i),
    script: [0x1D49C,0x212C,0x1D49E,0x1D49F,0x2130,0x2131,0x1D4A2,0x210B,0x2110,0x1D4A5,0x1D4A6,0x2112,0x2133,0x1D4A9,0x1D4AA,0x1D4AB,0x1D4AC,0x211B,0x1D4AE,0x1D4AF,0x1D4B0,0x1D4B1,0x1D4B2,0x1D4B3,0x1D4B4,0x1D4B5],
    monospace: Array.from({ length: 26 }, (_, i) => 0x1D670 + i),
    'double-struck': [0x1D538,0x1D539,0x2102,0x1D53B,0x1D53C,0x1D53D,0x1D53E,0x210D,0x1D540,0x1D541,0x1D542,0x1D543,0x1D544,0x2115,0x1D546,0x2119,0x211A,0x211D,0x1D54A,0x1D54B,0x1D54C,0x1D54D,0x1D54E,0x1D54F,0x1D550,0x2124]
};
const LOWER_START = { bold: 0x1D41A, script: 0x1D4B6, monospace: 0x1D68A, 'double-struck': 0x1D552 };

function mapText(value, style) {
    if (style === 'normal') return value;
    return Array.from(value, char => {
        const code = char.codePointAt(0);
        if (style === 'sakura') return char === ' ' ? '　' : char;
        if (style === 'rounded') {
            if (code >= 65 && code <= 90) return String.fromCodePoint(0x1F130 + code - 65);
            if (code >= 97 && code <= 122) return String.fromCodePoint(0x24D0 + code - 97);
            return char;
        }
        if (code >= 65 && code <= 90) return String.fromCodePoint(UPPER_MAPS[style][code - 65]);
        if (code >= 97 && code <= 122) return String.fromCodePoint(LOWER_START[style] + code - 97);
        return char;
    }).join('');
}

function buildCard(title, sections, includeImage = false) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(display => display.setContent(`## ${title}`));
    for (const section of sections) {
        container.addSeparatorComponents(separator => separator)
            .addTextDisplayComponents(display => display.setContent(section));
    }
    if (includeImage) {
        const gallery = new MediaGalleryBuilder().addItems(item =>
            item.setURL('attachment://era-customize-preview.png')
        );
        container.addSeparatorComponents(separator => separator)
            .addMediaGalleryComponents(gallery);
    }
    return container;
}

function validColor(value) {
    return !value || /^#[0-9A-Fa-f]{6}$/.test(value);
}

function getOptions(interaction) {
    const style = interaction.options.getString('style') || 'normal';
    const effect = interaction.options.getString('effect') || 'solid';
    const theme = interaction.options.getString('theme') || 'lavender';
    const customColor = interaction.options.getString('custom_color');
    return { style, effect, theme, color: customColor || THEME_COLORS[theme] };
}

function makePreviewImage(name, aboutMe, options) {
    const canvas = createCanvas(1200, 420);
    const ctx = canvas.getContext('2d');
    const color = options.color;
    const gradient = ctx.createLinearGradient(0, 0, 1200, 420);
    gradient.addColorStop(0, '#171923');
    gradient.addColorStop(1, '#25283a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1200, 420);

    ctx.fillStyle = color + '22';
    ctx.beginPath();
    ctx.arc(1080, 40, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(72, 72, 8, 276);
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#aeb4c5';
    ctx.font = '600 24px sans-serif';
    ctx.fillText('ERA MANAGER  /  PROFILE PREVIEW', 112, 112);

    const displayName = mapText(name, options.style);
    let fontSize = 76;
    ctx.font = `700 ${fontSize}px sans-serif`;
    while (ctx.measureText(displayName).width > 970 && fontSize > 34) {
        fontSize -= 2;
        ctx.font = `700 ${fontSize}px sans-serif`;
    }

    if (options.effect === 'neon' || options.effect === 'glow') {
        ctx.shadowColor = color;
        ctx.shadowBlur = options.effect === 'neon' ? 28 : 42;
    }
    if (options.effect === 'gradient') {
        const textGradient = ctx.createLinearGradient(112, 0, 1050, 0);
        textGradient.addColorStop(0, color);
        textGradient.addColorStop(1, '#ffffff');
        ctx.fillStyle = textGradient;
    } else {
        ctx.fillStyle = color;
    }
    if (options.effect === 'toon') {
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#11131b';
        ctx.strokeText(displayName, 112, 230);
    }
    if (options.effect === 'pop') {
        ctx.shadowColor = '#000000';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 7;
        ctx.shadowOffsetY = 7;
    }
    ctx.fillText(displayName, 112, 230);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    ctx.fillStyle = '#d9dce7';
    ctx.font = '28px sans-serif';
    ctx.fillText(aboutMe || 'Your profile description preview', 114, 294, 960);
    ctx.fillStyle = '#8e95a9';
    ctx.font = '20px sans-serif';
    ctx.fillText(`STYLE  ${options.style.toUpperCase()}     •     EFFECT  ${options.effect.toUpperCase()}     •     COLOR  ${color}`, 112, 356);
    return new AttachmentBuilder(canvas.toBuffer('image/png'), { name: 'era-customize-preview.png' });
}

async function replyCard(interaction, title, sections, options = {}) {
    const payload = {
        components: [buildCard(title, sections, Boolean(options.image))],
        flags: MessageFlags.IsComponentsV2 | (options.ephemeral === false ? 0 : MessageFlags.Ephemeral)
    };
    if (options.file) payload.files = [options.file];
    return interaction.reply(payload);
}

async function checkNicknamePermissions(interaction, botMember) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
        await replyCard(interaction, `${getEmoji('error')} Permission Required`, ['You need **Manage Nicknames** to change the bot nickname.']);
        return false;
    }
    if (!botMember?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
        await replyCard(interaction, `${getEmoji('error')} Missing Permission`, ['I need **Change Nickname** permission in this server.']);
        return false;
    }
    return true;
}

module.exports = {
    data,
    run: async (client, interaction) => {
        const subcommand = interaction.options.getSubcommand();
        const botMember = interaction.guild?.members?.me;

        if (subcommand === 'avatar') {
            const avatarUrl = client.user.displayAvatarURL({ extension: 'png', size: 1024 });
            const gallery = new MediaGalleryBuilder().addItems(item => item.setURL(avatarUrl));
            const container = new ContainerBuilder()
                .addTextDisplayComponents(display => display.setContent(`## ${getEmoji('member')} Era Manager Avatar`))
                .addSeparatorComponents(separator => separator)
                .addMediaGalleryComponents(gallery);
            return interaction.reply({
                components: [container],
                flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
            });
        }

        if (subcommand === 'reset') {
            if (!await checkNicknamePermissions(interaction, botMember)) return;
            await botMember.setNickname(null, `Nickname reset by ${interaction.user.tag}`);
            return replyCard(interaction, `${getEmoji('success')} Profile Reset`, ['Era Manager’s server nickname has been reset.'], { ephemeral: false });
        }

        const name = interaction.options.getString('name', true).trim();
        if (!name) {
            return replyCard(interaction, `${getEmoji('warning')} Name Required`, ['Please enter a name to preview or apply.']);
        }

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
            return replyCard(interaction, `${getEmoji('warning')} Nickname Too Long`, ['The styled nickname must fit Discord’s 32-character nickname limit. Try a shorter name.']);
        }

        const aboutMe = subcommand === 'preview' ? interaction.options.getString('about_me') : null;
        const sections = [
            `${getEmoji('member')} **Name Preview**\n${styledName}`,
            `**Style:** ${selected.style}\n**Effect:** ${selected.effect}\n**Palette:** ${selected.theme || 'Custom'}\n**Color:** ${selected.color}`,
            aboutMe ? `${getEmoji('info')} **About Me preview**\n${aboutMe}` : null,
            `${getEmoji('warning')} **Profile API limits**\nAvatar and banner cannot be changed per server through Discord’s standard bot API. About Me is preview-only and cannot be saved per server.`
        ].filter(Boolean);

        if (subcommand === 'preview' || surprise) {
            const file = makePreviewImage(name, aboutMe, selected);
            return replyCard(interaction, `${getEmoji('settings')} Customize Preview`, sections, { image: true, file });
        }

        if (!await checkNicknamePermissions(interaction, botMember)) return;
        await botMember.setNickname(styledName, `Nickname customized by ${interaction.user.tag}`);
        const file = makePreviewImage(name, null, selected);
        return replyCard(interaction, `${getEmoji('success')} Nickname Applied`, [
            `${getEmoji('member')} **New nickname**\n${styledName}`,
            `**Style:** ${selected.style} • **Effect:** ${selected.effect}\n**Palette:** ${selected.theme || 'Custom'} • **Color:** ${selected.color}`,
            'Only the nickname is applied to this server. Effects and colors are shown in the attached profile preview; Discord does not apply those visual effects to nickname text.'
        ], { image: true, file, ephemeral: false });
    }
};
