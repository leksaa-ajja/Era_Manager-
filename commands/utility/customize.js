const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ContainerBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, MediaGalleryBuilder, EmbedBuilder, StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder
} = require('discord.js');
const { getEmoji, getButtonEmoji } = require('../../UI/emojis/emoji');
const { getClaimAccess } = require('../../sqlite');

const data = new SlashCommandBuilder()
  .setName('customize')
  .setDescription('Open the interactive server profile customizer');

// Adapted from the server-profile customization backend.
// Discord applies these style fields to the bot's profile in this guild only.
const typefaces = {
  Bangers: 1, BioRhyme: 2, Sakura: 3, Rounded: 4, Compagnon: 5, Modern: 6,
  Medieval: 7, Pixel: 8, Ribes: 9, Sinistre: 10, Default: 11, ZillaSlab: 12
};
const effects = ['Solid', 'Gradient', 'Neon', 'Toon', 'Pop', 'Glow'];
const effectIds = { Solid: 1, Gradient: 2, Neon: 3, Toon: 4, Pop: 5, Glow: 6 };
const palettes = {
  Lavender: 0xB57EDC, Ocean: 0x3498DB, Rose: 0xE84393,
  Emerald: 0x2ECC71, Sunset: 0xF39C12, Midnight: 0x5865F2
};
const styleState = new Map();

