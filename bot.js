const { Client, GatewayIntentBits, ActivityType } = require("discord.js");
const config = require("./config.js");
const fs = require("fs");
const path = require('path');
const { initializePlayer } = require('./player');
const { connectToDatabase } = require('./sqlite');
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

    // Saved 24/7 sessions are restored after Riffy is initialized below.
    // Keep the requested idle Watching status; never switch to Listening.
    client.user.setPresence({
        status: "idle",
        activities: [{ name: "Sonic 💤 | Sonic Developer", type: ActivityType.Watching }]
    });
    console.log(`${colors.cyan}[ SYSTEM ]${colors.reset} ${colors.green}${lang.console?.bot?.clientLogged?.replace('{tag}', client.user.tag) || `Client logged as ${client.user.tag}`}${colors.reset}`);
    console.log(`${colors.cyan}[ VERSION ]${colors.reset} ${colors.green}Sonic 💤 v2.2.7${colors.reset}`);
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

    // Restore saved 24/7 sessions only after at least one Lavalink node is
    // actually connected. Riffy can initialize before the remote node is ready.
    const restoreSaved247Sessions = async () => {
        try {
            const { restore247Connections } = require('./utils/247Voice');
            await restore247Connections(client);
        } catch (error) {
            console.error('[ 24/7 ] Startup restore failed:', error);
        }
    };

    if (nodeManager && typeof nodeManager.waitForConnectedNode === 'function') {
        console.log('[ 24/7 ] Waiting for Lavalink before restoring saved voice sessions...');
        const nodeReady = await nodeManager.waitForConnectedNode(30000);
        if (nodeReady || nodeManager.hasConnectedNodes()) {
            await restoreSaved247Sessions();
        } else {
            console.warn('[ 24/7 ] Lavalink is not ready yet; saved sessions will restore automatically when a node connects.');
            let restoreTimer;
            const onNodeConnect = async () => {
                if (!nodeManager.hasConnectedNodes()) return;
                if (restoreTimer) clearInterval(restoreTimer);
                nodeManager.riffy?.off?.('nodeConnect', onNodeConnect);
                await restoreSaved247Sessions();
            };
            nodeManager.riffy?.on?.('nodeConnect', onNodeConnect);
            restoreTimer = setInterval(() => {
                if (!nodeManager.hasConnectedNodes()) return;
                clearInterval(restoreTimer);
                nodeManager.riffy?.off?.('nodeConnect', onNodeConnect);
                restoreSaved247Sessions();
            }, 2000);
            restoreTimer.unref?.();
        }
    } else if (client.riffy) {
        // Fallback for deployments without the custom node manager.
        await restoreSaved247Sessions();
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

    // Forward Discord voice gateway packets directly to the Riffy instance
    // initialized by initializePlayer(), matching the original Riffy flow.
    if (!client.riffy || typeof client.riffy.updateVoiceState !== "function") {
        console.warn("[ VOICE HANDSHAKE ] Riffy is not ready; voice packet skipped.");
        return;
    }

    client.riffy.updateVoiceState(d);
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
    console.log(`${colors.cyan}[ DATABASE ]${colors.reset} ${colors.green}${lang.console?.bot?.databaseOnline || 'SQLite Online ✅'}${colors.reset}`);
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
