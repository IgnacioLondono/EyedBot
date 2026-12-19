const { ChannelType, PermissionsBitField } = require('discord.js');
const {
    EndBehaviorType,
    VoiceConnectionStatus,
    entersState,
    getVoiceConnection,
    joinVoiceChannel
} = require('@discordjs/voice');
const OpusScript = require('opusscript');

const SAMPLE_RATE = 48_000;
const MAX_SPEAKERS = 65_535;
/** Límite de flujos Opus simultáneos para no saturar CPU con muchos hablantes. */
const MAX_ACTIVE_STREAMS = 12;
/** 20 ms a 48 kHz mono — reloj estable para clientes (web/Android). */
const MIX_FRAME_SAMPLES = 960;
const MIX_INTERVAL_MS = 20;

function mixStereoPcmToMono(pcm) {
    if (!Buffer.isBuffer(pcm) || pcm.length === 0 || pcm.length % 4 !== 0) {
        throw new Error('El paquete PCM estéreo tiene un tamaño no válido.');
    }
    const mono = Buffer.allocUnsafe(pcm.length / 2);
    for (let frame = 0; frame < pcm.length / 4; frame += 1) {
        const offset = frame * 4;
        const sample = Math.round((pcm.readInt16LE(offset) + pcm.readInt16LE(offset + 2)) / 2);
        mono.writeInt16LE(sample, frame * 2);
    }
    return mono;
}

