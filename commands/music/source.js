const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getAutoplaySettings, setAutoplaySetting } = require('../../sqlite');
const { getEmoji } = require('../../UI/emojis/emoji');
const { safeDeferReply, buildPaleCard, handleCommandError } = require('../../utils/responseHandler');

const SOURCES = {
    all: { label: 'All sources', prefix: null },
    youtube: { label: 'YouTube', prefix: 'ytsearch' },
    youtubemusic: { label: 'YouTube Music', prefix: 'ytmsearch' },
    soundcloud: { label: 'SoundCloud', prefix: 'scsearch' },
    bandcamp: { label: 'Bandcamp', prefix: 'bcsearch' },
    spotify: { label: 'Spotify', prefix: 'spsearch' },
    applemusic: { label: 'Apple Music', prefix: 'amsearch' },
    deezer: { label: 'Deezer', prefix: 'dzsearch' },
    tidal: { label: 'Tidal', prefix: 'tdsearch' },
    qobuz: { label: 'Qobuz', prefix: 'qbsearch' },
    jiosaavn: { label: 'JioSaavn', prefix: 'jssearch' },
    gaana: { label: 'Gaana', prefix: 'gaanasearch' },
    amazonmusic: { label: 'Amazon Music', prefix: 'amzsearch' },
    audiomack: { label: 'Audiomack', prefix: 'admsearch' },
    pandora: { label: 'Pandora', prefix: 'pdsearch' }
};

const data = new SlashCommandBuilder()
    .setName('source')
    .setDescription('Set the server default music search source')
    .addStringOption(option => option
        .setName('platform')
        .setDescription('Choose the default music source')
        .setRequired(true)
        .addChoices(...Object.entries(SOURCES).map(([value, source]) => ({
            name: source.label,
            value
        }))));

module.exports = {
    data,
    run: async (client, interaction) => {
        try {
            const deferred = await safeDeferReply(interaction);
            if (!deferred && !interaction.deferred && !interaction.replied) return;
            const platform = String(interaction.options.getString('platform') || '').toLowerCase();
            const source = SOURCES[platform];
            if (!source) {
                const warning = getEmoji('warning', client) || '⚠️';
                return interaction.editReply({
                    components: [buildPaleCard('Invalid Source', [
                        `${warning} Choose a source from the available platform list.`
                    ])],
                    flags: MessageFlags.IsComponentsV2
                });
            }

            await setAutoplaySetting(interaction.guildId, 'defaultSource', platform);
            const success = getEmoji('success', client) || '✅';
            const icon = getEmoji('music', client) || '🎵';
            const settings = await getAutoplaySettings(interaction.guildId);
            const previousKey = settings.defaultSource;
            const previous = previousKey && previousKey !== platform && SOURCES[previousKey]
                ? `Previous default: **${SOURCES[previousKey].label}**.`
                : 'This source will be used for new text searches.';
            return interaction.editReply({
                components: [buildPaleCard('Default Source Set', [
                    `${success} ${icon} Default music source is now **${source.label}**.`,
                    previous,
                    'Direct track and playlist links are still passed to Lavalink for URL resolution.',
                    platform === 'all' ? 'Search mode: all configured sources.' : `Search prefix: \`${source.prefix}:\``
                ])],
                flags: MessageFlags.IsComponentsV2
            });
        } catch (error) {
            return handleCommandError(interaction, error, 'source');
        }
    }
};
