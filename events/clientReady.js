const config = require("../config.js");
const { ActivityType } = require("discord.js");
const colors = require('../UI/colors/colors');
const { getLangSync } = require('../utils/languageLoader.js');
const StatusManager = require('../utils/statusManager.js');
const publishAccessPanel = require('../utils/accessPanel.js');

module.exports = async (client) => {
    try {
        const lang = getLangSync();
        const { REST } = require('@discordjs/rest');
        const { Routes } = require('discord-api-types/v10');
        const rest = new REST({ version: '10' }).setToken(config.TOKEN || process.env.TOKEN);
        
        const commandsArray = client.commandsArray || [];
        
        if (commandsArray.length === 0) {
            console.error(`${colors.cyan}[ REST ]${colors.reset} ${colors.red}No commands to register!${colors.reset}`);
            return;
        }
        
        try {
            await rest.put(
                Routes.applicationCommands(client.user.id),
                { body: commandsArray }
            );
            
            console.log(`${colors.cyan}[ REST ]${colors.reset} ${colors.green}${lang.console?.events?.rest?.commandsRegistered?.replace('{count}', commandsArray.length) || `Successfully registered ${commandsArray.length} application (/) commands globally ✅`}${colors.reset}`);

            // Remove outdated guild-scoped /customize overrides. They take
            // precedence over global commands and can keep old subcommands visible.
            let removedCustomizeOverrides = 0;
            for (const guild of client.guilds.cache.values()) {
                try {
                    const guildCommands = await rest.get(Routes.applicationGuildCommands(client.user.id, guild.id));
                    const oldCustomize = guildCommands.find(command => command.name === 'customize');
                    if (oldCustomize) {
                        await rest.delete(Routes.applicationGuildCommand(client.user.id, guild.id, oldCustomize.id));
                        removedCustomizeOverrides++;
                    }
                } catch (cleanupError) {
                    console.warn(`[ REST ] Could not clean guild command override in ${guild.id}: ${cleanupError.message}`);
                }
            }
            console.log(`[ REST ] Removed ${removedCustomizeOverrides} outdated guild-scoped /customize override(s).`);
        } catch (error) {
            console.error(`${colors.cyan}[ REST ]${colors.reset} ${colors.red}${lang.console?.events?.rest?.commandsFailed || 'Failed to register commands ❌'}${colors.reset}`);
            console.error(`${colors.gray}${lang.console?.events?.rest?.error?.replace('{message}', error.message) || `Error: ${error.message}`}${colors.reset}`);
            if (error.rawError) {
                console.error(`${colors.gray}${lang.console?.events?.rest?.details?.replace('{details}', JSON.stringify(error.rawError, null, 2)) || `Details: ${JSON.stringify(error.rawError, null, 2)}`}${colors.reset}`);
            }
        }
        

       
    } catch (error) {
        const lang = getLangSync();
        console.error(`${colors.cyan}[ REST ]${colors.reset} ${colors.red}${lang.console?.events?.rest?.commandsFailed || 'Failed to register commands ❌'}${colors.reset}`);
        console.error(`${colors.gray}${lang.console?.events?.rest?.error?.replace('{message}', error.message) || `Error: ${error.message}`}${colors.reset}`);
        if (error.rawError) {
            console.error(`${colors.gray}${lang.console?.events?.rest?.details?.replace('{details}', JSON.stringify(error.rawError, null, 2)) || `Details: ${JSON.stringify(error.rawError, null, 2)}`}${colors.reset}`);
        }
    }

    client.statusManager = new StatusManager(client);
    await client.statusManager.setDefaultStatus();

    client.errorLog = config.errorLog;
    await publishAccessPanel(client).catch(error => console.error('[ ACCESS PANEL ] Publish failed:', error));
    await require('../commands/music/setup-request').restoreMusicPanels(client).catch(error => console.error('[ MUSIC PANEL ] Startup restore failed:', error));
};

