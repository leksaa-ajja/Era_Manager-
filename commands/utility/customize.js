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
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const data = new SlashCommandBuilder()
    .setName('customize')
    .setDescription('Customize Era Manager’s profile separately in this server')
    .addSubcommand(subcommand => subcommand.setName('profile')
        .setDescription('Apply server-only avatar, banner, bio and nickname changes')
        .addStringOption(option => option.setName('nickname').setDescription('New server nickname (leave empty to keep current)').setMaxLength(32))
        .addStringOption(option => option.setName('style').setDescription('Nickname font style').addChoices(...STYLE_CHOICES))
        .addAttachmentOption(option => option.setName('avatar').setDescription('New avatar for this server only'))
        .addAttachmentOption(option => option.setName('banner').setDescription('New banner for this server only'))
        .addStringOption(option => option.setName('about_me').setDescription('Server-only profile bio (up to 190 characters)').setMaxLength(190)))
    .addSubcommand(subcommand => subcommand.setName('nickname')
        .setDescription('Apply a styled nickname for Era Manager in this server')
        .addStringOption(option => option.setName('name').setDescription('Nickname (1–32 characters)').setRequired(true).setMaxLength(32))
        .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES)))
    .addSubcommand(subcommand => subcommand.setName('preview')
        .setDescription('Preview name styling, effects, colors and bio')
        .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32))
        .addStringOption(option => option.setName('style').setDescription('Name style').addChoices(...STYLE_CHOICES))
        .addStringOption(option => option.setName('effect').setDescription('Visual preview effect').addChoices(...EFFECT_CHOICES))
        .addStringOption(option => option.setName('theme').setDescription('Color palette').addChoices(...THEME_CHOICES))
        .addStringOption(option => option.setName('custom_color').setDescription('Custom hex color, e.g. #B9A1E8').setMaxLength(7))
        .addStringOption(option => option.setName('about_me').setDescription('Bio shown in preview').setMaxLength(190)))
    .addSubcommand(subcommand => subcommand.setName('surprise')
        .setDescription('Generate a random profile-style preview')
        .addStringOption(option => option.setName('name').setDescription('Name to preview').setRequired(true).setMaxLength(32)))
    .addSubcommand(subcommand => subcommand.setName('avatar')
        .setDescription('View Era Manager’s avatar in this server'))
    .addSubcommand(subcommand => subcommand.setName('reset')
        .setDescription('Reset Era Manager’s server-only nickname, avatar, banner and bio'));

const UPPER_MAPS = {
    bold: Array.from({ length: 26 }, (_, i) => 0x1D400 + i),
    script: [0x1D49C,0x212C,0x1D49E,0x1D49F,0x2130,0x2131,0x1D4A2,0x210B,0x2110,0x1D4A5,0x1D4A6,0x2112,0x2133,0x1D4A9,0x1D4AA,0x1D4AB,0x1D4AC,0x211B,0x1D4AE,0x1D4AF,0x1D4B0,0x1D4B1,0x1D4B2,0x1D4B3,0x1D4B4,0x1D4B5],
    monospace: Array.from({ length: 26 }, (_, i) => 0x1D670 + i),
    'double-struck': [0x1D538,0x1D539,0x2102,0x1D53B,0x1D53C,0x1D53D,0x1D53E,0x210D,0x1D540,0x1D541,0x1D542,0x1D543,0x1D544,0x2115,0x1D546,0x2119,0x211A,0x211D,0x1D54A,0x1D54B,0x1D54C,0x1D54D,0x1D54E,0x1D54F,0x1D550,0x2124]
};
const LOWER_START = { bold: 0x1D41A, script: 0x1D4B6, monospace: 0x1D68A, 'double-struck': 0x1D552 };

function mapText(value, style = 'normal') {
    if (style === 'normal') return value;
    return Array.from(value, char => {
        const code = char.codePointAt(0);
        if (style === 'sakura') return char === ' ' ? '　' : char;
        if (style === 'rounded') {
            if (code >= 65 && code <= 90) return String.fromCodePoint(0x1F130 + code - 65);
            if (code >= 97 && code <= 122) return String.fromCodePoint(0x24D0 + code - 97);
            return char;
        }
        const upper = UPPER_MAPS[style];
        const lower = LOWER_START[style];
        if (!upper || !lower) return char;
        if (code >= 65 && code <= 90) return String.fromCodePoint(upper[code - 65]);
        if (code >= 97 && code <= 122) return String.fromCodePoint(lower + code - 97);
        return char;
    }).join('');
}

function buildCard(title, sections, includeImage = false) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(display => display.setContent(`## ${title}`));
    for (const section of sections.filter(Boolean)) {
        container.addSeparatorComponents(separator => separator)
            .addTextDisplayComponents(display => display.setContent(section));
    }
    if (includeImage) {
        const gallery = new MediaGalleryBuilder().addItems(item => item.setURL('attachment://era-customize-preview.png'));
        container.addSeparatorComponents(separator => separator).addMediaGalleryComponents(gallery);
    }
    return container;
}