function createVoiceMonitor({
    getVoiceConnection: findVoiceConnection = getVoiceConnection,
    joinVoiceChannel: connectVoiceChannel = joinVoiceChannel
} = {}) {
    const listeners = new Set();
    let active = null;
    let starting = false;

    // Cola PCM por hablante + reloj 20 ms. Evita que ráfagas se pisen en una sola ventana.
    const mixAccum = new Int32Array(MIX_FRAME_SAMPLES);
    const speakerQueues = new Map();
    let mixTimer = null;
    let mixNextAt = 0n;
    let lastSpeakingIds = [];
    const SPEAKER_QUEUE_CAPACITY = MIX_FRAME_SAMPLES * 12; // ~240 ms

    function sendControl(payload) {
        const encoded = JSON.stringify(payload);
        for (const listener of listeners) listener(encoded, false);
    }

    function sendPcmFrame(speakerId, pcm) {
        if (!Buffer.isBuffer(pcm) || pcm.length === 0 || pcm.length % 2 !== 0) return;
        const frame = Buffer.allocUnsafe(3 + pcm.length);
        frame[0] = 2;
        frame.writeUInt16LE(speakerId & 0xffff, 1);
        pcm.copy(frame, 3);
        for (const listener of listeners) listener(frame, true);
    }

    function clamp16(sample) {
        if (sample > 32767) return 32767;
        if (sample < -32768) return -32768;
        return sample;
    }

    function createSpeakerQueue() {
        return {
            data: new Int16Array(SPEAKER_QUEUE_CAPACITY),
            read: 0,
            write: 0,
            filled: 0
        };
    }

    function queuePush(queue, sample) {
        if (queue.filled >= queue.data.length) {
            // Mantén latencia acotada: descarta lo más viejo.
            queue.read = (queue.read + 1) % queue.data.length;
            queue.filled -= 1;
        }
        queue.data[queue.write] = sample;
        queue.write = (queue.write + 1) % queue.data.length;
        queue.filled += 1;
    }

    function queuePull(queue) {
        if (queue.filled <= 0) return 0;
        const sample = queue.data[queue.read];
        queue.read = (queue.read + 1) % queue.data.length;
        queue.filled -= 1;
        return sample;
    }

    function enqueuePcmToMix(speakerId, pcm) {
        if (!Buffer.isBuffer(pcm) || pcm.length < 2) return;
        const id = speakerId | 0;
        let queue = speakerQueues.get(id);
        if (!queue) {
            queue = createSpeakerQueue();
            speakerQueues.set(id, queue);
        }
        const samples = pcm.length / 2;
        for (let i = 0; i < samples; i += 1) {
            queuePush(queue, pcm.readInt16LE(i * 2));
        }
        if (id > 0 && !lastSpeakingIds.includes(id)) {
            lastSpeakingIds.push(id);
            if (lastSpeakingIds.length > 12) lastSpeakingIds.shift();
        }
    }

    function flushMixFrame() {
        if (!listeners.size) return;
        const out = Buffer.allocUnsafe(MIX_FRAME_SAMPLES * 2);
        mixAccum.fill(0);
        for (const [id, queue] of speakerQueues) {
            if (!queue.filled) {
                speakerQueues.delete(id);
                continue;
            }
            for (let i = 0; i < MIX_FRAME_SAMPLES; i += 1) {
                mixAccum[i] += queuePull(queue);
            }
        }
        for (let i = 0; i < MIX_FRAME_SAMPLES; i += 1) {
            out.writeInt16LE(clamp16(mixAccum[i]), i * 2);
        }
        // speakerId 0 = mezcla del canal (stream continuo, incluye silencio).
        sendPcmFrame(0, out);
        if (lastSpeakingIds.length) {
            sendControl({ type: 'speaking', speakerIds: lastSpeakingIds.slice() });
            lastSpeakingIds = [];
        }
    }

    function scheduleMixTick() {
        if (!listeners.size) return;
        const now = process.hrtime.bigint();
        if (!mixNextAt) mixNextAt = now;
        mixNextAt += BigInt(MIX_INTERVAL_MS) * 1_000_000n;
        let delayMs = Number(mixNextAt - now) / 1e6;
        if (delayMs < -MIX_INTERVAL_MS * 2) {
            // Reloj atrasado: resincroniza sin ráfaga de frames.
            mixNextAt = now;
            delayMs = 0;
        }
        mixTimer = setTimeout(() => {
            flushMixFrame();
            scheduleMixTick();
        }, Math.max(1, delayMs));
        mixTimer.unref?.();
    }

    function ensureMixClock() {
        if (mixTimer || !listeners.size) return;
        mixNextAt = 0n;
        scheduleMixTick();
    }

    function stopMixClock() {
        if (mixTimer) {
            clearTimeout(mixTimer);
            mixTimer = null;
        }
        mixNextAt = 0n;
        mixAccum.fill(0);
        speakerQueues.clear();
        lastSpeakingIds = [];
    }

    function sendAudio(speakerId, pcm) {
        enqueuePcmToMix(speakerId, pcm);
    }

    function clearStreams(current) {
        for (const { stream, decoder } of current.streams.values()) {
            stream.destroy();
            decoder.delete();
        }
        current.streams.clear();
    }

    function releaseSpeakerStream(current, userId) {
        const entry = current.streams.get(userId);
        if (!entry) return;
        current.streams.delete(userId);
        try {
            entry.stream.destroy();
        } catch {
            // ignore
        }
        try {
            entry.decoder.delete();
        } catch {
            // ignore
        }
    }

    function subscribeSpeaker(current, userId) {
        if (active !== current || current.connection.joinConfig.selfDeaf || !listeners.size || current.streams.has(userId)) return;
        const member = current.guild.members.cache.get(userId);
        const user = member?.user || current.client.users.cache.get(userId);
        if (!user || user.bot) return;

        let speaker = current.speakers.get(userId);
        if (!speaker) {
            if (current.speakers.size >= MAX_SPEAKERS) return;
            speaker = {
                id: current.nextSpeakerId++,
                name: member?.displayName || user.globalName || user.username
            };
            current.speakers.set(userId, speaker);
            sendControl({ type: 'speaker', speaker });
        } else {
            const nextName = member?.displayName || user.globalName || user.username;
            if (nextName && nextName !== speaker.name) {
                speaker.name = nextName;
                sendControl({ type: 'speaker', speaker });
            }
        }

        if (current.streams.size >= MAX_ACTIVE_STREAMS) {
            // Libera el flujo más antiguo inactivo para dejar hueco al nuevo hablante.
            const oldest = current.streams.keys().next().value;
            if (oldest != null) releaseSpeakerStream(current, oldest);
            if (current.streams.size >= MAX_ACTIVE_STREAMS) return;
        }

        const decoder = new OpusScript(SAMPLE_RATE, 2, OpusScript.Application.AUDIO);
        // Manual: el flujo permanece abierto entre pausas; evita microcortes al reabrir con varios hablantes.
        const stream = current.connection.receiver.subscribe(userId, {
            end: { behavior: EndBehaviorType.Manual }
        });
        current.streams.set(userId, { stream, decoder });

        stream.on('data', (packet) => {
            if (active !== current || !listeners.size) return;
            try {
                sendAudio(speaker.id, mixStereoPcmToMono(decoder.decode(packet)));
            } catch (error) {
                if (!stream.decodeErrorLogged) {
                    stream.decodeErrorLogged = true;
                    console.warn('No se pudo decodificar un paquete de voz entrante:', error?.message || error);
                }
            }
        });
        stream.on('error', (error) => {
            console.warn('Se cerró un flujo de audio del monitor:', error?.message || error);
            stream.destroy();
        });
        stream.once('close', () => {
            const entry = current.streams.get(userId);
            if (entry?.stream !== stream) return;
            current.streams.delete(userId);
            decoder.delete();
        });
    }

    function subscribeChannelMembers(current) {
        for (const member of current.channel.members.values()) {
            if (!member.user?.bot) subscribeSpeaker(current, member.id);
        }
    }

    async function stop(reason = 'stopped') {
        const current = active;
        if (!current) return false;
        active = null;
        stopMixClock();
        current.client.removeListener('voiceStateUpdate', current.voiceStateListener);
        current.connection.receiver.speaking.removeListener('start', current.speakingListener);
        current.connection.removeListener('stateChange', current.connectionStateListener);
        current.connection.removeListener('error', current.connectionErrorListener);
        clearStreams(current);
        sendControl({ type: 'stopped', reason });
        if (current.ownsConnection) {
            current.connection.destroy();
        } else if (current.connection.state.status !== VoiceConnectionStatus.Disconnected
            && (current.connection.joinConfig.selfMute !== current.originalSelfMute
                || current.connection.joinConfig.selfDeaf !== current.originalSelfDeaf)) {
            const restored = current.connection.rejoin({
                channelId: current.connection.joinConfig.channelId || current.channel.id,
                selfMute: current.originalSelfMute,
                selfDeaf: current.originalSelfDeaf
            });
            if (!restored) {
                console.warn('No se pudo restaurar el estado de voz previo del bot al cerrar el monitor.');
            } else {
                try {
                    await entersState(current.connection, VoiceConnectionStatus.Ready, 20_000);
                } catch (error) {
                    console.warn('No se pudo confirmar la restauración del estado de voz previo:', error?.message || error);
                }
            }
        }
        return true;
    }

    async function setSelfDeaf(selfDeaf) {
        if (typeof selfDeaf !== 'boolean') throw new Error('El estado de ensordecimiento debe ser verdadero o falso.');
        if (!active) throw new Error('No hay un monitor de voz activo.');
        const current = active;
        if (current.connection.state.status !== VoiceConnectionStatus.Ready) {
            throw new Error('La conexión de voz todavía no está lista.');
        }
        if (current.connection.joinConfig.selfDeaf === selfDeaf) return getStatus();

        clearStreams(current);
        const joined = current.connection.rejoin({
            channelId: current.channel.id,
            selfMute: current.connection.joinConfig.selfMute,
            selfDeaf
        });
        if (!joined) {
            await stop('discord_voice_state_failed');
            throw new Error('No se pudo actualizar el estado de voz en Discord.');
        }
        if (!selfDeaf && listeners.size) {
            subscribeChannelMembers(current);
        }
        sendControl({
            type: 'discord_state',
            selfMute: current.connection.joinConfig.selfMute,
            selfDeaf: current.connection.joinConfig.selfDeaf
        });
        return getStatus();
    }

    function resolveExistingVoiceConnection(guildId) {
        const gid = String(guildId || '');
        const fromRegistry = findVoiceConnection(gid);
        if (fromRegistry) {
            let fromTts = false;
            try {
                const tts = require('./tts-voice-manager');
                fromTts = Boolean(tts.hasGuildSession?.(gid));
            } catch {
                fromTts = false;
            }
            return { connection: fromRegistry, fromTts };
        }
        try {
            const tts = require('./tts-voice-manager');
            if (tts.hasGuildSession?.(gid)) {
                const sess = tts.sessions?.get?.(gid);
                if (sess?.connection) return { connection: sess.connection, fromTts: true };
            }
        } catch {
            // TTS opcional / no cargado
        }
        return { connection: null, fromTts: false };
    }

    async function start(client, { guildId, channelId, consented }) {
        if (consented !== true) throw new Error('Confirma que todas las personas presentes dieron su consentimiento.');
        if (!client?.isReady?.()) throw new Error('El bot aún no está conectado a Discord.');
        if (active || starting) throw new Error('Ya hay una sesión de monitoreo activa o en proceso de conexión.');

        const guild = client.guilds.cache.get(String(guildId));
        let channel = guild?.channels.cache.get(String(channelId));
        if (!guild || !channel || channel.type !== ChannelType.GuildVoice) {
            throw new Error('El canal de voz seleccionado no está disponible.');
        }

        const { connection: existingConnection, fromTts } = resolveExistingVoiceConnection(guild.id);
        const liveChannelId = existingConnection?.joinConfig?.channelId
            ? String(existingConnection.joinConfig.channelId)
            : '';
        // Si hay TTS (u otra sesión) en otro canal del mismo guild, enganchar ahí
        // en vez de mover al bot o fallar: el panel pedía reutilizar esa sesión.
        if (existingConnection && liveChannelId && liveChannelId !== String(channel.id)) {
            if (fromTts) {
                const liveChannel = guild.channels.cache.get(liveChannelId);
                if (!liveChannel || liveChannel.type !== ChannelType.GuildVoice) {
                    throw new Error('Hay una sesión TTS activa, pero su canal de voz ya no está disponible.');
                }
                channel = liveChannel;
            } else {
                throw new Error('El bot ya está conectado a otro canal de voz en este servidor; no se moverá para evitar interrumpirlo.');
            }
        }

        await channel.fetch?.().catch(() => null);
        const participants = [...channel.members.values()].filter((member) => !member.user?.bot);
        if (!participants.length) throw new Error('El canal no tiene participantes humanos conectados.');
        const originalSelfMute = existingConnection?.joinConfig.selfMute === true;
        const originalSelfDeaf = existingConnection?.joinConfig.selfDeaf === true;

        const botMember = guild.members.me;
        const permissions = botMember ? channel.permissionsFor(botMember) : null;
        const requiredPermissions = [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.Connect
        ];
        if (!permissions?.has(requiredPermissions)) {
            throw new Error('EyedBot necesita permisos para ver y conectarse al canal.');
        }

        starting = true;
        let connection;
        try {
            if (existingConnection) {
                connection = existingConnection;
                if (connection.joinConfig.selfDeaf && !connection.rejoin({
                    channelId: channel.id,
                    selfMute: connection.joinConfig.selfMute,
                    selfDeaf: false
                })) {
                    throw new Error('No se pudo habilitar la recepción de audio en la conexión existente.');
                }
            } else {
                connection = connectVoiceChannel({
                    channelId: channel.id,
                    guildId: guild.id,
                    adapterCreator: guild.voiceAdapterCreator,
                    selfDeaf: false,
                    selfMute: true
                });
            }
        } catch (error) {
            starting = false;
            throw new Error(`No se pudo conectar al canal de voz: ${error?.message || error}`);
        }
        const current = {
            client,
            guild,
            channel,
            connection,
            ownsConnection: !existingConnection,
            reusedFromTts: Boolean(existingConnection && fromTts),
            originalSelfMute,
            originalSelfDeaf,
            streams: new Map(),
            speakers: new Map(),
            nextSpeakerId: 1,
            speakingListener: null,
            voiceStateListener: null,
            connectionStateListener: null,
            connectionErrorListener: null
        };
        active = current;
        starting = false;

        current.speakingListener = (userId) => subscribeSpeaker(current, userId);
        connection.receiver.speaking.on('start', current.speakingListener);
        current.voiceStateListener = (oldState, newState) => {
            if (newState.guild.id !== guild.id || newState.id === client.user.id) return;
            if (oldState.channelId !== channel.id && newState.channelId !== channel.id) return;
            if (oldState.channelId === channel.id && newState.channelId !== channel.id) {
                releaseSpeakerStream(current, newState.id);
            } else if (newState.channelId === channel.id && !current.connection.joinConfig.selfDeaf) {
                subscribeSpeaker(current, newState.id);
            }
            setTimeout(() => {
                if (active !== current) return;
                const remaining = [...channel.members.values()].some((member) => !member.user.bot);
                if (!remaining) void stop('channel_empty');
            }, 250).unref?.();
        };
        client.on('voiceStateUpdate', current.voiceStateListener);
        current.connectionStateListener = (_oldState, newState) => {
            if (active === current && newState.status === VoiceConnectionStatus.Disconnected) {
                void stop('voice_disconnected');
            }
        };
        connection.on('stateChange', current.connectionStateListener);
        current.connectionErrorListener = (error) => {
            console.error('Error en la conexión del monitor de voz:', error);
            void stop('voice_error');
        };
        connection.on('error', current.connectionErrorListener);

        try {
            await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
        } catch (error) {
            await stop('connection_failed');
            throw new Error(`No se pudo conectar al canal de voz: ${error?.message || error}`);
        }

        sendControl({ type: 'started', guildId: guild.id, channelId: channel.id });
        // Pre-suscribe a quienes ya están en el canal para no perder el primer fragmento.
        subscribeChannelMembers(current);
        return getStatus();
    }

    function addListener(send) {
        listeners.add(send);
        ensureMixClock();
        if (active && !active.connection.joinConfig.selfDeaf) {
            subscribeChannelMembers(active);
        }
        return () => {
            listeners.delete(send);
            if (!listeners.size) stopMixClock();
        };
    }

    function getStatus() {
        if (!active) return { active: false };
        return {
            active: true,
            guildId: active.guild.id,
            guildName: active.guild.name,
            channelId: active.channel.id,
            channelName: active.channel.name,
            reusedConnection: !active.ownsConnection,
            reusedFromTts: Boolean(active.reusedFromTts),
            selfMute: active.connection.joinConfig.selfMute,
            selfDeaf: active.connection.joinConfig.selfDeaf
        };
    }

    return { start, stop, setSelfDeaf, addListener, getStatus };
}

module.exports = { createVoiceMonitor, mixStereoPcmToMono };
