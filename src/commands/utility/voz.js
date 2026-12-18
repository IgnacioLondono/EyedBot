'use strict';

const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionsBitField,
    ChannelType,
    PermissionFlagsBits
} = require('discord.js');
const config = require('../../config');
const Embeds = require('../../utils/embeds');
const tempVoiceStore = require('../../utils/temp-voice-store');
const { sanitizeChannelName } = require('../../events/temp-voice');
const { CREATE_BUTTON_PREFIX } = require('../../events/temp-voice-constants');
const { isTempVoiceProtectedFromOwnerKick } = require('../../utils/temp-voice-protected-users');

function isChannelPrivate(channel, guildId) {
    const everyoneOverwrite = channel.permissionOverwrites.cache.get(guildId);
    if (!everyoneOverwrite) return false;
    return everyoneOverwrite.deny.has(PermissionsBitField.Flags.Connect)
        || everyoneOverwrite.deny.has(PermissionsBitField.Flags.ViewChannel);
}

async function getOwnedTempChannel(interaction) {
    const guild = interaction.guild;
    if (!guild) return { error: 'Este comando solo funciona dentro de un servidor.' };

    const channelId = await tempVoiceStore.getActiveChannelId(guild.id, interaction.user.id);
    if (!channelId) {
        return { error: 'No tienes un canal temporal activo. Entra primero al canal creador.' };
    }

    const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildVoice) {
        await tempVoiceStore.clearActiveChannel(guild.id, interaction.user.id, channelId);
        return { error: 'Tu canal temporal ya no existe. Entra de nuevo al canal creador.' };
    }

    const ownerId = await tempVoiceStore.getOwnerByChannelId(guild.id, channel.id);
    if (String(ownerId || '') !== String(interaction.user.id)) {
        return { error: 'No eres el dueño del canal temporal actual.' };
    }

    return { channel };
}

async function runNombre(interaction) {
    const rawName = interaction.options.getString('nombre');

    if (!rawName) {
        const previewDefault = `Canal de ${interaction.user.username}`;
        const actionRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`${CREATE_BUTTON_PREFIX}${interaction.guildId}`)
                .setLabel('Crear Con Nombre Personalizado')
                .setStyle(ButtonStyle.Primary)
        );

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(config.embedColor)
                    .setTitle('🎧 Crea Tu Canal Temporal')
                    .setDescription(
                        [
                            'Pulsa **Crear Con Nombre Personalizado** para abrir la pantalla de nombre.',
                            `Si lo dejas vacío, se usará **${previewDefault}**.`
                        ].join('\n')
                    )
            ],
            components: [actionRow],
            flags: 64
        });
    }

    const lowered = String(rawName).trim().toLowerCase();
    if (['reset', 'reiniciar', 'default'].includes(lowered)) {
        await tempVoiceStore.setUserCustomName(interaction.guildId, interaction.user.id, '');
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(config.embedColor)
                    .setTitle('✅ Nombre reiniciado')
                    .setDescription('Volverás a usar el formato automático Canal de {username}.')
            ],
            flags: 64
        });
    }

    const safeName = sanitizeChannelName(rawName || '');
    if (!safeName) {
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Nombre inválido')
                    .setDescription('Escribe un nombre válido para tu canal temporal.')
            ],
            flags: 64
        });
    }

    await tempVoiceStore.setUserCustomName(interaction.guildId, interaction.user.id, safeName);
    return interaction.reply({
        embeds: [
            new EmbedBuilder()
                .setColor(config.embedColor)
                .setTitle('🎧 Nombre guardado')
                .setDescription(`Tu próximo canal temporal se llamará **${safeName}**.`)
        ],
        flags: 64
    });
}

