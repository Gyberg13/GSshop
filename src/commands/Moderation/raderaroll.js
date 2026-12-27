import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { successEmbed, warningEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logModerationAction } from '../../utils/moderation.js';

export default {
    data: new SlashCommandBuilder()
        .setName('raderaroll')
        .setDescription('Radera en roll från servern')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .setDMPermission(false)
        .addRoleOption((o) => o.setName('roll').setDescription('Vilken roll ska raderas?').setRequired(true)),
    category: 'moderation',
    slashOnly: true,

    async execute(interaction, config, client) {
        if (!(await InteractionHelper.safeDefer(interaction))) return;

        const fail = (message, type = ErrorTypes.VALIDATION) => replyUserError(interaction, { type, message });

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
            return fail('Du behöver behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
        }

        const { guild } = interaction;
        const role = guild.roles.cache.get(interaction.options.getRole('roll').id);

        if (!role || role.id === guild.id) return fail('Den rollen går inte att radera.');
        if (role.managed) return fail(`**${role.name}** hanteras av Discord och går inte att radera.`);

        const botMember = guild.members.me;
        if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return fail('Boten saknar behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
        }
        if (botMember.roles.highest.comparePositionTo(role) <= 0) {
            return fail(`Flytta botens roll ovanför **${role.name}** i serverinställningarna.`, ErrorTypes.PERMISSION);
        }
        if (guild.ownerId !== interaction.user.id && interaction.member.roles.highest.comparePositionTo(role) <= 0) {
            return fail(`**${role.name}** måste ligga under din högsta roll.`, ErrorTypes.PERMISSION);
        }

        // Deleting can't be undone, so ask first.
        await InteractionHelper.safeEditReply(interaction, {
            embeds: [warningEmbed(`Radera ${role.name}?`, 'Alla som har rollen förlorar den. Det går inte att ångra.')],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('raderaroll_yes').setLabel('Radera').setStyle(ButtonStyle.Danger),
                    new ButtonBuilder().setCustomId('raderaroll_no').setLabel('Avbryt').setStyle(ButtonStyle.Secondary),
                ),
            ],
        });

        let choice = null;
        try {
            const message = await interaction.fetchReply();
            choice = await message.awaitMessageComponent({
                filter: (i) => i.user.id === interaction.user.id,
                time: 60_000,
            });
            await choice.deferUpdate();
        } catch {
            // No answer in time counts as cancel.
        }

        if (choice?.customId !== 'raderaroll_yes') {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [warningEmbed('Avbrutet', `**${role.name}** finns kvar.`)],
                components: [],
            });
        }

        const { name, id } = role;
        await role.delete(`/raderaroll av ${interaction.user.tag}`);

        try {
            await logModerationAction({
                client,
                guild,
                event: {
                    action: 'Role Deleted',
                    target: `${name} (${id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason: 'Raderad med /raderaroll',
                    metadata: { moderatorId: interaction.user.id, roleId: id },
                },
            });
        } catch (error) {
            logger.warn(`Could not log deletion of role ${id}: ${error.message}`);
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed('Roll raderad', `**${name}** är borttagen från servern.`)],
            components: [],
        });
    },
};
