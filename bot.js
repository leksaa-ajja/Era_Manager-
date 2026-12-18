const { Client, GatewayIntentBits, ActivityType } = require("discord.js");
const config = require("./config.js");
const fs = require("fs");
const path = require('path');
const { initializePlayer } = require('./player');
const { connectToDatabase } = require('./mongodb');
const colors = require('./UI/colors/colors');
const { getLavalinkManager } = require('./lavalink.js');
const { getLang, getLangSync } = require('./utils/languageLoader.js');
const ApplicationEmojiManager = require('./utils/applicationEmojiManager.js');
const { setClient } = require('./UI/emojis/emoji.js');
require('dotenv').config();

const client = new Client({
    intents: Object.keys(GatewayIntentBits).map((a) => {
        return GatewayIntentBits[a];
    }),
});

client.config = config;

// Initialize Application Emoji Manager
if (config.applicationEmojis?.enabled !== false) {
    client.emojiManager = new ApplicationEmojiManager(client, {
        emojiDir: path.join(__dirname, config.applicationEmojis?.emojiDir || 'icoms'),
        cacheFile: path.join(__dirname, 'emoji-cache.json'),
        manifestFile: path.join(__dirname, 'emoji-manifest.json'),
        deleteMissing: config.applicationEmojis?.deleteMissing || false,
        autoSync: config.applicationEmojis?.autoSync !== false
    });
} else {
    console.log(`${colors.cyan}[ EMOJI ]${colors.reset} Application emoji sync disabled in config`);
}

process.on('unhandledRejection', (error) => {
    const lang = getLangSync();
    
    // Ignore "Queue is empty" errors from Riffy autoplay
    if (error && error.message && error.message.includes('Queue is empty')) {
        console.warn(`${colors.cyan}[ LAVALINK ]${colors.reset} ${colors.yellow}Autoplay attempted with empty queue - ignoring${colors.reset}`);
        return;
    }
    
    if (error && error.message && (
        error.message.includes('Cannot read properties of null') ||
        error.message.includes('track.info') ||
        error.message.includes('thumbnail') ||
        error.message.includes('player.restart is not a function') ||
        error.message.includes('restart is not a function')
    )) {
   
        if (error.message.includes('player.restart') || error.message.includes('restart is not a function')) {
            console.warn(`${colors.cyan}[ LAVALINK ]${colors.reset} ${colors.yellow}Ignoring Riffy reconnect bug: ${error.message}${colors.reset}`);
        }
        return;
    }
    
    // timeout errors
    if (error && (error.cause || error.message)) {
        const cause = error.cause || {};
        const errorMsg = error.message || '';
        
        if (cause.code === 'UND_ERR_CONNECT_TIMEOUT' || 
            errorMsg.includes('Connect Timeout') || 
            errorMsg.includes('fetch failed') ||
            errorMsg.includes('ConnectTimeoutError')) {
            console.warn(`${colors.cyan}[ LAVALINK ]${colors.reset} ${colors.yellow}Connection timeout to Lavalink node - will retry automatically${colors.reset}`);
            return; 
        }
    }
    
    console.error(lang.console?.bot?.unhandledRejection || 'Unhandled Rejection:', error);
});

process.on('uncaughtException', (error) => {
    const lang = getLangSync();
    if (error && error.message && (
        error.message.includes('Cannot read properties of null') ||
        error.message.includes('track.info') ||
        error.message.includes('thumbnail')
    )) {
        console.warn(lang.console?.bot?.riffyThumbnailError?.replace('{message}', error.message) || `[ Riffy ] Ignoring thumbnail error: ${error.message}`);
        return;
    }
    console.error(lang.console?.bot?.uncaughtException || 'Uncaught Exception:', error);
});

initializePlayer(client).catch(error => {
    const lang = getLangSync();
    console.error(`${colors.cyan}[ LAVALINK ]${colors.reset} ${colors.red}${lang.console?.bot?.lavalinkError?.replace('{message}', error.message) || `Error initializing player: ${error.message}`}${colors.reset}`);
});

