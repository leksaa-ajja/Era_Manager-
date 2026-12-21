const { hasPrefixAccess, getClaimAccess } = require('../sqlite');
const { MessageFlags } = require('discord.js');
const { buildVoiceSessionMismatch } = require('../utils/voiceSessionGuard');

const PREFIX = '?';
const PLAY_ALIASES = new Set(['p']);

function tokenize(input) {
    const tokens = [];
    const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let match;
    while ((match = pattern.exec(input)) !== null) {
        tokens.push(match[1] ?? match[2] ?? match[3]);
    }
    return tokens;
}

function resolveCommandName(name) {
    const normalized = String(name || '').toLowerCase();
    if (PLAY_ALIASES.has(normalized)) return 'play';
    return normalized;
}

function buildOptions(command, tokens, message) {
    const definitions = command.data.toJSON().options || [];
    if (command.data.name === 'set') {
        const values = new Map();
        const subcommand = String(tokens.shift() || '').toLowerCase();
        const raw = tokens[0] || '';
        const id = String(raw).match(/\\d{15,}/)?.[0];
        const channel = id ? message.guild.channels.cache.get(id) : null;
        if (subcommand === 'relocate' && channel) values.set('channel', channel);
        return {
            data: [...values.entries()].map(([name, value]) => ({ name, value })),
            getString: name => values.get(name) ?? null,
            getChannel: name => values.get(name) ?? null,
            getSubcommand: () => subcommand,
            getSubcommandGroup: () => null
        };
    }
    const values = new Map();
    let cursor = 0;

    for (let i = 0; i < definitions.length; i++) {
        const option = definitions[i];
        if (option.type === 1 || option.type === 2) continue;
        const remaining = tokens.slice(cursor);
        if (!remaining.length) continue;

        let raw;
        if (option.type === 3 && (i === definitions.length - 1 || definitions.slice(i + 1).every(x => x.required === false))) {
            raw = remaining.join(' ');
            cursor = tokens.length;
        } else {
            raw = tokens[cursor++];
        }
        if (raw === undefined) continue;

        if (option.type === 4 || option.type === 10) {
            const number = Number(raw);
            if (Number.isFinite(number)) values.set(option.name, number);
        } else if (option.type === 5) {
            values.set(option.name, ['true', 'yes', 'on', '1'].includes(String(raw).toLowerCase()));
        } else if (option.type === 6) {
            const id = String(raw).match(/\d{15,}/)?.[0];
            const user = id ? (message.client.users.cache.get(id) || message.mentions.users.get(id)) : null;
            if (user) values.set(option.name, user);
        } else if (option.type === 7) {
            const id = String(raw).match(/\d{15,}/)?.[0];
            const channel = id ? message.guild.channels.cache.get(id) : null;
            if (channel) values.set(option.name, channel);
        } else if (option.type === 8) {
            const id = String(raw).match(/\d{15,}/)?.[0];
            const role = id ? message.guild.roles.cache.get(id) : null;
            if (role) values.set(option.name, role);
        } else {
            values.set(option.name, raw);
        }
    }

    return {
        data: [...values.entries()].map(([name, value]) => ({ name, value })),
        getString: (name, required = false) => values.get(name) ?? null,
        getInteger: (name, required = false) => values.get(name) ?? null,
        getNumber: (name, required = false) => values.get(name) ?? null,
        getBoolean: (name, required = false) => values.get(name) ?? null,
        getUser: (name, required = false) => values.get(name) ?? null,
        getMember: (name, required = false) => {
            const user = values.get(name);
            return user ? message.guild.members.cache.get(user.id) || null : null;
        },
        getChannel: (name, required = false) => values.get(name) ?? null,
        getRole: (name, required = false) => values.get(name) ?? null,
        getMentionable: (name, required = false) => values.get(name) ?? null,
        getAttachment: (name, required = false) => values.get(name) ?? null,
        getSubcommand: () => { throw new Error('Subcommands are not supported through prefix messages yet.'); },
        getSubcommandGroup: () => null,
        getFocused: () => null
    };
}

function createMessageInteraction(client, message, command, args) {
    let response = null;
    const interaction = {
        client,
        guild: message.guild,
        guildId: message.guildId,
        channel: message.channel,
        channelId: message.channelId,
        user: message.author,
        member: message.member,
        memberPermissions: message.memberPermissions,
        guildLocale: message.guild.preferredLocale,
        locale: message.guild.preferredLocale,
        createdTimestamp: message.createdTimestamp,
        token: null,
        commandName: command.data.name,
        command,
        replied: false,
        deferred: false,
        isChatInputCommand: () => true,
        isRepliable: () => true,
        inGuild: () => Boolean(message.guild),
        isButton: () => false,
        isStringSelectMenu: () => false,
        isModalSubmit: () => false,
        options: buildOptions(command, args, message),
        deferReply: async () => { interaction.deferred = true; return interaction; },
        reply: async payload => {
            response = await message.channel.send(payload);
            interaction.replied = true;
            return response;
        },
        editReply: async payload => {
            if (response) return response.edit(payload);
            response = await message.channel.send(payload);
            interaction.replied = true;
            return response;
        },
        followUp: async payload => message.channel.send(payload),
        fetchReply: async () => response,
        deleteReply: async () => response?.delete().catch(() => {}),
        deferUpdate: async () => { interaction.deferred = true; return interaction; }
    };
    return interaction;
}

