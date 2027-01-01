import { AttachmentBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// bild is required, the others are optional.
const IMAGE_OPTIONS = ['bild', 'bild2', 'bild3'];
const MEMBER_ROLE_NAME = 'medlem';
// Discord shows embeds that share a url as one embed with an image gallery.
const GALLERY_URL = 'https://discord.com';
const IMAGE_EXTENSIONS = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
};

export default {
    data: new SlashCommandBuilder()
        .setName('sälj')
        .setDescription('Lägg upp en vara till salu')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .setDMPermission(false)
        .addStringOption(o => o.setName('namn').setDescription('Varans namn').setMaxLength(200).setRequired(true))
        .addStringOption(o => o.setName('pris').setDescription('Varans pris, t.ex. 50 kr').setMaxLength(100).setRequired(true))
        .addStringOption(o => o.setName('filstorlek').setDescription('Filens storlek, t.ex. 25 MB').setMaxLength(100).setRequired(true))
        .addAttachmentOption(o => o.setName('bild').setDescription('Bild på varan').setRequired(true))
        // Optional options must come after the required ones.
        .addStringOption(o => o.setName('extra-info').setDescription('Valfritt: något mer köparen bör veta').setMaxLength(1000))
        .addAttachmentOption(o => o.setName('bild2').setDescription('Valfritt: en bild till'))
        .addAttachmentOption(o => o.setName('bild3').setDescription('Valfritt: en bild till')),

    // A prefix message can't fill in the image option.
    slashOnly: true,

    async execute(interaction) {
        const images = IMAGE_OPTIONS.map(name => interaction.options.getAttachment(name)).filter(Boolean);
        const extensions = images.map(image => IMAGE_EXTENSIONS[image.contentType?.split(';')[0]]);

        if (images.some((image, i) => !extensions[i] || image.size > MAX_IMAGE_BYTES)) {
            await InteractionHelper.safeReply(interaction, {
                content: '❌ Varje bild måste vara PNG, JPG, GIF eller WEBP och högst 10 MB.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        // The listing is sent as a normal message: a mention added by editing a reply notifies nobody.
        if (!(await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral }))) return;

        const fileNames = extensions.map((extension, i) => `bild${i + 1}.${extension}`);
        const role = interaction.guild.roles.cache.find(r => r.name.toLowerCase() === MEMBER_ROLE_NAME);

        const extraInfo = interaction.options.getString('extra-info')?.trim();

        // A plain object, because createEmbed removes emojis and footers.
        const embed = {
            color: 0xf1c40f,
            description: '# 🛒✨ GS SHOP ✨🛒\n🔥 **Ny vara till salu!** 🔥\n━━━━━━━━━━━━━━━━━━━━',
            fields: [
                { name: '📦 Namn', value: `**${interaction.options.getString('namn')}**` },
                { name: '💰 Pris', value: `💵 ${interaction.options.getString('pris')}`, inline: true },
                { name: '💾 Filstorlek', value: `📁 ${interaction.options.getString('filstorlek')}`, inline: true },
                ...(extraInfo ? [{ name: '📝 Extra info', value: `💡 ${extraInfo}` }] : []),
                { name: '━━━━━━━━━━━━━━━━━━━━', value: '🎫 **Sugen på att köpa?**\nÖppna en ticket 📩 eller sätt dig i väntrummet ⏳' },
            ],
            url: GALLERY_URL,
            image: { url: `attachment://${fileNames[0]}` },
            footer: { text: '⭐ GS SHOP • Tack för att du handlar hos oss! 💛' },
            timestamp: new Date().toISOString(),
        };

        try {
            await interaction.channel.send({
                ...(role ? { content: `<@&${role.id}>`, allowedMentions: { roles: [role.id] } } : {}),
                embeds: [embed, ...fileNames.slice(1).map(name => ({ url: GALLERY_URL, image: { url: `attachment://${name}` } }))],
                files: images.map((image, i) => new AttachmentBuilder(image.url, { name: fileNames[i] })),
            });
        } catch (error) {
            logger.error('Failed to post sale listing:', error);
            await InteractionHelper.safeEditReply(interaction, {
                content: '❌ Kunde inte lägga upp varan. Kolla att boten får skriva och bifoga filer i den här kanalen.',
            });
            return;
        }

        let content = '✅ Varan är upplagd!';
        if (!role) {
            content += `\n⚠️ Ingen taggades: det finns ingen roll som heter "${MEMBER_ROLE_NAME}".`;
        } else if (!role.mentionable && !interaction.channel.permissionsFor(interaction.guild.members.me)?.has(PermissionFlagsBits.MentionEveryone)) {
            content += `\n⚠️ Medlemmarna fick ingen notis: gör rollen ${role.name} taggbar, eller ge boten "Nämn @everyone".`;
        }
        await InteractionHelper.safeEditReply(interaction, { content });
    },
};