client.on("clientReady", async () => {
    const lang = getLangSync();

    // Clear any stale voice connection after startup; this bot should remain
    // out of every voice channel until a user explicitly starts music.
    for (const guild of client.guilds.cache.values()) {
        try {
            const botMember = guild.members.me;
            if (botMember?.voice?.channelId) {
                await botMember.voice.disconnect("Clear stale voice connection on startup");
                console.log(`[ VOICE ] Disconnected stale voice session in guild=${guild.id}`);
            }
        } catch (error) {
            console.warn(`[ VOICE ] Could not clear stale voice session in guild=${guild.id}: ${error?.message || error}`);
        }
    }

    // Keep the requested idle Watching status; never switch to Listening.
    client.user.setPresence({
        status: "idle",
        activities: [{ name: "Sonic 💤 | Sonic Developer", type: ActivityType.Watching }]
    });
    console.log(`${colors.cyan}[ SYSTEM ]${colors.reset} ${colors.green}${lang.console?.bot?.clientLogged?.replace('{tag}', client.user.tag) || `Client logged as ${client.user.tag}`}${colors.reset}`);
    console.log(`${colors.cyan}[ MUSIC ]${colors.reset} ${colors.green}${lang.console?.bot?.musicSystemReady || 'Riffy Music System Ready 🎵'}${colors.reset}`);
   
    // Set global client reference for emoji system
    setClient(client);
    
    // Show auto-detected emoji info
    const { getAllAvailableEmojis } = require('./UI/emojis/emoji.js');
    const emojiInfo = getAllAvailableEmojis();
    console.log(`${colors.cyan}[ EMOJI ]${colors.reset} ${colors.yellow}Auto-detected ${emojiInfo.fromKeyMapping.length} emoji mappings${colors.reset}`);
    
    // Sync Application Emojis
    if (client.emojiManager) {
        try {
            await client.emojiManager.syncApplicationEmojis();
        } catch (error) {
            console.error(`${colors.red}[ EMOJI ]${colors.reset} Failed to sync emojis: ${error.message}`);
        }
    }

    const nodeManager = getLavalinkManager();
    if (nodeManager) {
        nodeManager.init(client.user.id);
        
        setTimeout(() => {
            const status = nodeManager.getNodeStatus();
            const availableCount = nodeManager.getNodeCount();
            const totalCount = nodeManager.getTotalNodeCount();
            
            console.log(`${colors.cyan}[ LAVALINK ]${colors.reset} ${colors.green}${lang.console?.bot?.nodeManagerStatus?.replace('{available}', availableCount).replace('{total}', totalCount) || `Node Manager: ${availableCount}/${totalCount} nodes available`}${colors.reset}`);
            
            if (status.nodes.length > 0) {
                console.log(`${colors.cyan}[ LAVALINK ]${colors.reset} ${lang.console?.bot?.nodeStatus || 'Node Status:'}`);
                for (const node of status.nodes) {
                    const statusIcon = node.online ? `${colors.green}✅${colors.reset}` : `${colors.red}❌${colors.reset}`;
                    const statusText = node.online ? 'ONLINE' : 'OFFLINE';
                    const errorText = node.lastError ? ` | ${colors.yellow}${node.lastError}${colors.reset}` : '';
                    const nodeInfo = lang.console?.bot?.nodeInfo?.replace('{icon}', statusIcon).replace('{name}', node.name).replace('{host}', node.host).replace('{port}', node.port).replace('{status}', statusText).replace('{error}', errorText) || `  ${statusIcon} ${colors.yellow}${node.name}${colors.reset} (${node.host}:${node.port}) - ${statusText}${errorText}`;
                    console.log(nodeInfo);
                }
            }
        }, 3000);
    } else if (client.riffy) {
    client.riffy.init(client.user.id);
    }
});
client.config = config;

