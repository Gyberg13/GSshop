import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { successEmbed } from './embeds.js';
import { logger } from './logger.js';
import { ErrorTypes, replyUserError } from './errorHandler.js';
import { InteractionHelper } from './interactionHelper.js';
import { logModerationAction } from './moderation.js';

/** Builds /geroll (action 'add') and /tabortroll (action 'remove'). */
export function createRoleCommand({ name, description, action }) {
    const adding = action === 'add';

    return {
        data: new SlashCommandBuilder()
            .setName(name)
            .setDescription(description)
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
            .setDMPermission(false)
            .addUserOption((o) => o.setName('person').setDescription('Vilken person?').setRequired(true))
            .addRoleOption((o) => o.setName('roll').setDescription('Vilken roll?').setRequired(true)),
        category: 'moderation',
        slashOnly: true,

        async execute(interaction, config, client) {
            if (!(await InteractionHelper.safeDefer(interaction))) return;

            const fail = (message, type = ErrorTypes.VALIDATION) => replyUserError(interaction, { type, message });

            if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
                return fail('Du behöver behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
            }

            const { guild } = interaction;
            const user = interaction.options.getUser('person');
            const member = interaction.options.getMember('person');
            const role = guild.roles.cache.get(interaction.options.getRole('roll').id);

            if (!member) return fail('Personen finns inte på servern.');
            if (!role || role.id === guild.id) return fail('Den rollen går inte att ge eller ta bort.');
            if (role.managed) return fail(`**${role.name}** hanteras av Discord och går inte att ge eller ta bort.`);

            const botMember = guild.members.me;
            if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
                return fail('Boten saknar behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
            }
            if (botMember.roles.highest.comparePositionTo(role) <= 0) {
                return fail(`Flytta botens roll ovanför **${role.name}** i serverinställningarna.`, ErrorTypes.PERMISSION);
            }
            // Nobody may hand out or take away a role at or above their own highest one.
            if (guild.ownerId !== interaction.user.id && interaction.member.roles.highest.comparePositionTo(role) <= 0) {
                return fail(`**${role.name}** måste ligga under din högsta roll.`, ErrorTypes.PERMISSION);
            }

            const hasRole = member.roles.cache.has(role.id);
            if (adding && hasRole) return fail(`${user.tag} har redan rollen **${role.name}**.`);
            if (!adding && !hasRole) return fail(`${user.tag} har inte rollen **${role.name}**.`);

            await member.roles[action](role, `/${name} av ${interaction.user.tag}`);

            try {
                await logModerationAction({
                    client,
                    guild,
                    event: {
                        action: adding ? 'Role Added' : 'Role Removed',
                        target: `${user.tag} (${user.id})`,
                        executor: `${interaction.user.tag} (${interaction.user.id})`,
                        reason: `Roll: ${role.name}`,
                        metadata: { userId: user.id, moderatorId: interaction.user.id, roleId: role.id },
                    },
                });
            } catch (error) {
                logger.warn(`Could not log /${name} for ${user.id}: ${error.message}`);
            }

            await InteractionHelper.safeEditReply(interaction, {
                embeds: [
                    successEmbed(
                        adding ? 'Roll tillagd' : 'Roll borttagen',
                        `${user.tag} ${adding ? 'har fått' : 'har inte längre'} rollen **${role.name}**.`,
                    ),
                ],
            });
        },
    };
}