function btn(label,key,id,style=ButtonStyle.Secondary) {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const e = getButtonEmoji(key);
  if (e) b.setEmoji(e);
  return b;
}
function panel(g){const exp=Date.now()+300000,id=a=>'era_customize:'+g+':'+a+':'+exp;return new ContainerBuilder().addTextDisplayComponents(d=>d.setContent('## '+getEmoji('settings')+' Customize Me\nPersonalize **! ꜱᴏɴɪᴄ 💤** for this server only. Global profile and other servers will not change.')).addSeparatorComponents(s=>s).addTextDisplayComponents(d=>d.setContent('**Profile Customization**\nChoose an option below. This panel expires in 5 minutes.')).addActionRowComponents(new ActionRowBuilder().addComponents(btn('Set Avatar','member',id('avatar')),btn('Set Banner','welcome',id('banner')),btn('Nickname','owner',id('nickname')))).addActionRowComponents(new ActionRowBuilder().addComponents(btn('Style My Name','settings',id('style')),btn('About Me','info',id('bio')),btn('View My Avatar','help',id('view')))).addActionRowComponents(new ActionRowBuilder().addComponents(btn('Reset Profile','warning',id('reset'),ButtonStyle.Danger)));}
function getStyleState(guildId) {
  if (!styleState.has(guildId)) styleState.set(guildId, {
    typeface: 'Sakura', effect: 'Solid', palette: 'Lavender', custom_color: null
  });
  return styleState.get(guildId);
}
function colorOf(p) {
  if (p.custom_color && /^#[0-9A-F]{6}$/i.test(p.custom_color)) return Number.parseInt(p.custom_color.slice(1), 16);
  return palettes[p.palette] ?? palettes.Lavender;
}
function stylePanel(guild, p, name) {
  return new EmbedBuilder()
    .setColor(colorOf(p))
    .setAuthor({ name: '! ꜱᴏɴɪᴄ 💤 • Style My Name' })
    .setTitle('Name style preview')
    .setDescription(
      'Preview for ! ꜱᴏɴɪᴄ 💤 in this server:\n\n# ' + name +
      '\n\n**Typeface:** ' + p.typeface +
      '\n**Effect:** ' + p.effect +
      '\n**Colors:** ' + (p.custom_color || p.palette)
    )
    .addFields({
      name: 'Discord profile effects',
      value: 'These are actual Discord server-profile font, effect and color settings—not Unicode nickname substitutions. Discord may change support for these undocumented fields.'
    })
    .setFooter({ text: 'Only this server’s ! ꜱᴏɴɪᴄ 💤 profile is affected.' });
}
function styleComponents(guildId, ownerId, exp) {
  const id = action => 'era_style:' + guildId + ':' + action + ':' + exp + ':' + ownerId;
  const typefaceMenu = new StringSelectMenuBuilder()
    .setCustomId(id('typeface')).setPlaceholder('Choose a typeface')
    .addOptions(Object.keys(typefaces).map(name => new StringSelectMenuOptionBuilder().setLabel(name).setValue(name)));
  const effectMenu = new StringSelectMenuBuilder()
    .setCustomId(id('effect')).setPlaceholder('Choose an effect')
    .addOptions(effects.map(name => new StringSelectMenuOptionBuilder().setLabel(name).setValue(name)));
  const paletteMenu = new StringSelectMenuBuilder()
    .setCustomId(id('palette')).setPlaceholder('Choose a color palette')
    .addOptions(Object.keys(palettes).map(name => new StringSelectMenuOptionBuilder().setLabel(name).setValue(name)));
  const actions = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id('preview')).setLabel('Preview').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id('apply')).setLabel('Apply Style').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(id('custom')).setLabel('Custom Color').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id('surprise')).setLabel('Surprise Me').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(id('reset')).setLabel('Reset Style').setStyle(ButtonStyle.Danger)
  );
  return [
    new ActionRowBuilder().addComponents(typefaceMenu),
    new ActionRowBuilder().addComponents(effectMenu),
    new ActionRowBuilder().addComponents(paletteMenu),
    actions
  ];
}
function modal(g, a, e) {
  const m = new ModalBuilder().setCustomId('era_customize_modal:' + g + ':' + a + ':' + e);
  const add = (id,label,style,required,max,placeholder) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required);
    if (max) t.setMaxLength(max);
    if (placeholder) t.setPlaceholder(placeholder);
    m.addComponents(new ActionRowBuilder().addComponents(t));
  };
  if (a === 'avatar' || a === 'banner') {
    m.setTitle(a === 'avatar' ? 'Set Server Avatar' : 'Set Server Banner');
    add('url','Discord CDN image URL',TextInputStyle.Short,true,500,'https://cdn.discordapp.com/attachments/...');
  } else if (a === 'nickname') {
    m.setTitle('Set Nickname');
    add('name','New nickname',TextInputStyle.Short,true,32,'Enter nickname');
  } else if (a === 'color') {
    m.setTitle('Custom Name Color');
    add('color','Six-digit HEX color',TextInputStyle.Short,true,7,'#B57EDC');
  } else {
    m.setTitle('Edit About Me');
    add('bio','Server About Me',TextInputStyle.Paragraph,false,190,'Write a short bio');
  }
  return m;
}
function card(title,lines,image) {
  const c = new ContainerBuilder().addTextDisplayComponents(d => d.setContent('## ' + title));
  for (const line of lines) c.addSeparatorComponents(s => s).addTextDisplayComponents(d => d.setContent(line));
  if (image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(i => i.setURL(image)));
  return c;
}
async function reply(i,title,lines,image) {
  const content = '**' + title + '**\n' + lines.join('\n') + (image ? '\n' + image : '');
  if (i.deferred) return i.editReply({ content });
  if (i.replied) return i.followUp({ content, flags: MessageFlags.Ephemeral });
  return i.reply({ components: [card(title,lines,image)], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
}
async function allowed(i) {
  if (!i.inGuild()) { await reply(i,'Server Only',['Use this panel in a server.']); return false; }
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) {
    await reply(i,'Permission Required',['You need **Manage Nicknames** permission.']);
    return false;
  }
  return true;
}
function validDiscordImageUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' &&
      ['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname) &&
      !u.username && !u.password;
  } catch { return false; }
}
async function imageUri(raw) {
  if (!validDiscordImageUrl(raw)) throw Error('Use an HTTPS Discord CDN image URL.');
  const r = await fetch(raw, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw Error('Could not download image.');
  const mime = (r.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!['image/png','image/jpeg','image/webp','image/gif'].includes(mime)) throw Error('Image must be PNG, JPG, WEBP or GIF.');
  const b = Buffer.from(await r.arrayBuffer());
  if (!b.length || b.length > 8 * 1024 * 1024) throw Error('Image must be 8 MB or smaller.');
  return 'data:' + mime + ';base64,' + b.toString('base64');
}
async function updateGuildBotProfile(client, guildId, body, reason) {
  return client.rest.patch('/guilds/' + guildId + '/members/@me', {
    body,
    reason: reason || 'Server profile customized through ! ꜱᴏɴɪᴄ 💤'
  });
}
function currentBotName(i) {
  const me = i.guild.members.me;
  return me?.nickname || me?.user?.username || i.client.user.username;
}
async function showStyle(i, guildId, ownerId, exp) {
  const p = getStyleState(guildId);
  await i.reply({
    embeds: [stylePanel(i.guild, p, currentBotName(i))],
    components: styleComponents(guildId, ownerId, exp),
    flags: MessageFlags.Ephemeral
  });
}
function getErrorMessage(error) {
  return error?.rawError?.message || error?.message || 'Discord rejected the update.';
}

module.exports = {
  data,
  permissions: PermissionFlagsBits.ManageNicknames,
  run: async (c,i) => {
    if (!i.inGuild()) return reply(i,'Server Only',['Use this command inside a server.']);
    if (!getClaimAccess(i.user.id, 'special')) {
      return reply(i,'Special Access Required',['The **/customize** command is reserved for users with an active Special Access claim.','Claim Special Access from the Sonic 💤 access panel to unlock it.']);
    }
    return i.reply({ components: [panel(i.guildId)], flags: MessageFlags.IsComponentsV2 });
  },
  handleComponent: async (c,i) => {
    const isModal = i.isModalSubmit();
    const isStyleSelect = i.isStringSelectMenu() && i.customId.startsWith('era_style:');
    const isStyleButton = i.isButton() && i.customId.startsWith('era_style:');
    const isMainControl = (i.isButton() || isModal) &&
      (i.customId.startsWith('era_customize:') || i.customId.startsWith('era_customize_modal:'));
    if (!isMainControl && !isStyleSelect && !isStyleButton) return false;
    if (!getClaimAccess(i.user.id, 'special')) {
      if (!i.replied && !i.deferred) await i.reply({ content: 'This customization feature requires an active Special Access claim. Claim it from the Sonic 💤 access panel.', flags: MessageFlags.Ephemeral });
      return true;
    }

    const parts = i.customId.split(':');
    const main = isMainControl;
    const guildId = main ? parts[1] : parts[1];
    const action = main ? parts[2] : parts[2];
    const exp = Number(parts[3]);
    const ownerId = main ? null : parts[4];

    if (!i.inGuild() || guildId !== i.guildId || !Number.isFinite(exp) || Date.now() > exp) {
      if (!i.replied && !i.deferred) await i.reply({ content: 'Panel expired. Run /customize again.', flags: MessageFlags.Ephemeral });
      return true;
    }
    if ((ownerId && ownerId !== i.user.id) || (main && action && parts[0] === 'era_customize' && parts[1] === guildId && i.message?.interactionMetadata?.user?.id && i.message.interactionMetadata.user.id !== i.user.id)) {
      if (!i.replied && !i.deferred) await i.reply({ content: 'Only the person who opened this customization panel can use these controls.', flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!await allowed(i)) return true;

    if (isStyleSelect) {
      const p = getStyleState(guildId);
      const selected = i.values[0];
      const field = action;
      if (field === 'typeface' && Object.hasOwn(typefaces, selected)) p.typeface = selected;
      else if (field === 'effect' && effects.includes(selected)) p.effect = selected;
      else if (field === 'palette' && Object.hasOwn(palettes, selected)) { p.palette = selected; p.custom_color = null; }
      else return true;
      await i.update({ embeds: [stylePanel(i.guild,p,currentBotName(i))], components: styleComponents(guildId,i.user.id,exp) });
      return true;
    }

    if (isStyleButton) {
      const p = getStyleState(guildId);
      if (action === 'custom') {
        await i.showModal(modal(guildId,'color',exp));
        return true;
      }
      if (action === 'surprise') {
        const typefaceNames = Object.keys(typefaces);
        const paletteNames = Object.keys(palettes);
        p.typeface = typefaceNames[Math.floor(Math.random() * typefaceNames.length)];
        p.effect = effects[Math.floor(Math.random() * effects.length)];
        p.palette = paletteNames[Math.floor(Math.random() * paletteNames.length)];
        p.custom_color = null;
      } else if (action === 'reset') {
        p.typeface = 'Sakura'; p.effect = 'Solid'; p.palette = 'Lavender'; p.custom_color = null;
        await updateGuildBotProfile(c,guildId,{
          display_name_font_id: null, display_name_effect_id: null, display_name_colors: null
        });
      } else if (action === 'apply') {
        const name = currentBotName(i);
        const color = colorOf(p);
        const colors = p.effect === 'Gradient' ? [color,0xFFFFFF] :
          p.effect === 'Glow' ? [color,0x5865F2] : [color];
        await updateGuildBotProfile(c,guildId,{
          display_name_font_id: typefaces[p.typeface],
          display_name_effect_id: effectIds[p.effect],
          display_name_colors: colors
        });
        await i.update({
          embeds: [new EmbedBuilder().setColor(color).setTitle('Style applied')
            .setDescription('Discord display-name style applied to:\n\n**' + name + '**\n\nTypeface: **' + p.typeface + '** · Effect: **' + p.effect + '**')
            .setFooter({ text: 'Only this server’s bot profile was changed.' })],
          components: []
        });
        return true;
      } else if (action === 'preview') {
        // The embed previews the chosen settings; Discord renders the real effect on the member profile.
      } else return true;

      await i.update({ embeds: [stylePanel(i.guild,p,currentBotName(i))], components: styleComponents(guildId,i.user.id,exp) });
      return true;
    }

    if (!isModal) {
      if (action === 'style') {
        await showStyle(i, guildId, i.user.id, exp);
      } else if (action === 'view') {
        const me = i.guild.members.me || await i.guild.members.fetchMe().catch(() => null);
        const url = me && me.displayAvatarURL({ extension: 'png', size: 1024 });
        await reply(i,'! ꜱᴏɴɪᴄ 💤 Avatar',[me?.avatar ? 'Server-specific avatar.' : 'Global avatar fallback is being displayed.'],url);
      } else if (action === 'reset') {
        try {
          await updateGuildBotProfile(c,guildId,{
            nick: null, avatar: null, banner: null, bio: null,
            display_name_font_id: null, display_name_effect_id: null, display_name_colors: null
          },'Server profile reset by ' + i.user.tag);
          styleState.delete(guildId);
          await reply(i,'Profile Reset',['Nickname, avatar, banner, About Me and name styling reset for this server only.']);
        } catch (error) { await reply(i,'Reset Failed',[getErrorMessage(error)]); }
      } else {
        await i.showModal(modal(guildId,action,exp));
      }
      return true;
    }

    const fields = {};
    for (const key of ['url','name','bio','color']) {
      try { fields[key] = i.fields.getTextInputValue(key).trim(); } catch {}
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if (action === 'avatar' || action === 'banner') {
        await updateGuildBotProfile(c,guildId,{ [action]: await imageUri(fields.url) });
        await reply(i,'Profile Updated',['Server-specific ' + action + ' updated.','Only this server is affected.']);
      } else if (action === 'nickname') {
        if (!fields.name || Array.from(fields.name).length > 32) throw Error('Nickname must be 1–32 characters.');
        await updateGuildBotProfile(c,guildId,{ nick: fields.name });
        await reply(i,'Profile Updated',['New server nickname: **' + fields.name + '**','Only this server is affected.']);
      } else if (action === 'bio') {
        if (fields.bio.length > 190) throw Error('Bio must be 190 characters or fewer.');
        await updateGuildBotProfile(c,guildId,{ bio: fields.bio || '' });
        await reply(i,'Profile Updated',[fields.bio ? 'Server About Me updated.' : 'Server About Me cleared.','Only this server is affected.']);
      } else if (action === 'color') {
        if (!/^#[0-9A-F]{6}$/i.test(fields.color)) throw Error('Enter a six-digit HEX color such as #B57EDC.');
        const p = getStyleState(guildId);
        p.custom_color = fields.color.toUpperCase();
        await reply(i,'Custom Color Selected',['Color saved in this active style session. Return to Style My Name and press Apply Style.']);
      } else {
        throw Error('Unknown customization action.');
      }
    } catch (error) {
      await reply(i,'Update Failed',[getErrorMessage(error)]);
    }
    return true;
  }
};
