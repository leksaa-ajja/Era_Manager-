

require('dotenv').config();

module.exports = {
  TOKEN: process.env.DISCORD_TOKEN || "",
  language: process.env.LANGUAGE || "en",
  ownerID: process.env.OWNER_IDS ? process.env.OWNER_IDS.split(",") : [""],
  mongodbUri: process.env.MONGODB_URI || "",
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID || "",
  spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET || "",
  setupFilePath: './commands/setup.json',
  commandsDir: './commands',
  port: process.env.PORT || 3000,
  embedColor: process.env.EMBED_COLOR || "#e11d2e",
  customEmoji: process.env.CUSTOM_EMOJI !== "false",
  emojiTheme: process.env.EMOJI_THEME || "redwhite",
  helpBannerUrl: process.env.HELP_BANNER_URL || "",
  activityName: process.env.ACTIVITY_NAME || "! ꜱᴏɴɪᴄ 💤 | Music",
  activityType: process.env.ACTIVITY_TYPE || "WATCHING",
  activityStatus: process.env.ACTIVITY_STATUS || "idle",
  SupportServer: process.env.SUPPORT_SERVER || "",
  embedTimeout: parseInt(process.env.EMBED_TIMEOUT) || 5,
  showProgressBar: process.env.SHOW_PROGRESS_BAR !== "false",
  showVisualizer: process.env.SHOW_VISUALIZER !== "false",
  generateSongCard: process.env.GENERATE_SONG_CARD !== "false",
  metadataTag: process.env.METADATA_TAG !== "false",
  lowMemoryMode: process.env.LOW_MEMORY_MODE === "true",
  enableVoiceChannelIdPatch: process.env.ENABLE_VOICE_CHANNEL_ID_PATCH !== "false",
  voiceDebug: process.env.VOICE_DEBUG === "true",
  errorLog: process.env.ERROR_LOG || "",
  
  applicationEmojis: {
    enabled: process.env.APP_EMOJIS_ENABLED !== "false",
    autoSync: process.env.APP_EMOJIS_AUTO_SYNC !== "false",
    deleteMissing: process.env.APP_EMOJIS_DELETE_MISSING === "true",
    emojiDir: process.env.EMOJI_DIR || './icoms',
  },
  
  nodes: [
    ...(process.env.LAVALINK_NODE1_HOST && process.env.LAVALINK_NODE1_PASSWORD ? [{
      name: process.env.LAVALINK_NODE1_NAME || "Primary Node",
      password: process.env.LAVALINK_NODE1_PASSWORD,
      host: process.env.LAVALINK_NODE1_HOST,
      port: parseInt(process.env.LAVALINK_NODE1_PORT, 10) || 2333,
      secure: process.env.LAVALINK_NODE1_SECURE !== "false"
    }] : []),
    ...(process.env.LAVALINK_NODE2_HOST && process.env.LAVALINK_NODE2_PASSWORD ? [{
      name: process.env.LAVALINK_NODE2_NAME || "Fallback Node",
      password: process.env.LAVALINK_NODE2_PASSWORD,
      host: process.env.LAVALINK_NODE2_HOST,
      port: parseInt(process.env.LAVALINK_NODE2_PORT, 10) || 2333,
      secure: process.env.LAVALINK_NODE2_SECURE !== "false"
    }] : [])
  ]
}
