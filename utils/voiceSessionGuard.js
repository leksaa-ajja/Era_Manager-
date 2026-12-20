const { MessageFlags } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const { buildPaleCard } = require('./responseHandler');

// Every music command must pass the same voice-session check before execution.
const MUSIC_COMMANDS = new Set([
    '247', 'autoplay', 'clear', 'filters', 'forcefix', 'join', 'jump', 'leave',
    'move', 'np', 'pause', 'play', 'queue', 'remove', 'resume', 'search',
    'seek', 'shuffle', 'skip', 'stop', 'trackinfo', 'volume', 'voteskip'
]);

async function buildVoiceSessionMismatch(client, interaction, options = {}) {
    if (!interaction?.guildId) return null;

    const commandName = String(interaction.commandName || '').toLowerCase();
    // Relocate must remain usable when the bot has been moved away from its saved 24/7 channel.
    if (commandName === 'relocate') return null;
    if (!options.force && !MUSIC_COMMANDS.has(commandName)) return null;

    const guild = interaction.guild;
    const player = client.riffy?.players?.get(interaction.guildId);

    // Discord's voice-state cache is the primary source. The member cache and
    // Riffy player are fallbacks for gateway/cache timing differences.
    const botUserId = client.user?.id;
    let botVoiceState = botUserId ? guild?.voiceStates?.cache?.get(botUserId) : null;
    let botMember = botUserId ? guild?.members?.cache?.get(botUserId) : guild?.members?.me;
    // Refresh missing/stale gateway state before allowing a music action.
    if (botUserId && guild?.voiceStates?.fetch) {
        try { botVoiceState = await guild.voiceStates.fetch(botUserId); } catch {}
    }
    if (!botMember && botUserId && guild?.members?.fetch) {
        try { botMember = await guild.members.fetch(botUserId); } catch {}
    }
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

    let userVoiceState = guild?.voiceStates?.cache?.get(interaction.user?.id) || null;
    let userVoiceStateRefreshed = false;
    if (guild?.voiceStates?.fetch && interaction.user?.id) {
        try {
            userVoiceState = await guild.voiceStates.fetch(interaction.user.id);
            userVoiceStateRefreshed = true;
        } catch {}
    }
    // A freshly fetched null channel means the user is not connected. Do not
    // let an older interaction-member cache override that authoritative result.
    let userVoiceChannelId = userVoiceStateRefreshed
        ? (userVoiceState?.channelId || null)
        : (interaction.member?.voice?.channelId || userVoiceState?.channelId || null);
    // If the interaction member payload was partial, fetch the member as a
    // final fallback so being outside voice can never bypass the guard.
    if (!userVoiceChannelId && guild?.members?.fetch && interaction.user?.id) {
        try {
            const freshMember = await guild.members.fetch(interaction.user.id);
            userVoiceChannelId = freshMember?.voice?.channelId || null;
        } catch {}
    }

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
