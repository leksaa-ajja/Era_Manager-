const { ActivityType } = require('discord.js');

class StatusManager {
    constructor(client) {
        this.client = client;
        this.currentInterval = null;
        this.isPlaying = false;
        this.voiceChannelData = new Map(); 
    }

    getPlayerInfo(guildId) {
        const player = this.client.riffy?.players?.get(guildId);
        if (!player) return null;
        
        return {
            playing: player.playing,
            title: player.current?.info?.title || null
        };
    }

    async updateStatusAndVoice(guildId) {
        try {
            const playerInfo = this.getPlayerInfo(guildId);
            
            if (playerInfo && playerInfo.playing && playerInfo.title) {
                await this.setPlayingStatus(playerInfo.title);
                await this.setVoiceChannelStatus(guildId, playerInfo.title);
            } else if (this.client.riffy?.players?.get(guildId)?.voiceChannel) {
                await this.setDefaultStatus();
                await this.setVoiceChannelStatus(guildId, null);
            } else {
                await this.setDefaultStatus();
                await this.clearVoiceChannelStatus(guildId);
            }
        } catch (error) {
            console.error('❌ Error updating status and voice channel:', error);
        }
    }

    async setPlayingStatus() {
        // Keep the same default Watching presence while music is playing.
        // Track titles are shown in the voice-channel status instead.
        await this.setDefaultStatus();
    }

    async onPlayerConnect(guildId, channelId) {
        // A Riffy connection is requested before Discord confirms the bot's
        // VOICE_STATE_UPDATE. Wait for that confirmation before setting status.
        const guild = this.client.guilds.cache.get(guildId);
        if (!guild || !channelId) return false;

        for (let attempt = 0; attempt < 20; attempt++) {
            const botChannelId = guild.members.me?.voice?.channelId;
            if (botChannelId === channelId) {
                await this.setVoiceChannelStatus(guildId, null, channelId);
                return true;
            }
            await new Promise(resolve => setTimeout(resolve, 250));
        }

        console.warn('[ VOICE STATUS ] Join confirmed by Riffy but Discord voice state did not reach channel=' + channelId + ' within 5 seconds.');
        return false;
    }

    async setVoiceChannelStatus(guildId, trackTitle = null, channelId = null) {
        try {
            const player = this.client.riffy?.players?.get(guildId);
            const targetChannelId = channelId || player?.voiceChannel;
            if (!targetChannelId) return;

            const guild = this.client.guilds.cache.get(guildId);
            if (!guild) return;

            const voiceChannel = guild.channels.cache.get(targetChannelId);
            if (!voiceChannel) return;
        
            if (!this.voiceChannelData.has(voiceChannel.id)) {
                this.voiceChannelData.set(voiceChannel.id, {
                    originalName: voiceChannel.name,
                    originalTopic: voiceChannel.topic
                });
            }
    
            const botMember = guild.members.me;
            const permissions = voiceChannel.permissionsFor(botMember);
            const setStatusBit = 1n << 48n;
            const hasSetStatus = Boolean(permissions?.bitfield != null && (permissions.bitfield & setStatusBit) === setStatusBit);
            const isConnectedHere = botMember?.voice?.channelId === voiceChannel.id;
            const hasManageChannels = Boolean(permissions?.has('ManageChannels'));
            if (!hasSetStatus || (!isConnectedHere && !hasManageChannels)) {
                console.warn('[ VOICE STATUS ] Missing required permissions for channel ' + voiceChannel.id + ': SET_VOICE_CHANNEL_STATUS=' + hasSetStatus + ', MANAGE_CHANNELS=' + hasManageChannels + ', connectedHere=' + isConnectedHere);
                return;
            }

            const { getEmoji } = require('../UI/emojis/emoji.js');
            const musicEmoji = getEmoji('music', this.client) || '🎵';
            const statusText = (trackTitle ? `${musicEmoji} ${trackTitle}` : `${musicEmoji} Use /play to get started music.`).slice(0, 500);
            await this.createVoiceStatusAPI(voiceChannel.id, statusText);
        } catch (error) {
            console.error('[ VOICE STATUS ] Update failed for guild=' + guildId + ': code=' + (error.code || 'unknown') + ' status=' + (error.status || 'unknown') + ' message=' + error.message);
        }
    }

