const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags } = require('discord.js');
const { getLavalinkManager } = require('../../lavalink.js');
const { buildPaleCard, safeDeferReply, handleCommandError } = require('../../utils/responseHandler.js');

const REGIONS = [
    { label: 'Automatic (recommended)', value: 'automatic' },
    { label: 'Brazil', value: 'brazil' }, { label: 'Hong Kong', value: 'hongkong' },
    { label: 'India', value: 'india' }, { label: 'Japan', value: 'japan' },
    { label: 'Rotterdam', value: 'rotterdam' }, { label: 'Singapore', value: 'singapore' },
    { label: 'South Africa', value: 'southafrica' }, { label: 'Sydney', value: 'sydney' },
    { label: 'US Central', value: 'us-central' }, { label: 'US East', value: 'us-east' },
    { label: 'US South', value: 'us-south' }, { label: 'US West', value: 'us-west' }
];
const data = new SlashCommandBuilder().setName('forcefix').setDescription('Open the audio troubleshooter to fix voice connection issues');

function makePanel() {
    const change = new ButtonBuilder().setCustomId('forcefix:region').setLabel('Change Region').setStyle(ButtonStyle.Primary);
    const recreate = new ButtonBuilder().setCustomId('forcefix:recreate').setLabel('Recreate Player').setStyle(ButtonStyle.Success);
    return [
        buildPaleCard('🔧 Audio Troubleshooter', [
            'Having audio issues? Use the options below to quickly fix common problems.',
            '**Switch Voice Region**\nOptimize connection quality by changing your voice server region.',
            '**Recreate Player**\nRestart the audio connection while preserving your current track, queue and playback settings.',
            'This panel is private to you and expires in 3 minutes.'
        ]),
        new ActionRowBuilder().addComponents(change, recreate)
    ];
}
function getActiveRiffy(client) {
    const activeRiffy = getLavalinkManager()?.riffy || client.riffy;
    if (activeRiffy && client.riffy !== activeRiffy) client.riffy = activeRiffy;
    return activeRiffy;
}

