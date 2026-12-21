const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getEmoji } = require('../../UI/emojis/emoji');
const { get247Settings, getRelocateSettings } = require('../../sqlite');
const { ensure247Connection } = require('../../utils/247Voice');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const data = new SlashCommandBuilder()
    .setName('relocate')
    .setDescription('Move Sonic to the configured Relocate voice channel');

async function waitForSavedChannel(guild, channelId, timeoutMs = 12000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const member = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (member?.voice?.channelId === channelId) return true;
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    return false;
}

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;

            const settings = await get247Settings(interaction.guildId);
            const relocateSettings = await getRelocateSettings(interaction.guildId);
            const success = getEmoji('success', client) || '✅';
            const warning = getEmoji('warning', client) || '⚠️';

            if (!relocateSettings?.relocateChannelId && !settings?.twentyfoursevenChannelId) {
                return interaction.editReply({
                    components: [buildPaleCard('24/7 Mode Required', [
                        `${warning} 24/7 mode is not enabled in this server. Connect Sonic to a voice channel and enable it with \`/247\` first.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            const voiceChannelId = String(relocateSettings?.relocateChannelId || settings?.twentyfoursevenChannelId);
            const guild = interaction.guild;
            const voiceChannel = guild.channels.cache.get(voiceChannelId)
                || await guild.channels.fetch(voiceChannelId).catch(() => null);

            if (!voiceChannel?.isVoiceBased?.()) {
                return interaction.editReply({
                    components: [buildPaleCard('Saved Voice Channel Unavailable', [
                        `${warning} The saved 24/7 voice channel is no longer available. Re-enable \`/247\` in the channel Sonic should use.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
            const permissions = voiceChannel.permissionsFor(botMember);
            if (!permissions?.has('Connect') || !permissions?.has('Speak')) {
                return interaction.editReply({
                    components: [buildPaleCard('Voice Permissions Required', [
                        `${warning} Sonic needs **Connect** and **Speak** permissions in <#${voiceChannelId}> before it can relocate.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            let relocated = botMember?.voice?.channelId === voiceChannelId;
            if (!relocated) {
                const player = client.riffy?.players?.get(interaction.guildId);
                if (player && !player.destroyed && typeof player.setVoiceChannel === 'function') {
                    // Prefer moving the existing player so its current track and queue are preserved.
                    await player.setVoiceChannel(voiceChannelId);
                    const preferredTextId = relocateSettings?.relocateTextChannelId || settings?.twentyfoursevenTextChannelId || interaction.channelId;
                    if (typeof player.setTextChannel === 'function' && preferredTextId) await player.setTextChannel(String(preferredTextId));
                    relocated = await waitForSavedChannel(guild, voiceChannelId, 10000);
                } else {
                    // Retry briefly if the automatic 24/7 voice-state handler is already reconnecting.
                    for (let attempt = 0; attempt < 8 && !relocated; attempt++) {
                        if (settings?.twentyfourseven) {
                            await ensure247Connection(client, interaction.guildId, { force: true });
                        } else if (client.riffy?.createConnection) {
                            client.riffy.createConnection({ guildId: String(interaction.guildId), voiceChannel: voiceChannelId, textChannel: String(interaction.channelId), deaf: true });
                        }
                        relocated = await waitForSavedChannel(guild, voiceChannelId, 1800);
                    }
                }
            }

            if (!relocated) {
                return interaction.editReply({
                    components: [buildPaleCard('Relocation Failed', [
                        `${warning} Sonic could not reconnect to <#${voiceChannelId}>. Check its voice permissions and try \`/relocate\` again.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            const textChannelId = relocateSettings?.relocateTextChannelId || settings?.twentyfoursevenTextChannelId || interaction.channelId;
            const textChannel = textChannelId ? `<#${textChannelId}>` : 'the configured text channel';
            const card = buildPaleCard('Player Relocated', [
                `${success} Successfully relocated the player to <#${voiceChannelId}> with the associated text channel set to ${textChannel}. The Relocate destination is saved independently; 24/7 reconnects will prefer this channel whenever 24/7 mode is enabled.`
            ]);
            return interaction.editReply({ components: [card], flags: MessageFlags.IsComponentsV2 });
        } catch (error) {
            return handleCommandError(interaction, error, 'relocate');
        }
    }
};