async function runPrivado(interaction) {
    const activate = interaction.options.getBoolean('activar', true);
    const lookup = await getOwnedTempChannel(interaction);
    if (lookup.error) {
        return interaction.reply({ content: lookup.error, flags: 64 });
    }

    const { channel } = lookup;
    const guildId = interaction.guild.id;

    try {
        if (activate) {
            await channel.permissionOverwrites.edit(guildId, {
                ViewChannel: true,
                Connect: false,
                SendMessages: true,
                AttachFiles: true,
                EmbedLinks: true,
                ReadMessageHistory: true,
                Speak: true,
                Stream: true,
                UseVAD: true
            });

            await channel.permissionOverwrites.edit(interaction.user.id, {
                ViewChannel: true,
                Connect: true,
                Speak: true,
                Stream: true,
                UseVAD: true,
                SendMessages: true,
                AttachFiles: true,
                EmbedLinks: true,
                ReadMessageHistory: true,
                MoveMembers: true,
                MuteMembers: true,
                DeafenMembers: true,
                ManageChannels: false
            });

            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(config.embedColor)
                        .setTitle('🔒 Canal privado activado')
                        .setDescription(
                            'Tu canal temporal ahora es privado. Usa `/voz invitar` para dar acceso. Quien ya está dentro puede seguir chateando y transmitiendo.'
                        )
                ],
                flags: 64
            });
        }

        await channel.permissionOverwrites.edit(guildId, {
            ViewChannel: true,
            Connect: null,
            SendMessages: true,
            AttachFiles: true,
            EmbedLinks: true,
            ReadMessageHistory: true,
            Speak: true,
            Stream: true,
            UseVAD: true
        }).catch(async () => {
            await channel.permissionOverwrites.delete(guildId).catch(() => null);
        });

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(config.embedColor)
                    .setTitle('🔓 Canal público activado')
                    .setDescription('Tu canal temporal volvió a modo público.')
            ],
            flags: 64
        });
    } catch (error) {
        console.error('Error en /voz privado:', error);
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Error')
                    .setDescription('No pude cambiar la privacidad del canal. Revisa permisos del bot.')
            ],
            flags: 64
        });
    }
}

async function runInvitar(interaction) {
    const lookup = await getOwnedTempChannel(interaction);
    if (lookup.error) {
        return interaction.reply({ content: lookup.error, flags: 64 });
    }

    const { channel } = lookup;
    const targetUser = interaction.options.getUser('usuario', true);

    if (targetUser.bot) {
        return interaction.reply({ content: 'No puedes invitar bots con este comando.', flags: 64 });
    }
    if (targetUser.id === interaction.user.id) {
        return interaction.reply({ content: 'Ya tienes acceso a tu propio canal.', flags: 64 });
    }
    if (!isChannelPrivate(channel, interaction.guild.id)) {
        return interaction.reply({
            content: 'Primero debes bloquear tu canal con `/voz privado`.',
            flags: 64
        });
    }

    const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
        return interaction.reply({ content: 'No pude encontrar ese usuario en el servidor.', flags: 64 });
    }

    try {
        await channel.permissionOverwrites.edit(targetMember.id, {
            ViewChannel: true,
            Connect: true,
            Speak: true,
            Stream: true,
            UseVAD: true,
            SendMessages: true,
            AttachFiles: true,
            EmbedLinks: true,
            ReadMessageHistory: true
        });

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(config.embedColor)
                    .setTitle('Usuario invitado')
                    .setDescription(
                        `Ahora **${targetMember.user.tag}** puede entrar a tu canal privado y enviar mensajes/archivos.`
                    )
            ],
            flags: 64
        });
    } catch (error) {
        console.error('Error en /voz invitar:', error);
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('Error')
                    .setDescription('No pude invitar al usuario. Revisa permisos del bot.')
            ],
            flags: 64
        });
    }
}

async function runQuitar(interaction) {
    const lookup = await getOwnedTempChannel(interaction);
    if (lookup.error) {
        return interaction.reply({ content: lookup.error, flags: 64 });
    }

    const { channel } = lookup;
    const targetUser = interaction.options.getUser('usuario', true);

    if (targetUser.id === interaction.user.id) {
        return interaction.reply({
            content: 'No puedes quitarte a ti mismo. Usa `/voz privado` con activar:false si quieres abrir el canal.',
            flags: 64
        });
    }
    if (isTempVoiceProtectedFromOwnerKick(targetUser.id)) {
        return interaction.reply({
            content: 'No puedes quitar el acceso a este usuario desde tu canal temporal.',
            flags: 64
        });
    }
    if (!isChannelPrivate(channel, interaction.guild.id)) {
        return interaction.reply({
            content: 'Tu canal no está en modo privado. Usa `/voz privado` primero.',
            flags: 64
        });
    }

    const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
        return interaction.reply({ content: 'No pude encontrar ese usuario en el servidor.', flags: 64 });
    }

    try {
        await channel.permissionOverwrites.delete(targetMember.id).catch(async () => {
            await channel.permissionOverwrites.edit(targetMember.id, {
                ViewChannel: true,
                Connect: false,
                Speak: false,
                Stream: false,
                UseVAD: false,
                SendMessages: false,
                AttachFiles: false
            });
        });

        if (targetMember.voice?.channelId === channel.id) {
            await targetMember.voice.setChannel(null, 'Acceso removido del canal privado').catch(() => null);
        }

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(config.embedColor)
                    .setTitle('🚫 Usuario removido')
                    .setDescription(`Se quitó el acceso de **${targetMember.user.tag}** a tu canal privado.`)
            ],
            flags: 64
        });
    } catch (error) {
        console.error('Error en /voz quitar:', error);
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor('#FF0000')
                    .setTitle('❌ Error')
                    .setDescription('No pude quitar al usuario. Revisa permisos del bot.')
            ],
            flags: 64
        });
    }
}

