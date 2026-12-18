const { MessageFlags } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const { buildPaleCard } = require('./responseHandler');

// Keep this guard scoped to music commands only. Non-music commands must
// continue working even while the music player is active in another channel.
const MUSIC_COMMANDS = new Set([
    'autoplay', 'clear', 'filters', 'forcefix', 'join', 'jump', 'leave',
    'move', 'np', 'pause', 'play', 'queue', 'remove', 'resume', 'search',
    'seek', 'shuffle', 'skip', 'stop', 'trackinfo', 'volume', 'voteskip'
]);

const EXEMPT_COMMANDS = new Set(['join', 'leave']);

function buildVoiceSessionMismatch(client, interaction) {
    if (!interaction?.guildId) return null;

    const commandName = String(interaction.commandName || '').toLowerCase();
    if (!MUSIC_COMMANDS.has(commandName) || EXEMPT_COMMANDS.has(commandName)) return null;

    const guild = interaction.guild;
    const player = client.riffy?.players?.get(interaction.guildId);

    // Prefer Discord's live voice state. Riffy's cached voiceChannel can be
    // stale briefly during joins, moves, reconnects, or gateway updates.
    const liveBotChannelId = guild?.members?.me?.voice?.channelId || null;
    const playerChannelId = player && !player.destroyed ? player.voiceChannel : null;
    const botVoiceChannelId = liveBotChannelId || playerChannelId;

    // No active bot voice session means there is no session mismatch to show.
    if (!botVoiceChannelId) return null;

    const userVoiceChannelId = interaction.member?.voice?.channelId || null;
    if (userVoiceChannelId === botVoiceChannelId) return null;

    const voiceEmoji = getEmoji('voice', client) || '🔈';
    const headphoneEmoji = getEmoji('headphone', client) || '🎧';
    const channelMention = `<#${botVoiceChannelId}>`;

    const card = buildPaleCard('Voice Session Mismatch', [
        'This command requires both you and the bot to be in the same voice channel for proper functionality. This ensures audio synchronization and proper command execution.',
        `${voiceEmoji} For proper audio synchronization and command execution, we must be in the same voice channel. Join ${headphoneEmoji} ${channelMention} where I am currently located.`
    ]);

    return {
        components: [card],
        flags: MessageFlags.IsComponentsV2 | (interaction.token ? MessageFlags.Ephemeral : 0)
    };
}

module.exports = { buildVoiceSessionMismatch };
