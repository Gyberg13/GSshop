import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ModerationService } from '../../services/moderation/moderationService.js';
import { logModerationAction } from '../../utils/moderation.js';

const BLACKLIST_ROLE_NAME = 'svartlistad';

export default {
    data: new SlashCommandBuilder()
        .setName('banna')
        .setDescription('Ta bort alla roller från en person och gör den svartlistad')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .setDMPermission(false)
        .addUserOption((o) => o.setName('person').setDescription('Vem ska svartlistas?').setRequired(true))
        .addStringOption((o) => o.setName('anledning').setDescription('Varför?').setMaxLength(400)),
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
        const reason = interaction.options.getString('anledning') || 'Ingen anledning angiven';

        if (!member) return fail('Personen finns inte på servern.');
        if (user.id === interaction.user.id) return fail('Du kan inte svartlista dig själv.');
        if (user.id === client.user.id) return fail('Du kan inte svartlista boten.');

        const role = guild.roles.cache.find((r) => r.name.toLowerCase() === BLACKLIST_ROLE_NAME);
        if (!role) return fail(`Det finns ingen roll som heter **${BLACKLIST_ROLE_NAME}**. Skapa den först.`);

        const botMember = guild.members.me;
        if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return fail('Boten saknar behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
        }
        if (botMember.roles.highest.comparePositionTo(role) <= 0) {
            return fail(`Flytta botens roll ovanför **${role.name}** i serverinställningarna.`, ErrorTypes.PERMISSION);
        }

        // Throws if the target's top role is not below both the moderator's and the bot's.
        ModerationService.assertModerationHierarchy(interaction.member, member, 'blacklist');

        // Discord manages some roles itself (e.g. Server Booster); they can't be removed.
        const kept = member.roles.cache.filter((r) => r.managed);
        const removed = member.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.id !== role.id);

        // One call, so the member is never left with only some of the changes.
        await member.roles.set(
            [...kept.keys(), role.id],
            `Svartlistad av ${interaction.user.tag}: ${reason}`,
        );

        let caseId = null;
        try {
            caseId = await logModerationAction({
                client,
                guild,
                event: {
                    action: 'Member Blacklisted',
                    target: `${user.tag} (${user.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason,
                    metadata: {
                        userId: user.id,
                        moderatorId: interaction.user.id,
                        removedRoles: removed.map((r) => r.id),
                    },
                },
            });
        } catch (error) {
            logger.warn(`Could not log blacklist of ${user.id}: ${error.message}`);
        }

        const removedList = removed.map((r) => r.name).join(', ').slice(0, 1000) || 'inga';
        const keptNote = kept.size ? `\n**Kunde inte tas bort:** ${kept.map((r) => r.name).join(', ')}` : '';

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [
                successEmbed(
                    `${user.tag} är nu svartlistad`,
                    `**Anledning:** ${reason}\n**Borttagna roller:** ${removedList}${keptNote}${caseId ? `\n**Ärende:** #${caseId}` : ''}`,
                ),
            ],
        });
    },
};
