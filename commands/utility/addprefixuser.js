const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../../config.js');
const { grantPrefixUser } = require('../../mongodb.js');

const data = new SlashCommandBuilder()
    .setName('addprefixuser')
    .setDescription('Grant a user permission to use commands without a prefix')
    .addUserOption(option =>
        option.setName('user')
            .setDescription('User who should receive no-prefix access')
            .setRequired(true)
    );

module.exports = {
    data,
    ownerOnly: true,
    run: async (client, interaction) => {
        const owners = Array.isArray(config.ownerID) ? config.ownerID : [];
        if (!owners.includes(interaction.user.id)) {
            return interaction.reply({
                content: 'Only the bot owner can use this command.',
                flags: MessageFlags.Ephemeral
            });
        }

        const user = interaction.options.getUser('user');
        if (!user || user.bot) {
            return interaction.reply({
                content: 'Please select a valid non-bot user.',
                flags: MessageFlags.Ephemeral
            });
        }

        const result = await grantPrefixUser(interaction.guildId, user.id);
        const persistenceNote = result.persisted
            ? 'Access is saved and will remain after restarts.'
            : 'Access is active for this session, but MongoDB is unavailable so it may not survive a restart.';

        return interaction.reply({
            content: `✅ ${user} has been granted no-prefix command access in this server.\n${persistenceNote}`,
            flags: MessageFlags.Ephemeral
        });
    }
};
