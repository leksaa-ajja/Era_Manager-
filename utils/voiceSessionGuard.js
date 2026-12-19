const { MessageFlags } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const { buildPaleCard } = require('./responseHandler');

// Every music command must pass the same voice-session check before execution.
const MUSIC_COMMANDS = new Set([
    'autoplay', 'clear', 'filters', 'forcefix', 'join', 'jump', 'leave',
    'move', 'np', 'pause', 'play', 'queue', 'remove', 'resume', 'search',
    'seek', 'shuffle', 'skip', 'stop', 'trackinfo', 'volume', 'voteskip'
]);

function buildVoiceSessionMismatch(client, interaction) {
    if (!interaction?.guildId) return null;

    const commandName = String(interaction.commandName || '').toLowerCase();
    if (!MUSIC_COMMANDS.has(commandName)) return null;

    const guild = interaction.guild;
    const player = client.riffy?.players?.get(interaction.guildId);

    // Discord's voice-state cache is the primary source. The member cache and
    // Riffy player are fallbacks for gateway/cache timing differences.
    const botUserId = client.user?.id;
    const botVoiceState = botUserId ? guild?.voiceStates?.cache?.get(botUserId) : null;
    const botMember = botUserId ? guild?.members?.cache?.get(botUserId) : guild?.members?.me;
    // Riffy owns the active playback session; prefer its channel over a
    // potentially stale Discord voice-state cache during gateway updates.
    const botVoiceChannelId =
        (player && !player.destroyed ? player.voiceChannel : null) ||
        botVoiceState?.channelId ||
        botMember?.voice?.channelId ||
        guild?.members?.me?.voice?.channelId ||
        null;

    // No active bot voice session means there is no mismatch to report.
    if (!botVoiceChannelId) return null;

    const userVoiceChannelId =
        interaction.member?.voice?.channelId ||
        guild?.voiceStates?.cache?.get(interaction.user?.id)?.channelId ||
        null;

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
