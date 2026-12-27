import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
} from 'discord.js';
import { infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logModerationAction } from '../../utils/moderation.js';

const COLOURS = {
    röd: 0xe74c3c,
    orange: 0xe67e22,
    gul: 0xf1c40f,
    grön: 0x2ecc71,
    turkos: 0x1abc9c,
    ljusblå: 0x5dade2,
    blå: 0x3498db,
    lila: 0x9b59b6,
    rosa: 0xff69b4,
    brun: 0x8b5a2b,
    vit: 0xffffff,
    grå: 0x95a5a6,
    // Discord treats pure 0 as "no colour".
    svart: 0x010101,
};

// Discord allows at most 25 options in a menu.
const PERMISSIONS = [
    ['Administrator', 'Administratör (allt)'],
    ['ViewChannel', 'Se kanaler'],
    ['SendMessages', 'Skicka meddelanden'],
    ['ReadMessageHistory', 'Läsa meddelandehistorik'],
    ['AddReactions', 'Lägga till reaktioner'],
    ['AttachFiles', 'Bifoga filer'],
    ['EmbedLinks', 'Bädda in länkar'],
    ['UseExternalEmojis', 'Använda externa emojis'],
    ['MentionEveryone', 'Nämna @everyone'],
    ['CreateInstantInvite', 'Skapa inbjudningar'],
    ['ChangeNickname', 'Byta sitt smeknamn'],
    ['Connect', 'Ansluta till röstkanaler'],
    ['Speak', 'Prata i röstkanaler'],
    ['Stream', 'Dela skärm och video'],
    ['ManageMessages', 'Hantera meddelanden'],
    ['ManageChannels', 'Hantera kanaler'],
    ['ManageRoles', 'Hantera roller'],
    ['ManageNicknames', 'Hantera smeknamn'],
    ['ManageGuild', 'Hantera servern'],
    ['ModerateMembers', 'Ge timeout'],
    ['KickMembers', 'Sparka medlemmar'],
    ['BanMembers', 'Banna medlemmar'],
    ['MuteMembers', 'Stänga av andras mikrofon'],
    ['MoveMembers', 'Flytta medlemmar'],
    ['ViewAuditLog', 'Se granskningsloggen'],
];

function parseColour(input) {
    const value = input.trim().toLowerCase();
    if (Object.hasOwn(COLOURS, value)) return COLOURS[value];
    const hex = /^#?([0-9a-f]{6})$/.exec(value);
    return hex ? parseInt(hex[1], 16) || COLOURS.svart : null;
}

function isSingleEmoji(value) {
    return [...new Intl.Segmenter().segment(value)].length === 1
        && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(value);
}

export default {
    data: new SlashCommandBuilder()
        .setName('skaparoll')
        .setDescription('Skapa en ny roll')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .setDMPermission(false)
        .addStringOption((o) => o.setName('namn').setDescription('Vad ska rollen heta?').setRequired(true).setMaxLength(90))
        .addStringOption((o) =>
            o.setName('färg').setDescription('Välj en färg, eller skriv en hexkod som #ff8800').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('emoji').setDescription('Emoji som visas vid namnet').setMaxLength(16)),
    category: 'moderation',
    slashOnly: true,

    async autocomplete(interaction) {
        const typed = interaction.options.getFocused().trim().toLowerCase();
        const matches = Object.keys(COLOURS)
            .filter((name) => name.startsWith(typed))
            .map((name) => ({ name, value: name }));
        if (parseColour(typed) !== null && !Object.hasOwn(COLOURS, typed)) matches.unshift({ name: typed, value: typed });
        await interaction.respond(matches.slice(0, 25));
    },

    async execute(interaction, config, client) {
        if (!(await InteractionHelper.safeDefer(interaction))) return;

        const fail = (message, type = ErrorTypes.VALIDATION) => replyUserError(interaction, { type, message });

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
            return fail('Du behöver behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
        }

        const { guild } = interaction;
        const botMember = guild.members.me;
        if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return fail('Boten saknar behörigheten **Hantera roller**.', ErrorTypes.PERMISSION);
        }

        const name = interaction.options.getString('namn').trim();
        const colour = parseColour(interaction.options.getString('färg'));
        const emoji = interaction.options.getString('emoji')?.trim();

        if (!name) return fail('Rollen behöver ett namn.');
        if (colour === null) return fail('Okänd färg. Välj en ur listan eller skriv en hexkod som `#ff8800`.');
        if (emoji && !isSingleEmoji(emoji)) return fail('Skriv **en** vanlig emoji. Serverns egna emojis går inte att använda.');

        // Role icons need boost level 2. Without them the emoji goes into the name.
        const useIcon = Boolean(emoji) && guild.features.includes('ROLE_ICONS');
        const roleName = emoji && !useIcon ? `${emoji} ${name}` : name;

        // Nobody can grant a permission that they or the bot don't have.
        const allowed = PERMISSIONS.filter(([flag]) =>
            interaction.memberPermissions.has(PermissionFlagsBits[flag])
            && botMember.permissions.has(PermissionFlagsBits[flag]));

        const rows = [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('skaparoll_none').setLabel('Inga behörigheter').setStyle(ButtonStyle.Secondary),
            ),
        ];
        if (allowed.length) {
            rows.unshift(new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('skaparoll_perms')
                    .setPlaceholder('Välj behörigheter')
                    .setMinValues(1)
                    .setMaxValues(allowed.length)
                    .addOptions(allowed.map(([value, label]) => ({ label, value }))),
            ));
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [infoEmbed(`Ny roll: ${roleName}`, 'Vilka behörigheter ska rollen ha? Rollen skapas när du har valt.')],
            components: rows,
        });

        let choice;
        try {
            const message = await interaction.fetchReply();
            choice = await message.awaitMessageComponent({
                filter: (i) => i.user.id === interaction.user.id,
                time: 120_000,
            });
        } catch {
            return InteractionHelper.safeEditReply(interaction, {
                embeds: [warningEmbed('Tiden gick ut', 'Ingen roll skapades. Kör /skaparoll igen.')],
                components: [],
            });
        }
        await choice.deferUpdate();

        const chosen = choice.isStringSelectMenu() ? allowed.filter(([flag]) => choice.values.includes(flag)) : [];

        const role = await guild.roles.create({
            name: roleName,
            colors: { primaryColor: colour },
            permissions: chosen.map(([flag]) => PermissionFlagsBits[flag]),
            ...(useIcon && { unicodeEmoji: emoji }),
            reason: `/skaparoll av ${interaction.user.tag}`,
        });

        try {
            await logModerationAction({
                client,
                guild,
                event: {
                    action: 'Role Created',
                    target: `${role.name} (${role.id})`,
                    executor: `${interaction.user.tag} (${interaction.user.id})`,
                    reason: `Behörigheter: ${chosen.map(([, label]) => label).join(', ') || 'inga'}`,
                    metadata: { moderatorId: interaction.user.id, roleId: role.id },
                },
            });
        } catch (error) {
            logger.warn(`Could not log creation of role ${role.id}: ${error.message}`);
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [
                successEmbed(
                    'Roll skapad',
                    `<@&${role.id}>\n**Behörigheter:** ${chosen.map(([, label]) => label).join(', ') || 'inga'}`,
                ),
            ],
            components: [],
        });
    },
};
