const { get247Settings, getAll247Settings, getRelocateSettings } = require('../sqlite');

const reconnecting = new Set();

async function ensure247Connection(client, guildId, options = {}) {
    const key = String(guildId);
    if (reconnecting.has(key)) return false;
    reconnecting.add(key);
    try {
        if (!client.riffy?.createConnection) {
            console.warn(`[ 24/7 ] Riffy is not initialized yet for guild=${key}; startup retry will handle it.`);
            return false;
        }
        const settings = await get247Settings(key);
        if (!settings) return false;

        const guild = client.guilds.cache.get(key) || await client.guilds.fetch(key).catch(() => null);
        if (!guild) return false;

        const relocateSettings = await getRelocateSettings(key);
        const voiceChannelId = String(relocateSettings?.relocateChannelId || settings.twentyfoursevenChannelId);
        const voiceChannel = guild.channels.cache.get(voiceChannelId)
            || await guild.channels.fetch(voiceChannelId).catch(() => null);
        if (!voiceChannel || !voiceChannel.isVoiceBased?.()) {
            console.warn(`[ 24/7 ] Saved voice channel unavailable in guild=${key}; keeping setting for retry.`);
            return false;
        }

        const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
        if (!botMember) {
            console.warn(`[ 24/7 ] Bot member unavailable in guild=${key}; cannot verify voice permissions yet.`);
            return false;
        }
        const permissions = voiceChannel.permissionsFor(botMember);
        if (!permissions?.has('Connect') || !permissions?.has('Speak')) {
            console.warn(`[ 24/7 ] Missing Connect/Speak permissions in channel=${voiceChannelId} guild=${key}.`);
            return false;
        }

        let player = client.riffy?.players?.get(key);
        if (player && !player.destroyed && player.voiceChannel === voiceChannelId) return true;
        if (player && !player.destroyed && typeof player.setVoiceChannel === 'function') {
            await player.setVoiceChannel(voiceChannelId);
            const preferredTextId = relocateSettings?.relocateTextChannelId || settings.twentyfoursevenTextChannelId;
            if (preferredTextId && typeof player.setTextChannel === 'function') await player.setTextChannel(String(preferredTextId));
            console.log(`[ 24/7 ] Rejoined preferred saved voice channel=${voiceChannelId} guild=${key} without replacing the player.`);
            return true;
        }

        let textChannelId = relocateSettings?.relocateTextChannelId || settings.twentyfoursevenTextChannelId;
        let textChannel = textChannelId
            ? (guild.channels.cache.get(String(textChannelId)) || await guild.channels.fetch(String(textChannelId)).catch(() => null))
            : null;
        if (!textChannel?.isTextBased?.()) textChannel = guild.systemChannel;
        if (!textChannel?.isTextBased?.()) {
            textChannel = guild.channels.cache.find(channel => channel.isTextBased?.() && channel.permissionsFor(botMember)?.has('ViewChannel'));
        }
        if (!textChannel) {
            console.warn(`[ 24/7 ] No usable text channel for Riffy connection in guild=${key}.`);
            return false;
        }

        client.riffy.createConnection({
            guildId: key,
            voiceChannel: voiceChannelId,
            textChannel: textChannel.id,
            deaf: true
        });
        console.log(`[ 24/7 ] Reconnected to saved voice channel=${voiceChannelId} guild=${key}.`);
        return true;
    } catch (error) {
        console.error(`[ 24/7 ] Rejoin failed in guild=${key}:`, error);
        return false;
    } finally {
        reconnecting.delete(key);
    }
}

async function restore247Connections(client) {
    const settings = await getAll247Settings();
    let restored = 0;
    for (const item of settings) {
        if (await ensure247Connection(client, item.guildId)) restored++;
    }
    console.log(`[ 24/7 ] Startup restore completed: ${restored}/${settings.length} guild(s).`);
    return restored;
}

module.exports = { ensure247Connection, restore247Connections };
