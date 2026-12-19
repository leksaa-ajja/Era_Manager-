const { get247Settings } = require('../sqlite');
const { ensure247Connection } = require('../utils/247Voice');

module.exports = async (client, oldState, newState) => {
    try {
        if (!client.user || newState.id !== client.user.id || !newState.guild) return;
        const settings = await get247Settings(newState.guild.id);
        if (!settings) return;

        const savedChannelId = String(settings.twentyfoursevenChannelId);
        if (newState.channelId === savedChannelId) return;

        // Allow Discord/Riffy to finish the voice-state transition before
        // rebuilding the saved session. This also handles manual disconnects.
        setTimeout(() => {
            const currentBotChannel = newState.guild.members.me?.voice?.channelId;
            if (currentBotChannel === savedChannelId) return;
            ensure247Connection(client, newState.guild.id, { force: true }).catch(error => {
                console.error('[ 24/7 ] Voice-state rejoin failed:', error);
            });
        }, 1500);
    } catch (error) {
        console.error('[ 24/7 ] Voice-state handler failed:', error);
    }
};
