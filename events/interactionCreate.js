const config = require("../config.js");
const { InteractionType, MessageFlags, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { getEmoji } = require('../UI/emojis/emoji');
const path = require("path");
const colors = require('../UI/colors/colors');
const { getLang, getLangSync } = require('../utils/languageLoader.js');
const { safeDeferUpdate } = require('../utils/responseHandler');
const { buildVoiceSessionMismatch } = require('../utils/voiceSessionGuard');
const { claimAccess, getClaimAccess, getMusicControlPanel, playlistCollection } = require('../sqlite');

const SONIC_FILTER_OPTIONS = [
  { label: 'Karaoke', value: 'karaoke' },
  { label: 'Timescale', value: 'timescale' },
  { label: 'Tremolo', value: 'tremolo' },
  { label: 'Vibrato', value: 'vibrato' },
  { label: '3D Rotation', value: 'rotation' },
  { label: 'Distortion', value: 'distortion' },
  { label: 'Channel Mix', value: 'channelmix' },
  { label: 'Low Pass', value: 'lowpass' },
  { label: 'Bassboost', value: 'bassboost' },
  { label: 'Nightcore', value: 'nightcore' },
  { label: 'Daycore', value: 'daycore' }
];

async function applySonicFilter(player, filter) {
  switch (filter) {
    case 'karaoke': player.filters.setKaraoke(true); break;
    case 'timescale': player.filters.setTimescale(true, { speed: 1.2, pitch: 1.2 }); break;
    case 'tremolo': player.filters.setTremolo(true, { frequency: 4, depth: 0.75 }); break;
    case 'vibrato': player.filters.setVibrato(true, { frequency: 4, depth: 0.75 }); break;
    case 'rotation': player.filters.setRotation(true, { rotationHz: 0.2 }); break;
    case 'distortion': player.filters.setDistortion(true, { sinScale: 1, cosScale: 1 }); break;
    case 'channelmix': player.filters.setChannelMix(true, { leftToLeft: 0.5, leftToRight: 0.5, rightToLeft: 0.5, rightToRight: 0.5 }); break;
    case 'lowpass': player.filters.setLowPass(true, { smoothing: 0.5 }); break;
    case 'bassboost': player.filters.setBassboost(true, { value: 3 }); break;
    case 'nightcore': player.filters.setTimescale(true, { speed: 1.25, pitch: 1.25, rate: 1.0 }); break;
    case 'daycore': player.filters.setTimescale(true, { speed: 1.0, pitch: 0.8, rate: 1.0 }); break;
    default: return false;
  }
  return true;
}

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

   
    if (interaction.isStringSelectMenu() && interaction.customId === 'sonic_music_filter') {
      const setup = getMusicControlPanel(interaction.guildId);
      if (!setup || interaction.channelId !== setup.channel_id) {
        return interaction.reply({ content: 'This Sonic control panel is not configured here. Ask an administrator to run /setup.', flags: MessageFlags.Ephemeral });
      }
      const voiceMismatch = await buildVoiceSessionMismatch(client, interaction);
      if (voiceMismatch) return interaction.reply({ ...voiceMismatch, flags: MessageFlags.Ephemeral });
      const player = client.riffy?.players?.get(interaction.guildId);
      if (!player || player.destroyed) {
        return interaction.reply({ content: 'No active music player. Add a song in <#' + setup.channel_id + '> first.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferUpdate();
      const selected = interaction.values?.[0];
      try {
        if (selected === '__clear__') {
          await player.filters.clearFilters();
          await interaction.followUp({ content: '🧹 All audio filters have been cleared.', flags: MessageFlags.Ephemeral });
          await require('../utils/musicControlPanel').refreshMusicControlPanel(client, interaction.guildId, player).catch(() => {});
          return;
        }
        if (!await applySonicFilter(player, selected)) {
          await interaction.followUp({ content: 'That audio filter is not supported.', flags: MessageFlags.Ephemeral });
          return;
        }
        const label = SONIC_FILTER_OPTIONS.find(item => item.value === selected)?.label || selected;
        await interaction.followUp({ content: '🎛️ **' + label + '** filter applied successfully.', flags: MessageFlags.Ephemeral });
        await require('../utils/musicControlPanel').refreshMusicControlPanel(client, interaction.guildId, player).catch(() => {});
      } catch (error) {
        console.error('[ MUSIC PANEL ] Filter mixer failed:', error);
        await interaction.followUp({ content: 'Could not apply that filter. Check Lavalink and try again.', flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('sonic_music:')) {
      const setup = getMusicControlPanel(interaction.guildId);
      if (!setup || interaction.channelId !== setup.channel_id) {
        return interaction.reply({ content: 'This Sonic control panel is not configured here. Ask an administrator to run /setup.', flags: MessageFlags.Ephemeral });
      }
      const action = interaction.customId.split(':')[1];
      const player = client.riffy?.players?.get(interaction.guildId);
      const voiceMismatch = await buildVoiceSessionMismatch(client, interaction);
      if (voiceMismatch) return interaction.reply({ ...voiceMismatch, flags: MessageFlags.Ephemeral });
      if (action === 'join') {
        const voiceChannel = interaction.member?.voice?.channel;
        if (!voiceChannel) return interaction.reply({ content: 'Join a voice channel first, then press Join / Move.', flags: MessageFlags.Ephemeral });
        if (player && !player.destroyed) {
          player.setVoiceChannel?.(voiceChannel.id);
        } else {
          client.riffy.createConnection({ guildId: interaction.guildId, voiceChannel: voiceChannel.id, textChannel: setup.channel_id, deaf: true });
        }
        return interaction.reply({ content: 'Joined ' + voiceChannel + '.', flags: MessageFlags.Ephemeral });
      }
      if (!player || player.destroyed) {
        return interaction.reply({ content: 'No active music player. Add a song in <#' + setup.channel_id + '> first.', flags: MessageFlags.Ephemeral });
      }
      if (action === 'filters') {
        const menu = new StringSelectMenuBuilder()
          .setCustomId('sonic_music_filter')
          .setPlaceholder('Choose an audio effect')
          .addOptions(
            { label: 'Clear Filters', value: '__clear__', description: 'Remove all active audio effects' },
            ...SONIC_FILTER_OPTIONS.map(item => ({ label: item.label, value: item.value }))
          );
        return interaction.reply({
          content: '🎛️ **Sonic Filter Mixer**\nChoose an audio effect below. Your selection applies to the current player.',
          components: [new ActionRowBuilder().addComponents(menu)],
          flags: MessageFlags.Ephemeral
        });
      }
      await interaction.deferUpdate();
      const notify = content => interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
      try {
        switch (action) {
          case 'pause':
            await player.pause(!player.paused);
            await notify(player.paused ? 'Playback paused.' : 'Playback resumed.');
            break;
          case 'skip':
            player.stop();
            await notify('Skipped the current track.');
            break;
          case 'back':
            await player.seek(Math.max(0, Number(player.position || 0) - 10000));
            await notify('Moved back 10 seconds.');
            break;
          case 'forward':
            await player.seek(Math.min(Number(player.current?.info?.length || 0), Number(player.position || 0) + 10000));
            await notify('Moved forward 10 seconds.');
            break;
          case 'previous':
            await player.seek(0);
            await notify('Restarted the current track.');
            break;
          case 'queue': {
            const items = (player.queue || []).slice(0, 10).map((track, index) => (index + 1) + '. ' + (track.info?.title || 'Unknown track'));
            await notify('**Up Next**\\n' + (items.join('\\n') || 'Queue is empty.'));
            break;
          }
          case 'shuffle':
            if ((player.queue?.length || 0) < 2) return notify('Add at least two tracks before shuffling.');
            player.queue.shuffle();
            await notify('Queue shuffled.');
            break;
          case 'clear':
            player.queue.clear();
            await notify('Upcoming queue cleared.');
            break;
          case 'loop': {
            const next = player.loop && player.loop !== 'none' ? 'none' : 'track';
            player.setLoop(next);
            await notify(next === 'none' ? 'Loop disabled.' : 'Track loop enabled.');
            break;
          }
          case 'mute':
            player.setVolume(0);
            await notify('Volume muted.');
            break;
          case 'volume_down':
            player.setVolume(Math.max(0, Number(player.volume || 100) - 10));
            await notify('Volume: ' + player.volume + '%');
            break;
          case 'volume_reset':
            player.setVolume(100);
            await notify('Volume reset to 100%.');
            break;
          case 'volume_up':
            player.setVolume(Math.min(100, Number(player.volume || 100) + 10));
            await notify('Volume: ' + player.volume + '%');
            break;
          case 'max_volume':
            player.setVolume(100);
            await notify('Volume set to 100%.');
            break;
          case 'stop':
            player.queue.clear();
            player.stop();
            await notify('Playback stopped and the queue cleared.');
            break;
          case 'add':
            await notify('Use /play or ?play in <#' + setup.channel_id + '> to add a song.');
            break;
          case 'favorite': {
            const track = player.current?.info;
            if (!track?.uri) {
              await notify('No active track is available to add to Favorites.');
              break;
            }
            const playlistName = 'AutoFavourites';
            let favorites = await playlistCollection.findOne({
              name: playlistName,
              userId: interaction.user.id,
              serverId: interaction.guildId
            });
            if (!favorites) {
              await playlistCollection.insertOne({
                name: playlistName,
                songs: [],
                isPrivate: true,
                userId: interaction.user.id,
                serverId: interaction.guildId,
                serverName: interaction.guild.name
              });
              favorites = await playlistCollection.findOne({
                name: playlistName,
                userId: interaction.user.id,
                serverId: interaction.guildId
              });
            }
            const alreadySaved = (favorites?.songs || []).some(song => song.url === track.uri);
            if (!alreadySaved) {
              await playlistCollection.updateOne(
                { name: playlistName, userId: interaction.user.id, serverId: interaction.guildId },
                { $addToSet: { songs: { url: track.uri } } }
              );
            }
            await notify(alreadySaved
              ? '⭐ This track is already in your Favorites.'
              : '⭐ **' + String(track.title || 'Track').slice(0, 150) + '** added to your private Favorites playlist. Saved in SQLite.');
            break;
          }
          default:
            await notify('Unknown music control.');
        }
      } catch (error) {
        console.error('[ MUSIC PANEL ] Control failed:', error);
        await notify('That control could not be applied. Please try again.');
      }
      await require('../utils/musicControlPanel').refreshMusicControlPanel(client, interaction.guildId, client.riffy?.players?.get(interaction.guildId)).catch(() => {});
      return;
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