async function runOcultar(interaction) {
    const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!canManage) {
        return interaction.reply({
            embeds: [Embeds.error('Sin permiso', 'Necesitas permisos de administración o gestionar canales.')],
            flags: 64
        });
    }

    const activate = interaction.options.getBoolean('activar', true);
    const selectedChannel = interaction.options.getChannel('canal');
    const memberVoiceChannel = interaction.member?.voice?.channel;
    const channel = selectedChannel || memberVoiceChannel;

    if (!channel || channel.type !== ChannelType.GuildVoice) {
        return interaction.reply({
            embeds: [Embeds.error('Canal no válido', 'Debes indicar un canal de voz o estar conectado a uno.')],
            flags: 64
        });
    }

    try {
        if (activate) {
            await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
                ViewChannel: false,
                Connect: false
            });
            return interaction.reply({
                embeds: [Embeds.success('Canal de voz oculto', `${channel} fue ocultado para @everyone.`)],
                flags: 64
            });
        }

        await channel.permissionOverwrites.delete(interaction.guild.roles.everyone.id).catch(async () => {
            await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
                ViewChannel: null,
                Connect: null
            });
        });

        return interaction.reply({
            embeds: [Embeds.success('Canal de voz visible', `${channel} volvió a estar visible para @everyone.`)],
            flags: 64
        });
    } catch (error) {
        console.error('Error en /voz ocultar:', error);
        return interaction.reply({
            embeds: [Embeds.error('Error', 'No pude ocultar el canal de voz. Revisa permisos del bot.')],
            flags: 64
        });
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('voz')
        .setDescription('Canales de voz temporales y control de visibilidad')
        .addSubcommand((sub) =>
            sub
                .setName('nombre')
                .setDescription('Define tu nombre personalizado para el canal temporal')
                .addStringOption((option) =>
                    option
                        .setName('nombre')
                        .setDescription('Nombre del canal. Déjalo vacío para abrir el botón de creación')
                        .setRequired(false)
                        .setMaxLength(95)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('privado')
                .setDescription('Activa o desactiva el modo privado de tu canal temporal')
                .addBooleanOption((option) =>
                    option
                        .setName('activar')
                        .setDescription('true = privado, false = público')
                        .setRequired(true)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('invitar')
                .setDescription('Invita a alguien a tu canal temporal privado')
                .addUserOption((option) =>
                    option
                        .setName('usuario')
                        .setDescription('Usuario que podrá unirse')
                        .setRequired(true)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('quitar')
                .setDescription('Quita el acceso de un usuario a tu canal privado')
                .addUserOption((option) =>
                    option
                        .setName('usuario')
                        .setDescription('Usuario al que quitar acceso')
                        .setRequired(true)
                )
        )
        .addSubcommand((sub) =>
            sub
                .setName('ocultar')
                .setDescription('Oculta o muestra un canal de voz para @everyone (staff)')
                .addBooleanOption((option) =>
                    option
                        .setName('activar')
                        .setDescription('true = ocultar, false = mostrar')
                        .setRequired(true)
                )
                .addChannelOption((option) =>
                    option
                        .setName('canal')
                        .setDescription('Canal de voz (por defecto el tuyo)')
                        .addChannelTypes(ChannelType.GuildVoice)
                        .setRequired(false)
                )
        ),
    cooldown: 4,
    async execute(interaction) {
        if (!interaction.guildId) {
            return interaction.reply({ content: 'Este comando solo funciona dentro de un servidor.', flags: 64 });
        }

        const sub = interaction.options.getSubcommand(true);
        if (sub === 'nombre') return runNombre(interaction);
        if (sub === 'privado') return runPrivado(interaction);
        if (sub === 'invitar') return runInvitar(interaction);
        if (sub === 'quitar') return runQuitar(interaction);
        if (sub === 'ocultar') return runOcultar(interaction);
        return interaction.reply({ content: 'Subcomando no reconocido.', flags: 64 });
    }
};
