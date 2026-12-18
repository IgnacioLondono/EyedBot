const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const config = require('../config');
const {
    ACTIONS,
    getActionMeta,
    fetchInteractionGif,
    createReturnComponents,
    incrementMentionCount,
    setInteractionFooter
} = require('./fun-return');

function describeAction(meta, actor, target) {
    if (target) return meta.line(actor, target);
    if (typeof meta.selfLine === 'function') return meta.selfLine(actor);
    return meta.line(actor, actor);
}

async function executeSocialAction(interaction, action) {
    const meta = getActionMeta(action);
    if (!meta?.line) {
        return interaction.reply({
            content: 'Esa acción no está disponible.',
            flags: 64
        });
    }

    await interaction.deferReply();
    const user = interaction.options.getUser('usuario');

    try {
        const mediaPromise = fetchInteractionGif(action);
        const countsPromise = user
            ? incrementMentionCount(action, interaction.guild?.id || null, user.id)
                .catch(() => ({ total: null, actionCount: null }))
            : Promise.resolve(null);
        const [media, counts] = await Promise.all([mediaPromise, countsPromise]);

        if (!media?.url) {
            return interaction.editReply({
                embeds: [new EmbedBuilder().setColor('#FF0000').setTitle('❌ Error').setDescription('No se pudo obtener el GIF.')]
            });
        }

        const embed = new EmbedBuilder()
            .setColor(config.embedColor)
            .setTitle(meta.title)
            .setDescription(describeAction(meta, `${interaction.user}`, user ? `${user}` : null))
            .setImage(media.url);

        if (user && Number.isFinite(counts?.total) && Number.isFinite(counts?.actionCount)) {
            embed.addFields({
                name: '📊 Conteo',
                value: `Menciones a ${user}: **${counts.total}** total (**${counts.actionCount}** en ${action})`,
                inline: false
            });
        }

        setInteractionFooter(embed, interaction.user.tag, media.source);
        const components = user ? createReturnComponents(action, interaction.user.id, user.id) : [];
        return interaction.editReply({ embeds: [embed], components });
    } catch {
        return interaction.editReply({
            embeds: [new EmbedBuilder().setColor('#FF0000').setTitle('❌ Error').setDescription('No se pudo obtener el GIF.')]
        });
    }
}

function createSocialCommand(action) {
    const meta = getActionMeta(action);
    if (!meta?.line) {
        throw new Error(`Accion social desconocida: ${action}`);
    }

    return {
        data: new SlashCommandBuilder()
            .setName(action)
            .setDescription(meta.description)
            .addUserOption((option) => option
                .setName('usuario')
                .setDescription(meta.option)
                .setRequired(meta.required !== false)),
        cooldown: 3,
        async execute(interaction) {
            return executeSocialAction(interaction, action);
        }
    };
}

/** Un solo slash `/accion <sub>` para caber en el límite de 100 de Discord. */
function createSocialGroupCommand() {
    const data = new SlashCommandBuilder()
        .setName('accion')
        .setDescription('Acciones sociales con GIF (abrazo, beso, etc.)');

    for (const [action, meta] of Object.entries(ACTIONS)) {
        data.addSubcommand((sub) => {
            sub.setName(action).setDescription(meta.description);
            sub.addUserOption((option) => option
                .setName('usuario')
                .setDescription(meta.option)
                .setRequired(meta.required !== false));
            return sub;
        });
    }

    return {
        data,
        cooldown: 3,
        async execute(interaction) {
            const action = interaction.options.getSubcommand(true);
            return executeSocialAction(interaction, action);
        }
    };
}

module.exports = {
    createSocialCommand,
    createSocialGroupCommand,
    executeSocialAction
};