module.exports = async (client, message) => {
    try {
        if (!message?.guild || message.author?.bot || !message.content) return;

        let content = message.content.trim();
        const mentionPrefix = new RegExp('^<@!?'+client.user.id+'>\\s*');
        let usedPrefix = false;

        if (mentionPrefix.test(content)) {
            content = content.replace(mentionPrefix, '').trim();
            usedPrefix = true;

            if (!content) {
                const {
                    ActionRowBuilder, ButtonBuilder, ButtonStyle,
                    ContainerBuilder, MediaGalleryBuilder, AttachmentBuilder, MessageFlags
                } = require('discord.js');
                const fs = require('fs');
                const path = require('path');
                const { getEmoji, getButtonEmoji } = require('../UI/emojis/emoji');
                const config = require('../config');

                const inviteLink = 'https://discord.com/oauth2/authorize?client_id=' + client.user.id + '&permissions=5953445332643776&scope=bot%20applications.commands';
                const configuredSupport = String(config.SupportServer || '');
                const supportLink = /^https?:\/\//i.test(configuredSupport) ? configuredSupport : 'https://discord.gg/HFxkY3md6R';
                const icon = key => getEmoji(key, client) || '';

                const container = new ContainerBuilder()
                    .addTextDisplayComponents(text => text.setContent('## ' + icon('music') + ' Welcome to ! ꜱᴏɴɪᴄ 💤'))
                    .addSeparatorComponents(separator => separator)
                    .addTextDisplayComponents(text => text.setContent(
                        'Your music companion on Discord.\nHigh-quality music playback, smooth controls and a simple listening experience.'
                    ));

                const bannerPath = path.join(__dirname, '../banner.jpg');
                const files = [];
                if (fs.existsSync(bannerPath)) {
                    files.push(new AttachmentBuilder(bannerPath, { name: 'era-banner.jpg' }));
                    container
                        .addSeparatorComponents(separator => separator)
                        .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(item => item
                            .setURL('attachment://era-banner.jpg')
                            .setDescription('! ꜱᴏɴɪᴄ 💤 music bot banner')
                        ));
                }

                container
                    .addSeparatorComponents(separator => separator)
                    .addTextDisplayComponents(text => text.setContent(
                        '### ' + icon('play') + ' Quick Start\n' +
                        icon('play') + ' **Play Music:** /play\n' +
                        icon('help') + ' **Browse Commands:** /help\n' +
                        icon('tools') + ' **Fix Player:** /forcefix\n' +
                        icon('queue') + ' **View Queue:** /queue'
                    ))
                    .addSeparatorComponents(separator => separator)
                    .addTextDisplayComponents(text => text.setContent(
                        '### ' + icon('music') + ' Why ! ꜱᴏɴɪᴄ 💤?\n' +
                        icon('headphone') + ' High-quality music playback\n' +
                        icon('playlist') + ' Queue and playlist management\n' +
                        icon('settings') + ' Audio filters and playback controls\n' +
                        icon('uptime') + ' 24/7 playback support'
                    ));

                const inviteButton = new ButtonBuilder()
                    .setLabel('Invite ! ꜱᴏɴɪᴄ 💤')
                    .setStyle(ButtonStyle.Link)
                    .setURL(inviteLink);
                const inviteEmoji = getButtonEmoji('link', client);
                if (inviteEmoji) inviteButton.setEmoji(inviteEmoji);

                const supportButton = new ButtonBuilder()
                    .setLabel('Support Server')
                    .setStyle(ButtonStyle.Link)
                    .setURL(supportLink);
                const supportEmoji = getButtonEmoji('support', client);
                if (supportEmoji) supportButton.setEmoji(supportEmoji);

                container
                    .addSeparatorComponents(separator => separator)
                    .addActionRowComponents(new ActionRowBuilder().addComponents(inviteButton, supportButton));

                return message.reply({
                    components: [container],
                    files,
                    flags: MessageFlags.IsComponentsV2,
                    allowedMentions: { repliedUser: false }
                }).catch(error => {
                    console.error('[ MENTION ] Welcome response failed:', error);
                });
            }
        } else if (content.startsWith(PREFIX)) {
            content = content.slice(PREFIX.length).trim();
            usedPrefix = true;
        }

        const tokens = tokenize(content);
        if (!tokens.length) return;

        const commandName = resolveCommandName(tokens.shift());
        const command = client.commands.get(commandName);
        if (!command) return;

        if (!usedPrefix && !(await hasPrefixAccess(message.guildId, message.author.id)) && !getClaimAccess(message.author.id, 'no_prefix')) return;

        if (command.ownerOnly) {
            const owners = Array.isArray(client.config.ownerID) ? client.config.ownerID : [];
            if (!owners.includes(message.author.id)) return;
        } else {
            const requiredPermissions = command.permissions || '0x0000000000000800';
            if (!message.member?.permissions?.has(requiredPermissions)) {
                return message.reply('You do not have permission to use this command.').catch(() => {});
            }
        }

        const interaction = createMessageInteraction(client, message, command, tokenize(content).slice(1));
        const voiceMismatch = await buildVoiceSessionMismatch(client, interaction);
        if (voiceMismatch) return interaction.reply(voiceMismatch);
        await command.run(client, interaction);
    } catch (error) {
        console.error('[ PREFIX ] Command execution error:', error);
        message.reply('An error occurred while running that command.').catch(() => {});
    }
};
