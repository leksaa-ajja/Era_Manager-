const { MessageFlags } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const { buildPaleCard } = require('./responseHandler');

const EXEMPT_COMMANDS = new Set(['join', 'leave']);
const MUSIC_COMMANDS = new Set([
    'autoplay', 'clear', 'filters', 'forcefix', 'jump', 'move', 'np',
    'pause', 'play', 'queue', 'remove', 'resume', 'search', 'seek',
    'shuffle', 'skip', 'stop', 'trackinfo', 'volume', 'voteskip'
]);

function buildVoiceSessionMismatch(client, interaction) {
    if (!interaction?.guildId || EXEMPT_COMMANDS.has(interaction.commandName) || !MUSIC_COMMANDS.has(interaction.commandName)) return null;

    const player = client.riffy?.players?.get(interaction.guildId);
    const botVoiceChannelId = player?.voiceChannel;
    if (!player || player.destroyed || !botVoiceChannelId) return null;

    const userVoiceChannelId = interaction.member?.voice?.channelId || null;
    if (userVoiceChannelId === botVoiceChannelId) return null;

    const voiceEmoji = getEmoji('voice', client) || '🔈';
    const headphoneEmoji = getEmoji('headphone', client) || '🎧';
    const channel = interaction.guild?.channels?.cache?.get(botVoiceChannelId);
    const channelMention = channel ? `<#${botVoiceChannelId}>` : 'the voice channel where I am currently connected';

    const card = buildPaleCard('Voice Session Mismatch', [
        'This command requires both you and the bot to be in the same voice channel for proper functionality. This ensures audio synchronization and proper command execution.',
        `${voiceEmoji} For proper audio synchronization and command execution, we must be in the same voice channel. Join ${headphoneEmoji} ${channelMention} where I am currently connected.`
    ]);

    return {
        components: [card],
        flags: MessageFlags.IsComponentsV2 | (interaction.token ? MessageFlags.Ephemeral : 0)
    };
}

module.exports = { buildVoiceSessionMismatch };
