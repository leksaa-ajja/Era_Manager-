const config = require("../config.js");
const { InteractionType, MessageFlags, EmbedBuilder, ActionRowBuilder } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const path = require("path");
const colors = require('../UI/colors/colors');
const { getLang, getLangSync } = require('../utils/languageLoader.js');
const { safeDeferUpdate } = require('../utils/responseHandler');
const { buildVoiceSessionMismatch } = require('../utils/voiceSessionGuard');
const { claimAccess, getClaimAccess, playlistCollection } = require('../sqlite');

module.exports = async (client, interaction) => {
  try {

    if (interaction.type === InteractionType.ApplicationCommand) {
    if (!interaction?.guild) {
        const lang = getLang(interaction.guildId) || getLangSync();
        return interaction?.reply({ 
          content: lang?.events?.interactionCreate?.noGuild || 'This command can only be used in a server.', 
          flags: MessageFlags.Ephemeral 
        });
    }

      const lang = getLang(interaction.guildId) || getLangSync();
      const command = client.commands.get(interaction.commandName);

      if (!command) {
        const consoleLang = getLangSync();
        console.error(`${colors.cyan}[ INTERACTION ]${colors.reset} ${colors.red}${consoleLang.console?.events?.interaction?.commandNotFound?.replace('{commandName}', interaction.commandName) || `Command not found: ${interaction.commandName}`}${colors.reset}`);
        return interaction?.reply({ 
          content: lang?.events?.interactionCreate?.commandNotFound || 'Command not found.', 
          flags: MessageFlags.Ephemeral 
        });
      }

      const requiredPermissions = command.permissions || "0x0000000000000800";
      if (!command.ownerOnly && !interaction?.member?.permissions?.has(requiredPermissions)) {
        return interaction?.reply({ 
          content: lang?.events?.interactionCreate?.noPermission || 'You do not have permission to use this command.', 
          flags: MessageFlags.Ephemeral 
        });
      }

  
      const voiceMismatch = await buildVoiceSessionMismatch(client, interaction);
      if (voiceMismatch) return interaction.reply(voiceMismatch);

      try {
        await command.run(client, interaction);
      } catch (error) {
        const consoleLang = getLangSync();
        console.error(`${colors.cyan}[ INTERACTION ]${colors.reset} ${colors.red}${consoleLang.console?.events?.interaction?.errorExecuting?.replace('{commandName}', interaction.commandName) || `Error executing command ${interaction.commandName}:`}${colors.reset}`, error);
        
        const errorMessage = (lang?.events?.interactionCreate?.errorOccurred || 'An error occurred: {message}').replace('{message}', error.message || 'Unknown error');
        
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({ 
            content: errorMessage, 
            flags: MessageFlags.Ephemeral 
          }).catch(() => {});
        } else {
          await interaction.reply({ 
            content: errorMessage, 
            flags: MessageFlags.Ephemeral 
          }).catch(() => {});
        }
      }
    }

   
    if (interaction.isButton() && interaction.customId.startsWith('sonic_claim:')) {
      const accessType = interaction.customId.split(':')[1];
      if (!['no_prefix', 'special'].includes(accessType)) return;
      const benefitName = accessType === 'no_prefix' ? 'No-Prefix' : 'Special Access';
      const current = getClaimAccess(interaction.user.id, accessType);
      const record = current || claimAccess(interaction.user.id, accessType).record;
      const expiry = Math.floor(Number(record.expires_at) / 1000);
      const icon = key => getEmoji(key, client) || '';
      const alreadyActive = Boolean(current);
      const detail = accessType === 'no_prefix'
        ? 'Try it in any server - type `play your favourite song` and skip the dot.'
        : 'Premium-only commands and customization are now available on your account.';
      const embed = new EmbedBuilder()
        .setColor('#e11d2e')
        .setTitle(alreadyActive ? benefitName + ' already active' : benefitName + ' unlocked')
        .setDescription(
          icon('success') + ' ' + (alreadyActive ? 'Your **' + benefitName + '** is already active until' : 'You now have **' + benefitName + '** until') +
          ' <t:' + expiry + ':F> (<t:' + expiry + ':R>).\n\n' +
          detail + '\n\n' +
          '*When it runs out, return to the [Sonic Support server](https://discord.gg/8tWau9HSMU) and press **' +
          (accessType === 'no_prefix' ? 'Claim 3 weeks' : 'Claim Special Access') + '** again.*'
        )
        .setFooter({ text: '! ꜱᴏɴɪᴄ 💤 • Access confirmation' });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      if (!alreadyActive) await interaction.user.send({ embeds: [embed] }).catch(() => {});
      return;
    }
    if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('forcefix:')) {
      const forcefix = client.commands.get('forcefix');
      if (forcefix && forcefix.handleComponent) {
        await forcefix.handleComponent(client, interaction);
      }
      return;
    }

    if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isStringSelectMenu()) && (interaction.customId.startsWith('era_customize:') || interaction.customId.startsWith('era_customize_modal:') || interaction.customId.startsWith('era_style:'))) {
      const customize = client.commands.get('customize');
      if (customize && customize.handleComponent) await customize.handleComponent(client, interaction);
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId.startsWith('help_')) {
        try {
          const deferred = await safeDeferUpdate(interaction);
          if (!deferred && !interaction.deferred && !interaction.replied) return;
          const helpCommand = client.commands.get('help');
          if (helpCommand && helpCommand.helpers?.handleComponent) {
            return await helpCommand.helpers.handleComponent(client, interaction);
          }
        } catch (error) {
          const consoleLang = getLangSync();
          console.error(consoleLang.console?.events?.interaction?.errorHelpButton || 'Error handling help interaction button:', error);
          const lang = getLang(interaction.guildId);
          try {
            if (!interaction.replied && !interaction.deferred) {
              await interaction.reply({ content: lang?.events?.interactionCreate?.errorTryAgain || 'Please try again.', flags: MessageFlags.Ephemeral });
            } else {
              await interaction.followUp({ content: lang.events.interactionCreate.errorTryAgain, flags: MessageFlags.Ephemeral });
            }
          } catch (e) {}
        }
        return;
      }
    }

  
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith('help_') || interaction.customId === 'help_category_select') {
        try {
          const deferred = await safeDeferUpdate(interaction);
          if (!deferred && !interaction.deferred && !interaction.replied) return;
          const helpCommand = client.commands.get('help');
          if (helpCommand && helpCommand.helpers?.handleComponent) {
            return await helpCommand.helpers.handleComponent(client, interaction);
          }
        } catch (error) {
          const consoleLang = getLangSync();
          console.error(consoleLang.console?.events?.interaction?.errorHelpSelect || 'Error handling help interaction select:', error);
          const lang = getLang(interaction.guildId);
          try {
            if (!interaction.replied && !interaction.deferred) {
              await interaction.reply({ content: lang.events.interactionCreate.errorTryAgain, flags: MessageFlags.Ephemeral });
            } else {
              await interaction.followUp({ content: lang.events.interactionCreate.errorTryAgain, flags: MessageFlags.Ephemeral });
            }
          } catch (e) {}
        }
        return;
      }
    }

  } catch (error) {
    const consoleLang = getLangSync();
    console.error(`${colors.cyan}[ INTERACTION ]${colors.reset} ${colors.red}${consoleLang.console?.events?.interaction?.unexpectedError || 'Unexpected error:'}${colors.reset}`, error);
    
    const lang = getLang(interaction.guildId) || getLangSync();
    try {
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ 
          content: lang?.events?.interactionCreate?.unexpectedError || 'An unexpected error occurred.', 
          flags: MessageFlags.Ephemeral 
        }).catch(() => {});
      } else {
        await interaction.reply({ 
          content: lang?.events?.interactionCreate?.unexpectedError || 'An unexpected error occurred.', 
          flags: MessageFlags.Ephemeral 
        }).catch(() => {});
      }
    } catch (replyError) {
      console.error(`${colors.cyan}[ INTERACTION ]${colors.reset} ${colors.red}${consoleLang.console?.events?.interaction?.failedToSendError || 'Failed to send error message:'}${colors.reset}`, replyError);
    }
  }
};