    async clearVoiceChannelStatus(guildId) {
        try {
            const guild = this.client.guilds.cache.get(guildId);
            if (!guild) return;
       
            const botMember = guild.members.me;
            let voiceChannel = null;
    
            const player = this.client.riffy?.players?.get(guildId);
            if (player && player.voiceChannel) {
                voiceChannel = guild.channels.cache.get(player.voiceChannel);
            }
   
            if (!voiceChannel && botMember.voice.channelId) {
                voiceChannel = guild.channels.cache.get(botMember.voice.channelId);
            }
 
            if (!voiceChannel) {
                for (const channel of guild.channels.cache.values()) {
                    if (channel.type === 2 && this.voiceChannelData.has(channel.id)) {
                        voiceChannel = channel;
                        break;
                    }
                }
            }

            if (!voiceChannel) return;
    
            const permissions = voiceChannel.permissionsFor(botMember);
            const setStatusBit = 1n << 48n;
            const hasSetStatus = Boolean(permissions?.bitfield != null && (permissions.bitfield & setStatusBit) === setStatusBit);
            const isConnectedHere = botMember?.voice?.channelId === voiceChannel.id;
            const hasManageChannels = Boolean(permissions?.has('ManageChannels'));
            if (!hasSetStatus || (!isConnectedHere && !hasManageChannels)) {
                console.warn('[ VOICE STATUS ] Cannot clear channel ' + voiceChannel.id + ': SET_VOICE_CHANNEL_STATUS=' + hasSetStatus + ', MANAGE_CHANNELS=' + hasManageChannels + ', connectedHere=' + isConnectedHere);
                return;
            }
            await this.deleteVoiceStatusAPI(voiceChannel.id);
        } catch (error) {
            console.error('[ VOICE STATUS ] Clear failed for guild=' + guildId + ': code=' + (error.code || 'unknown') + ' status=' + (error.status || 'unknown') + ' message=' + error.message);
        }
    }
   
    async createVoiceStatusAPI(channelId, statusText) {
        try {
            await this.client.rest.put(`/channels/${channelId}/voice-status`, {
                body: { status: statusText }
            });
            return true;
        } catch (error) {
            console.error('[ VOICE STATUS API ] PUT failed channel=' + channelId + ': code=' + (error.code || 'unknown') + ' status=' + (error.status || 'unknown') + ' message=' + error.message);
            throw error;
        }
    }

    async deleteVoiceStatusAPI(channelId) {
        try {
            await this.client.rest.put(`/channels/${channelId}/voice-status`, {
                body: { status: null }
            });
            return true;
        } catch (error) {
            console.error('[ VOICE STATUS API ] Clear failed channel=' + channelId + ': code=' + (error.code || 'unknown') + ' status=' + (error.status || 'unknown') + ' message=' + error.message);
            throw error;
        }
    }

    async createChannelTopic(voiceChannel, trackTitle) {
        try {
            const topicText = `🎵 Now Playing: ${trackTitle}`;
            await voiceChannel.setTopic(topicText);
            return true;
        } catch (error) {
            return false;
        }
    }

    async deleteChannelTopic(voiceChannel) {
        try {
            const originalData = this.voiceChannelData.get(voiceChannel.id);
            const originalTopic = originalData?.originalTopic || null;
            
            await voiceChannel.setTopic(originalTopic);
            this.voiceChannelData.delete(voiceChannel.id);
            return true;
        } catch (error) {
            return false;
        }
    }

    async createChannelName(voiceChannel, trackTitle) {
        try {
            const originalData = this.voiceChannelData.get(voiceChannel.id);
            const baseName = originalData?.originalName || voiceChannel.name.replace(/🎵.*$/, '').trim();
            
            const shortTitle = trackTitle.length > 15 
                ? trackTitle.substring(0, 15) + '...' 
                : trackTitle;
            const newName = `🎵 ${baseName}`;

            if (newName !== voiceChannel.name && newName.length <= 100) {
                await voiceChannel.setName(newName);
            }
            return true;
        } catch (error) {
            return false;
        }
    }
   
    async deleteChannelName(voiceChannel) {
        try {
            const originalData = this.voiceChannelData.get(voiceChannel.id);
            const originalName = originalData?.originalName;
            
            if (originalName && originalName !== voiceChannel.name) {
                await voiceChannel.setName(originalName);
                this.voiceChannelData.delete(voiceChannel.id);
            }
            return true;
        } catch (error) {
            return false;
        }
    }

    async setDefaultStatus() {
        this.stopCurrentStatus();
        this.isPlaying = false;
        
        const config = require('../config');
        const defaultActivity = {
            name: config.activityName || '🎵 Ready for music!',
            type: ActivityType.Watching
        };
        
        await this.client.user.setPresence({
            activities: [defaultActivity],
            status: require('../config').activityStatus || 'idle'
        });
    }
  
    stopCurrentStatus() {
        if (this.currentInterval) {
            clearInterval(this.currentInterval);
            this.currentInterval = null;
        }
    }

    async onTrackStart(guildId) {
        await this.updateStatusAndVoice(guildId);
    }
 
    async onTrackEnd(guildId) {
        setTimeout(async () => {
            await this.updateStatusAndVoice(guildId);
        }, 1000);
    }

    async onPlayerDisconnect(guildId = null) {
        await this.setDefaultStatus();
        
        if (guildId) {
            await this.clearVoiceChannelStatus(guildId);
        } else {
            for (const guild of this.client.guilds.cache.values()) {
                await this.clearVoiceChannelStatus(guild.id);
            }
        }
    }
}

module.exports = StatusManager;