function validColor(value) {
    return /^#[0-9A-Fa-f]{6}$/.test(value);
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
    const background = ctx.createLinearGradient(0, 0, 1200, 420);
    background.addColorStop(0, '#171923');
    background.addColorStop(1, '#25283a');
    ctx.fillStyle = background;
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
    ctx.fillText('ERA MANAGER  /  SERVER PROFILE PREVIEW', 112, 112);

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
    ctx.fillText(aboutMe || 'Your server profile description preview', 114, 294, 960);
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
    if (options.files?.length) payload.files = options.files;
    if (interaction.deferred || interaction.replied) {
        payload.flags = MessageFlags.IsComponentsV2;
        return interaction.editReply(payload);
    }
    return interaction.reply(payload);
}

async function requireManageNicknames(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
        await replyCard(interaction, `${getEmoji('error')} Permission Required`, ['You need **Manage Nicknames** permission to manage Era Manager’s server profile.']);
        return false;
    }
    return true;
}

async function attachmentToDataUri(attachment, label) {
    if (!attachment) return null;
    if (attachment.size > MAX_IMAGE_BYTES) throw new Error(`${label} must be smaller than 8 MB.`);
    const url = new URL(attachment.url);
    if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname)) {
        throw new Error(`${label} must be a Discord attachment.`);
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download the selected ${label.toLowerCase()} image.`);
    const responseMime = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
    const attachmentMime = (attachment.contentType || '').split(';')[0].toLowerCase();
    const mime = ALLOWED_IMAGE_TYPES.has(responseMime) ? responseMime : attachmentMime;
    if (!ALLOWED_IMAGE_TYPES.has(mime)) {
        throw new Error(`${label} must be PNG, JPG, WEBP or GIF.`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
        throw new Error(`${label} must be smaller than 8 MB.`);
    }
    return `data:${mime};base64,${buffer.toString('base64')}`;
}

function apiErrorMessage(error) {
    const code = error?.code;
    if (code === 50013 || error?.status === 403) return 'Discord refused the profile update. Check that the bot is allowed to edit its own server nickname/profile.';
    if (code === 50035 || error?.status === 400) return 'Discord rejected one of the profile fields or image files. Check the image format and bio/nickname length.';
    return error?.message || 'An unexpected Discord API error occurred.';
}

module.exports = {
    data,
    run: async (client, interaction) => {
        if (!interaction.inGuild() || !interaction.guildId) {
            return replyCard(interaction, `${getEmoji('error')} Server Only`, ['This command can only be used inside a server.']);
        }

        const subcommand = interaction.options.getSubcommand();
        const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);

        if (subcommand === 'avatar') {
            const avatarUrl = me?.displayAvatarURL({ extension: 'png', size: 1024 });
            if (!avatarUrl) return replyCard(interaction, `${getEmoji('error')} Avatar Unavailable`, ['I could not load my avatar for this server.']);
            const gallery = new MediaGalleryBuilder().addItems(item => item.setURL(avatarUrl));
            const container = new ContainerBuilder()
                .addTextDisplayComponents(display => display.setContent(`## ${getEmoji('member')} Era Manager • Server Avatar`))
                .addSeparatorComponents(separator => separator)
                .addMediaGalleryComponents(gallery)
                .addTextDisplayComponents(display => display.setContent(me.avatar ? 'This is Era Manager’s server-specific avatar.' : 'No server-specific avatar is set; Discord is displaying the global avatar as a fallback.'));
            return interaction.reply({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
        }

        if (subcommand === 'reset') {
            if (!await requireManageNicknames(interaction)) return;
            try {
                await client.rest.patch(`/guilds/${interaction.guildId}/members/@me`, {
                    body: { nick: null, avatar: null, banner: null, bio: null },
                    reason: `Server profile reset by ${interaction.user.tag}`
                });
                return replyCard(interaction, `${getEmoji('success')} Server Profile Reset`, [
                    'Era Manager’s **nickname, avatar, banner and About Me** have been reset in this server.',
                    'Your settings in every other server and the global bot profile remain unchanged.'
                ], { ephemeral: false });
            } catch (error) {
                return replyCard(interaction, `${getEmoji('error')} Reset Failed`, [apiErrorMessage(error)]);
            }
        }

        if (subcommand === 'profile') {
            if (!await requireManageNicknames(interaction)) return;
            const nickname = interaction.options.getString('nickname');
            const style = interaction.options.getString('style') || 'normal';
            const avatar = interaction.options.getAttachment('avatar');
            const banner = interaction.options.getAttachment('banner');
            const aboutMe = interaction.options.getString('about_me');
            if (nickname === null && !avatar && !banner && aboutMe === null) {
                return replyCard(interaction, `${getEmoji('warning')} Nothing To Apply`, ['Provide at least one field: nickname, avatar, banner or About Me.']);
            }
            const body = {};
            if (nickname !== null) {
                const styledNickname = mapText(nickname.trim(), style);
                if (!styledNickname || styledNickname.length > 32) {
                    return replyCard(interaction, `${getEmoji('warning')} Invalid Nickname`, ['The styled nickname must contain 1–32 characters. Try a shorter name.']);
                }
                if (!me?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
                    return replyCard(interaction, `${getEmoji('error')} Missing Permission`, ['I need **Change Nickname** permission in this server to update my nickname.']);
                }
                body.nick = styledNickname;
            }
            if (aboutMe !== null) body.bio = aboutMe;
            try {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                if (avatar) body.avatar = await attachmentToDataUri(avatar, 'Avatar');
                if (banner) body.banner = await attachmentToDataUri(banner, 'Banner');
                await client.rest.patch(`/guilds/${interaction.guildId}/members/@me`, {
                    body,
                    reason: `Server profile customized by ${interaction.user.tag}`
                });
                const applied = [];
                if (body.nick !== undefined) applied.push(`${getEmoji('member')} **Nickname:** ${body.nick}`);
                if (avatar) applied.push(`${getEmoji('success')} **Server avatar:** updated`);
                if (banner) applied.push(`${getEmoji('success')} **Server banner:** updated`);
                if (aboutMe !== null) applied.push(`${getEmoji('info')} **About Me:** updated`);
                return replyCard(interaction, `${getEmoji('success')} Server Profile Updated`, [
                    ...applied,
                    'These changes apply **only in this server**. The global bot profile and its profile in other servers are not changed.'
                ]);
            } catch (error) {
                return replyCard(interaction, `${getEmoji('error')} Profile Update Failed`, [apiErrorMessage(error)]);
            }
        }

        if (subcommand === 'nickname') {
            if (!await requireManageNicknames(interaction)) return;
            const name = interaction.options.getString('name', true).trim();
            const style = interaction.options.getString('style') || 'normal';
            const styledName = mapText(name, style);
            if (!styledName || styledName.length > 32) {
                return replyCard(interaction, `${getEmoji('warning')} Invalid Nickname`, ['The styled nickname must contain 1–32 characters.']);
            }
            if (!me?.permissions?.has(PermissionFlagsBits.ChangeNickname)) {
                return replyCard(interaction, `${getEmoji('error')} Missing Permission`, ['I need **Change Nickname** permission in this server.']);
            }
            try {
                await client.rest.patch(`/guilds/${interaction.guildId}/members/@me`, {
                    body: { nick: styledName },
                    reason: `Server nickname customized by ${interaction.user.tag}`
                });
                return replyCard(interaction, `${getEmoji('success')} Server Nickname Applied`, [
                    `${getEmoji('member')} **New nickname:** ${styledName}`,
                    'Only this server’s nickname was changed.'
                ], { ephemeral: false });
            } catch (error) {
                return replyCard(interaction, `${getEmoji('error')} Nickname Update Failed`, [apiErrorMessage(error)]);
            }
        }

        const name = interaction.options.getString('name', true).trim();
        if (!name) return replyCard(interaction, `${getEmoji('warning')} Name Required`, ['Please enter a name to preview.']);
        const surprise = subcommand === 'surprise';
        const selected = surprise ? {
            style: STYLE_CHOICES[Math.floor(Math.random() * STYLE_CHOICES.length)].value,
            effect: EFFECT_CHOICES[Math.floor(Math.random() * EFFECT_CHOICES.length)].value,
            theme: THEME_CHOICES[Math.floor(Math.random() * THEME_CHOICES.length)].value
        } : getOptions(interaction);
        if (!validColor(selected.color)) {
            return replyCard(interaction, `${getEmoji('error')} Invalid Color`, ['Use a six-digit hex color such as **#B9A1E8**.']);
        }
        const styledName = mapText(name, selected.style);
        const aboutMe = subcommand === 'preview' ? interaction.options.getString('about_me') : null;
        const file = makePreviewImage(name, aboutMe, selected);
        return replyCard(interaction, `${getEmoji('settings')} Customize Preview`, [
            `${getEmoji('member')} **Server profile name preview**\n${styledName}`,
            `**Style:** ${selected.style}\n**Effect:** ${selected.effect}\n**Palette:** ${selected.theme}\n**Color:** ${selected.color}`,
            aboutMe ? `${getEmoji('info')} **About Me preview**\n${aboutMe}` : null,
            `${getEmoji('warning')} Effects and palette colors are visual previews only. Discord’s bot profile endpoint supports server-specific nickname, avatar, banner and bio; it does not expose these preview effects as editable profile fields.`
        ], { image: true, files: [file] });
    }
};