fs.readdir("./events", (_err, files) => {
  files.forEach((file) => {
    if (!file.endsWith(".js")) return;
    const event = require(`./events/${file}`);
    let eventName = file.split(".")[0]; 
    client.on(eventName, event.bind(null, client));
    delete require.cache[require.resolve(`./events/${file}`)];
  });
});



client.commands = new Map();
client.commandsArray = [];


const loadCommands = () => {
  const loadCommandsFromDir = (dir, category = '') => {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      
      if (item.isDirectory()) {
    
        loadCommandsFromDir(fullPath, item.name);
      } else if (item.isFile() && item.name.endsWith('.js')) {
        try {
       
          const absolutePath = path.resolve(fullPath);
          const command = require(absolutePath);
          
          if (command.data && command.run) {
            client.commands.set(command.data.name, command);
            client.commandsArray.push(command.data.toJSON());
            const categoryInfo = category ? ` [${category}]` : '';
            //console.log(`${colors.cyan}[ COMMANDS ]${colors.reset} ${colors.green}Loaded: ${colors.yellow}${command.data.name}${categoryInfo}${colors.reset}`);
          } else {
            const lang = getLangSync();
            console.log(`${colors.cyan}[ COMMANDS ]${colors.reset} ${colors.red}${lang.console?.bot?.commandLoadFailed?.replace('{name}', item.name) || `Failed to load: ${item.name} - Missing data or run property`}${colors.reset}`);
      }
        } catch (error) {
          const lang = getLangSync();
          console.error(`${colors.cyan}[ COMMANDS ]${colors.reset} ${colors.red}${lang.console?.bot?.commandLoadError?.replace('{name}', item.name).replace('{message}', error.message) || `Error loading ${item.name}: ${error.message}`}${colors.reset}`);
    }
      }
    }
  };
  

  const commandsDir = path.resolve(__dirname, config.commandsDir);
  loadCommandsFromDir(commandsDir);
  const lang = getLangSync();
  console.log(`${colors.cyan}[ COMMANDS ]${colors.reset} ${colors.green}${lang.console?.bot?.commandsLoaded?.replace('{count}', client.commands.size) || `Total Commands Loaded: ${client.commands.size}`}${colors.reset}`);
};

loadCommands();


client.on("raw", (d) => {
    const { GatewayDispatchEvents } = require("discord.js");
    if (![GatewayDispatchEvents.VoiceStateUpdate, GatewayDispatchEvents.VoiceServerUpdate].includes(d.t)) return;

    // Capture only the bot's own voice-state packet plus credential presence (never secrets).
    if (d.t === GatewayDispatchEvents.VoiceStateUpdate && d.d?.user_id === client.user?.id) {
        console.log(`[ VOICE HANDSHAKE ] bot_state guild=${d.d?.guild_id || 'unknown'} channel=${d.d?.channel_id || 'null'} session=${Boolean(d.d?.session_id)} self_deaf=${Boolean(d.d?.self_deaf)} self_mute=${Boolean(d.d?.self_mute)}`);
    } else if (d.t === GatewayDispatchEvents.VoiceServerUpdate) {
        console.log(`[ VOICE HANDSHAKE ] server_state guild=${d.d?.guild_id || 'unknown'} endpoint=${Boolean(d.d?.endpoint)} token=${Boolean(d.d?.token)}`);
    }

    if (config.voiceDebug === true) {
        if (d.t === GatewayDispatchEvents.VoiceStateUpdate) {
            const isBot = d.d?.user_id === client.user?.id;
            console.log(`[ VOICE DEBUG ] raw=${d.t} guild=${d.d?.guild_id || 'null'} botUser=${isBot} channel=${d.d?.channel_id || 'null'} sessionId=${d.d?.session_id ? 'yes' : 'no'}`);
        } else {
            console.log(`[ VOICE DEBUG ] raw=${d.t} guild=${d.d?.guild_id || 'null'} endpoint=${d.d?.endpoint ? 'yes' : 'no'} token=${d.d?.token ? 'yes' : 'no'}`);
        }
    }
    // Use the manager's active Riffy instance during reconnect/rebuild.
    const { getLavalinkManager } = require("./lavalink.js");
    const activeRiffy = getLavalinkManager()?.riffy || client.riffy;
    if (!activeRiffy || typeof activeRiffy.updateVoiceState !== 'function') {
        if (!client._voicePacketWarningShown) {
            client._voicePacketWarningShown = true;
            console.warn('[ VOICE HANDSHAKE ] Voice packet received before Riffy was ready; packet skipped.');
        }
        return;
    }
    if (client.riffy !== activeRiffy) client.riffy = activeRiffy;
    try {
        Promise.resolve(activeRiffy.updateVoiceState(d)).catch((error) => {
            console.error(`[ VOICE HANDSHAKE ] Failed to forward Discord voice packet to Riffy; event=${d.t}; guild=${d.d?.guild_id || 'unknown'}; error=${error?.stack || error}`);
        });
    } catch (error) {
        console.error(`[ VOICE HANDSHAKE ] Could not dispatch Discord voice packet to Riffy; event=${d.t}; guild=${d.d?.guild_id || 'unknown'}; error=${error?.stack || error}`);
    }
});