function getPlayer(client, guildId) {
    const player = getActiveRiffy(client)?.players?.get(guildId);
    return player && !player.destroyed ? player : null;
}
async function waitForConnection(player, timeoutMs = 12000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const voiceReady = player?.connection?.isReady;
        if (player?.connected && voiceReady !== false && !player.destroyed) return true;
        if (!player || player.destroyed) return false;
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    return false;
}
async function recreatePlayer(client, guildId) {
    const oldPlayer = getPlayer(client, guildId);
    if (!oldPlayer) throw new Error('There is no active music player. Start a song first.');
    const voiceChannel = oldPlayer.voiceChannel;
    const textChannel = oldPlayer.textChannel;
    if (!voiceChannel || !textChannel) throw new Error('The current player is missing its voice or text channel.');
    const current = oldPlayer.current || null;
    const queued = Array.isArray(oldPlayer.queue) ? [...oldPlayer.queue] : [...(oldPlayer.queue || [])];
    const volume = Number.isFinite(oldPlayer.volume) ? oldPlayer.volume : 100;
    const loop = oldPlayer.loop || 'none';
    const wasPaused = Boolean(oldPlayer.paused);
    // A stopped player can still retain a current track; do not mistake that
    // stale current reference for active playback. Paused playback must resume
    // first and then be paused again after the new connection is ready.
    const shouldResume = Boolean(oldPlayer.playing || wasPaused);
    // Verify Lavalink is available BEFORE destroying the working player.
    // If the node is unavailable, leave the current player untouched.
    const nodeManager = getLavalinkManager();
    if (!nodeManager) throw new Error('The Lavalink manager is not initialized. The current player was left untouched.');
    await nodeManager.ensureNodeAvailable();

    const { cleanupTrackMessages } = require('../../player.js');
    await cleanupTrackMessages(client, oldPlayer).catch(() => {});
    await Promise.resolve(oldPlayer.destroy());
    await new Promise(resolve => setTimeout(resolve, 700));
    const activeRiffy = getActiveRiffy(client);
    if (!activeRiffy || typeof activeRiffy.createConnection !== 'function') {
        throw new Error('The active Lavalink player manager is unavailable. Please retry after the connection recovers.');
    }
    const newPlayer = activeRiffy.createConnection({ guildId, voiceChannel, textChannel, deaf: true });
    if (!await waitForConnection(newPlayer)) {
        try { await Promise.resolve(newPlayer.destroy()); } catch (_) {}
        throw new Error('The voice connection did not recover. Please try again in a moment.');
    }
    if (current) newPlayer.queue.add(current);
    for (const track of queued) newPlayer.queue.add(track);
    if (typeof newPlayer.setVolume === 'function') await newPlayer.setVolume(volume);
    if (typeof newPlayer.setLoop === 'function') await Promise.resolve(newPlayer.setLoop(loop));
    if (shouldResume && newPlayer.queue.length > 0) {
        await newPlayer.play();
        if (wasPaused) {
            await new Promise(resolve => setTimeout(resolve, 600));
            await newPlayer.pause(true);
        }
    }
    return { restored: (current ? 1 : 0) + queued.length };
}

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction, { flags: MessageFlags.Ephemeral });
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            if (!interaction.member?.voice?.channelId) {
                return interaction.editReply({ components: [buildPaleCard('🔊 Join a Voice Channel', ['Join a voice channel first, then run /forcefix again.'])], flags: MessageFlags.IsComponentsV2 });
            }
            const player = getPlayer(client, interaction.guildId);
            if (player && player.voiceChannel !== interaction.member.voice.channelId) {
                return interaction.editReply({ components: [buildPaleCard('🔒 Wrong Voice Channel', ['Join the same voice channel as ! ꜱᴏɴɪᴄ 💤 to use the audio troubleshooter.'])], flags: MessageFlags.IsComponentsV2 });
            }
            return interaction.editReply({ components: makePanel(), flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, 'forcefix');
        }
    },
    handleComponent: async (client, interaction) => {
        const action = interaction.customId.split(':')[1];
        const member = interaction.member?.voice ? interaction.member : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        const memberVoiceId = member?.voice?.channelId;
        const player = getPlayer(client, interaction.guildId);
        if (!memberVoiceId) return interaction.reply({ content: 'Join the bot voice channel first.', flags: MessageFlags.Ephemeral }).catch(() => {});
        if (player && player.voiceChannel !== memberVoiceId) return interaction.reply({ content: 'You must be in the same voice channel as ! ꜱᴏɴɪᴄ 💤.', flags: MessageFlags.Ephemeral }).catch(() => {});

        if (action === 'region') {
            const channel = interaction.guild.channels.cache.get(memberVoiceId);
            if (!channel?.permissionsFor(interaction.guild.members.me)?.has('ManageChannels')) {
                return interaction.reply({ content: 'I need Manage Channels permission to change this voice region.', flags: MessageFlags.Ephemeral }).catch(() => {});
            }
            const menu = new StringSelectMenuBuilder().setCustomId('forcefix:region_select').setPlaceholder('Select one voice region').addOptions(REGIONS.map(region => ({
                label: region.label, value: region.value, default: region.value === 'automatic'
            })));
            return interaction.reply({ content: '**Pick a Voice Region**\nChoose Automatic for Discord to select the best region.', components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
        }
        if (action === 'region_select' && interaction.isStringSelectMenu()) {
            const channel = interaction.guild.channels.cache.get(memberVoiceId);
            if (!channel?.permissionsFor(interaction.guild.members.me)?.has('ManageChannels')) {
                return interaction.update({ content: 'I need Manage Channels permission to change this voice region.', components: [] }).catch(() => {});
            }
            const selected = interaction.values[0];
            const rtcRegion = selected === 'automatic' ? null : selected;
            await channel.edit({ rtcRegion, reason: 'Voice region changed through ! ꜱᴏɴɪᴄ 💤 forcefix' });
            const label = REGIONS.find(region => region.value === selected)?.label || selected;
            return interaction.update({ content: '✅ Voice region changed to **' + label + '**.', components: [] });
        }
        if (action === 'recreate') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const result = await recreatePlayer(client, interaction.guildId);
                return interaction.editReply({ components: [buildPaleCard('✅ Player Recreated', [
                    'The audio connection was restarted and the current playback state was restored.',
                    'Restored **' + result.restored + '** track(s), volume and loop setting.',
                    'If the issue continues, try changing the voice region.'
                ])], flags: MessageFlags.IsComponentsV2 });
            } catch (error) {
                return interaction.editReply({ components: [buildPaleCard('❌ Recreate Failed', [error.message || 'Could not recreate the audio player.'])], flags: MessageFlags.IsComponentsV2 });
            }
        }
    }
};
