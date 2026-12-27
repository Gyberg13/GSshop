import { AttachmentBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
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
        .addStringOption(o => o.setName('extra-info').setDescription('Valfritt: något mer köparen bör veta').setMaxLength(1000)),

    // A prefix message can't fill in the image option.
    slashOnly: true,

    async execute(interaction) {
        const image = interaction.options.getAttachment('bild');
        const extension = IMAGE_EXTENSIONS[image.contentType?.split(';')[0]];

        if (!extension || image.size > MAX_IMAGE_BYTES) {
            await InteractionHelper.safeReply(interaction, {
                content: '❌ Bilden måste vara PNG, JPG, GIF eller WEBP och högst 10 MB.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        if (!(await InteractionHelper.safeDefer(interaction))) return;

        const fileName = `bild.${extension}`;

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
            image: { url: `attachment://${fileName}` },
            footer: { text: '⭐ GS SHOP • Tack för att du handlar hos oss! 💛' },
            timestamp: new Date().toISOString(),
        };

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [embed],
            files: [new AttachmentBuilder(image.url, { name: fileName })],
        });
    },
};