client.login(config.TOKEN || process.env.TOKEN).catch((e) => {
  const lang = getLangSync();
  console.log('\n' + '─'.repeat(40));
  console.log(`${colors.magenta}${colors.bright}${lang.console?.bot?.tokenVerification || '🔐 TOKEN VERIFICATION'}${colors.reset}`);
  console.log('─'.repeat(40));
  console.log(`${colors.cyan}[ TOKEN ]${colors.reset} ${colors.red}${lang.console?.bot?.tokenAuthFailed || 'Authentication Failed ❌'}${colors.reset}`);
  console.log(`${colors.gray}${lang.console?.bot?.tokenError || 'Error: Turn On Intents or Reset New Token'}${colors.reset}`);
});
connectToDatabase().then((connected) => {
  const lang = getLangSync();
  if (connected) {
    console.log(`${colors.cyan}[ DATABASE ]${colors.reset} ${colors.green}${lang.console?.bot?.databaseOnline || 'MongoDB Online ✅'}${colors.reset}`);
  } else {
    console.warn(`${colors.cyan}[ DATABASE ]${colors.reset} ${colors.yellow}MongoDB Skipped — MONGODB_URI is not configured.${colors.reset}`);
  }
}).catch((err) => {
  const lang = getLangSync();
  console.log('\n' + '─'.repeat(40));
  console.log(`${colors.magenta}${colors.bright}${lang.console?.bot?.databaseStatus || '🕸️  DATABASE STATUS'}${colors.reset}`);
  console.log('─'.repeat(40));
  console.log(`${colors.cyan}[ DATABASE ]${colors.reset} ${colors.red}${lang.console?.bot?.databaseFailed || 'Connection Failed ❌'}${colors.reset}`);
  console.log(`${colors.gray}${lang.console?.bot?.databaseError?.replace('{message}', err.message) || `Error: ${err.message}`}${colors.reset}`);
});
const express = require("express");
const app = express();
const port = config.port || process.env.PORT || 3000;
app.get('/', (req, res) => {
    const imagePath = path.join(__dirname, 'index.html');
    res.sendFile(imagePath);
});

app.listen(port, () => {
    console.log('\n' + '─'.repeat(40));
    console.log(`${colors.magenta}${colors.bright}🌐 SERVER STATUS${colors.reset}`);
    console.log('─'.repeat(40));
    console.log(`${colors.cyan}[ SERVER ]${colors.reset} ${colors.green}Online ✅${colors.reset}`);
    console.log(`${colors.cyan}[ PORT ]${colors.reset} ${colors.yellow}http://localhost:${port}${colors.reset}`);
    console.log(`${colors.cyan}[ TIME ]${colors.reset} ${colors.gray}${new Date().toISOString().replace('T', ' ').split('.')[0]}${colors.reset}`);
    console.log(`${colors.cyan}[ USER ]${colors.reset} ${colors.yellow}ShadowBlack${colors.reset}`);
});
