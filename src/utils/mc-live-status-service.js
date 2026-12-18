const fs = require('fs');
const path = require('path');
const {
    EmbedBuilder,
    ChannelType,
    PermissionsBitField
} = require('discord.js');
const rcon = require('./mc-rcon');

const GUILD_ID = () => String(process.env.MC_GUILD_ID || process.env.GUILD_ID || '').trim();
const CATEGORY_ID = String(process.env.MC_CATEGORY_ID || '1575994091735617690').trim();
const EYEDCRAFT_ROLE_ID = String(process.env.MC_LINKED_ROLE_ID || '1494894342530142278').trim();
const CHANNEL_NAME = String(process.env.MC_LIVE_CHANNEL_NAME || '⌁-en-linea-⋆').trim();
let statePathCache = null;

function candidateStatePaths() {
    const configured = String(process.env.MC_LIVE_STATE_PATH || '').trim();
    return [
        configured || null,
        path.join('/app/data', 'mc-live-status.json'),
        path.join('/tmp', 'mc-live-status-node.json'),
        path.join('/tmp', 'mc-live-status.json')
    ].filter(Boolean);
}

function canWrite(filePath) {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const fd = fs.openSync(filePath, 'a');
        fs.closeSync(fd);
        return true;
    } catch {
        return false;
    }
}

function resolveStatePath() {
    if (statePathCache && canWrite(statePathCache)) return statePathCache;
    for (const candidate of candidateStatePaths()) {
        if (canWrite(candidate)) {
            statePathCache = candidate;
            return candidate;
        }
    }
    statePathCache = path.join('/tmp', `mc-live-${process.pid}.json`);
    return statePathCache;
}
const LOG_PATH = String(
    process.env.MC_LOG_PATH || '/mc-logs/latest.log'
).trim();
const POLL_MS = Math.max(
    12_000,
    Number.parseInt(process.env.MC_LIVE_POLL_MS || '15000', 10) || 15_000
);
const CHAT_LINES = Math.max(8, Math.min(25, Number.parseInt(process.env.MC_LIVE_CHAT_LINES || '14', 10) || 14));

const STAFF_ROLE_IDS = [
    '1479188407178498253',
    '1494926292351713492',
    '1479189130465382622',
    '1570877441466048654',
    '1479190081377013900',
    '1479190570177134660'
];

let clientRef = null;
let timerRef = null;
let running = false;
let dimCache = { nether: null, end: null, at: 0 };
/** Estado en memoria: evita mandar mensajes nuevos si falla el disco */
let memState = { channelId: null, messageId: null };
let lastFingerprint = null;
let lastForcedEditAt = 0;
let channelEnsuredId = null;
const FORCE_EDIT_MS = Math.max(
    60_000,
    Number.parseInt(process.env.MC_LIVE_FORCE_EDIT_MS || '300000', 10) || 300_000
);

function stripAnsi(text) {
    return String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function stripMcFormatting(text) {
    return stripAnsi(String(text || ''))
        .replace(/§[0-9A-FK-OR]/gi, '')
        .replace(/\u00a7[0-9A-FK-OR]/gi, '');
}

function parseListOutput(body) {
    const text = stripMcFormatting(body);
    const names = [];
    const seen = new Set();
    const push = (raw) => {
        const n = String(raw || '')
            .replace(/\[[^\]]*]/g, '')
            .replace(/<[^>]*>/g, '')
            .trim();
        if (!n) return;
        const key = n.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        names.push(n);
    };

    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
        if (/^there are\b/i.test(line)) {
            const idx = line.lastIndexOf(':');
            if (idx !== -1) {
                line.slice(idx + 1).split(',').forEach((p) => push(p));
            }
            continue;
        }
        const m = line.match(/^[^:]+:\s*(.+)$/);
        if (m) m[1].split(',').forEach((p) => push(p));
    }
    return names;
}

function parseListCounts(body) {
    const text = stripMcFormatting(body);
    const en = text.match(
        /there are\s+(\d+)\s+.*?(?:maximum|max(?:imum)?)\s+(?:of\s+)?(\d+)/i
    );
    if (en) {
        return { online: Number(en[1]), max: Number(en[2]) };
    }
    // Essentials / locale ES: "Hay 1 jugadores de un máximo de 20 jugadores en linea."
    const es = text.match(
        /hay\s+(\d+)\s+jugadores.*?m[aá]ximo\s+de\s+(\d+)/i
    );
    if (es) {
        return { online: Number(es[1]), max: Number(es[2]) };
    }
    return { online: null, max: null };
}

function dimLabel(raw) {
    const d = stripMcFormatting(raw).toLowerCase();
    if (d.includes('the_nether') || d.includes('nether')) return 'Nether';
    if (d.includes('the_end') || d.includes('end')) return 'End';
    if (d.includes('overworld') || d.includes('world')) return 'Mundo';
    if (!d || /no entity|unknown|error/i.test(d)) return '—';
    return stripMcFormatting(raw).slice(0, 32) || '—';
}

function headUrl(name) {
    const clean = String(name || '').replace(/^\./, '').trim();
    if (!clean) return null;
    return `https://mc-heads.net/avatar/${encodeURIComponent(clean)}/64`;
}

function readState() {
    for (const candidate of candidateStatePaths()) {
        try {
            if (!fs.existsSync(candidate)) continue;
            return JSON.parse(fs.readFileSync(candidate, 'utf8') || '{}') || {};
        } catch {
            // try next
        }
    }
    return {};
}

function writeState(state) {
    const target = resolveStatePath();
    try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, JSON.stringify(state, null, 2));
    } catch (error) {
        try {
            // Si un script root dejó el archivo sin permiso, recrear en ruta writable
            statePathCache = path.join('/tmp', 'mc-live-status-node.json');
            fs.writeFileSync(statePathCache, JSON.stringify(state, null, 2));
        } catch (error2) {
            console.warn('[mc-live] no se pudo guardar estado:', error2?.message || error?.message || error2);
        }
    }
}

function readonlyOverwrites(guild, botId) {
    const list = [
        {
            id: guild.roles.everyone.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
        },
        {
            id: EYEDCRAFT_ROLE_ID,
            allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.ReadMessageHistory
            ],
            deny: [
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.SendMessagesInThreads,
                PermissionsBitField.Flags.CreatePublicThreads,
                PermissionsBitField.Flags.CreatePrivateThreads,
                PermissionsBitField.Flags.AddReactions
            ]
        }
    ];
    for (const roleId of STAFF_ROLE_IDS) {
        list.push({
            id: roleId,
            allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.ReadMessageHistory,
                PermissionsBitField.Flags.ManageMessages
            ]
        });
    }
    if (botId) {
        list.push({
            id: botId,
            allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.ReadMessageHistory,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.EmbedLinks,
                PermissionsBitField.Flags.AttachFiles,
                PermissionsBitField.Flags.ManageMessages,
                PermissionsBitField.Flags.ManageChannels
            ]
        });
    }
    return list;
}

async function ensureChannel(client) {
    const guildId = GUILD_ID();
    if (!guildId) throw new Error('MC_GUILD_ID no configurado');
    const guild = await client.guilds.fetch(guildId);
    await guild.channels.fetch();
    const state = readState();

    let channel = null;
    if (state.channelId) {
        channel = await guild.channels.fetch(state.channelId).catch(() => null);
    }
    if (!channel) {
        channel = [...guild.channels.cache.values()].find(
            (ch) => ch.parentId === CATEGORY_ID && ch.name === CHANNEL_NAME
        ) || null;
    }
    if (!channel) {
        channel = await guild.channels.create({
            name: CHANNEL_NAME,
            type: ChannelType.GuildText,
            parent: CATEGORY_ID,
            topic: 'Estado en vivo del servidor Minecraft (solo lectura)',
            reason: 'Panel en vivo Minecraft Eyedcomun',
            permissionOverwrites: readonlyOverwrites(guild, client.user.id)
        });
        channelEnsuredId = channel.id;
    } else if (channelEnsuredId !== channel.id) {
        // Solo al primer ensure del proceso: evita rate-limit por overwrites cada tick
        if (channel.parentId !== CATEGORY_ID) {
            await channel.setParent(CATEGORY_ID, { lockPermissions: false }).catch(() => null);
        }
        await channel.permissionOverwrites.set(
            readonlyOverwrites(guild, client.user.id),
            'MC live: solo EyedCraft lectura'
        ).catch(() => null);
        channelEnsuredId = channel.id;
    }

    state.channelId = channel.id;
    writeState(state);
    return channel;
}

async function probeDimensionEnabled(dim) {
    try {
        const body = await rcon.sendCommand(`execute in ${dim} run worldborder get`);
        const text = stripMcFormatting(body);
        if (/unknown dimension|no dimension|error/i.test(text)) return false;
        return true;
    } catch {
        return false;
    }
}

async function getWorldFlags() {
    const now = Date.now();
    if (now - dimCache.at < 5 * 60_000 && dimCache.nether !== null && dimCache.end !== null) {
        return { nether: dimCache.nether, end: dimCache.end };
    }
    const [nether, end] = await Promise.all([
        probeDimensionEnabled('minecraft:the_nether'),
        probeDimensionEnabled('minecraft:the_end')
    ]);
    dimCache = { nether, end, at: now };
    return { nether, end };
}

async function getPlayerDimension(name) {
    try {
        const body = await rcon.sendCommand(`data get entity ${name} Dimension`);
        const text = stripMcFormatting(body);
        const m = text.match(/"([^"]+)"/) || text.match(/minecraft:[\w/]+/i);
        return dimLabel(m ? m[1] || m[0] : text);
    } catch {
        return '—';
    }
}

function isTruthyVanishFlag(raw) {
    const v = stripMcFormatting(raw).trim().toLowerCase();
    if (!v || v.startsWith('%')) return false;
    return /^(yes|y|true|si|sí|on|1|verdadero)$/i.test(v);
}

/**
 * Essentials vanish vía PlaceholderAPI (%essentials_vanished%).
 * Los admins en vanish no deben aparecer en el panel público.
 */
async function isPlayerVanished(name) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    try {
        const body = await rcon.sendCommand(
            `papi parse ${clean} %essentials_vanished%`
        );
        return isTruthyVanishFlag(body);
    } catch {
        return false;
    }
}

function parseChatFromLog(maxLines = CHAT_LINES) {
    try {
        if (!fs.existsSync(LOG_PATH)) return [];
        const raw = fs.readFileSync(LOG_PATH, 'utf8');
        const lines = raw.split(/\r?\n/);
        const out = [];
        for (let i = lines.length - 1; i >= 0 && out.length < maxLines; i -= 1) {
            const s = stripMcFormatting(lines[i]).trim();
            if (!s) continue;
            if (/Rcon issued server command/i.test(s)) continue;
            if (/issued server command/i.test(s) && /Rcon/i.test(s)) continue;

            const time = (s.match(/\[(\d{2}:\d{2}:\d{2})\]/) || [])[1] || '';

            let m = s.match(/\]:\s*<([^>]+)>\s*(.*)$/);
            if (m) {
                out.push({ time, kind: 'chat', name: m[1].trim(), text: m[2].trim() });
                continue;
            }
            m = s.match(/\]:\s*([A-Za-z0-9_.'§\[\] ]{2,32})\s+joined the game\s*$/i);
            if (m) {
                out.push({ time, kind: 'join', name: stripMcFormatting(m[1]).trim(), text: 'entró' });
                continue;
            }
            m = s.match(/\]:\s*([A-Za-z0-9_.'§\[\] ]{2,32})\s+left the game\s*$/i);
            if (m) {
                out.push({ time, kind: 'leave', name: stripMcFormatting(m[1]).trim(), text: 'salió' });
                continue;
            }
            m = s.match(/\]:\s*([A-Za-z0-9_.' ]{2,32})\s+lost connection:/i);
            if (m) {
                out.push({ time, kind: 'leave', name: stripMcFormatting(m[1]).trim(), text: 'desconectado' });
            }
        }
        return out.reverse();
    } catch (error) {
        console.warn('[mc-live] log chat:', error?.message || error);
        return [];
    }
}

function flagText(ok) {
    return ok ? 'Activo' : 'Apagado';
}

function buildPayload(snapshot) {
    const color = snapshot.onlineCount > 0 ? 0x3ba55d : 0x5865f2;
    const status = new EmbedBuilder()
        .setColor(color)
        .setTitle('EyedCraft · en línea')
        .setDescription(
            `**Jugadores** · ${snapshot.onlineCount}/${snapshot.maxPlayers}\n` +
            `**Nether** · ${flagText(snapshot.nether)}\n` +
            `**End** · ${flagText(snapshot.end)}`
        )
        .setFooter({ text: 'Se actualiza solo · solo lectura' })
        .setTimestamp(new Date(snapshot.at));

    if (snapshot.players.length) {
        status.setThumbnail(headUrl(snapshot.players[0].name));
        const lines = snapshot.players.slice(0, 20).map((p) => {
            const icon = p.dim === 'Nether' ? '🔥' : p.dim === 'End' ? '🌑' : '🌿';
            return `${icon} **${p.name}** · ${p.dim}`;
        });
        status.addFields({
            name: 'Conectados',
            value: lines.join('\n').slice(0, 1000) || 'Nadie conectado.'
        });
    } else {
        status.addFields({ name: 'Conectados', value: 'Nadie conectado ahora mismo.' });
    }

    const chatLines = (snapshot.chat || []).map((c) => {
        const t = c.time ? `\`${c.time}\`` : '';
        if (c.kind === 'chat') return `${t} **${c.name}**: ${c.text}`.slice(0, 180);
        if (c.kind === 'join') return `${t} → **${c.name}** ${c.text}`;
        return `${t} ← **${c.name}** ${c.text}`;
    });

    const chatValue = chatLines.length
        ? chatLines.join('\n').slice(0, 1000)
        : '_Sin actividad reciente en el chat._';

    const chat = new EmbedBuilder()
        .setColor(0x2b2d31)
        .setTitle('Chat del servidor')
        .setDescription(chatValue);

    // Un solo mensaje con 2 embeds (se edita; no se crean embeds sueltos por jugador)
    return {
        content: null,
        embeds: [status, chat],
        components: []
    };
}

function snapshotFingerprint(snapshot) {
    if (!snapshot?.rconOk) return `down:${snapshot?.error || ''}`;
    const players = (snapshot.players || [])
        .map((p) => `${p.name}:${p.dim}`)
        .join('|');
    const chat = (snapshot.chat || [])
        .map((c) => `${c.time}:${c.kind}:${c.name}:${c.text}`)
        .join('|');
    return [
        snapshot.onlineCount,
        snapshot.maxPlayers,
        snapshot.nether ? 1 : 0,
        snapshot.end ? 1 : 0,
        players,
        chat
    ].join('::');
}

async function collectSnapshot() {
    let listBody = '';
    let players = [];
    let onlineCount = 0;
    let maxPlayers = 20;
    let rconOk = false;

    try {
        listBody = await rcon.sendCommand('minecraft:list');
        rconOk = true;
    } catch {
        try {
            listBody = await rcon.sendCommand('list');
            rconOk = true;
        } catch (error) {
            return {
                at: Date.now(),
                rconOk: false,
                error: error?.message || String(error),
                onlineCount: 0,
                maxPlayers: 20,
                players: [],
                nether: false,
                end: false,
                chat: parseChatFromLog()
            };
        }
    }

    players = parseListOutput(listBody).slice(0, 20);
    const counts = parseListCounts(listBody);
    maxPlayers = counts.max ?? 20;

    // Ocultar vanish (Essentials): RCON/list sigue viéndolos, el panel no.
    const visible = [];
    for (const name of players) {
        // eslint-disable-next-line no-await-in-loop
        if (await isPlayerVanished(name)) continue;
        visible.push(name);
    }

    const dims = [];
    for (const name of visible) {
        // eslint-disable-next-line no-await-in-loop
        const dim = await getPlayerDimension(name);
        dims.push({ name, dim });
    }

    onlineCount = dims.length;

    const worlds = await getWorldFlags();
    return {
        at: Date.now(),
        rconOk,
        onlineCount,
        maxPlayers,
        players: dims,
        nether: worlds.nether,
        end: worlds.end,
        chat: parseChatFromLog()
    };
}

function isLivePanelMessage(msg, botId) {
    if (!msg || msg.author?.id !== botId) return false;
    const title = msg.embeds?.[0]?.title || '';
    return title === 'EyedCraft · en línea';
}

async function findExistingPanelMessage(channel) {
    const botId = channel.client.user.id;
    const state = { ...readState(), ...memState };
    if (state.messageId) {
        const byId = await channel.messages.fetch(state.messageId).catch(() => null);
        if (isLivePanelMessage(byId, botId)) return byId;
    }

    const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
    if (!recent) return null;
    const panels = [...recent.values()]
        .filter((m) => isLivePanelMessage(m, botId))
        .sort((a, b) => b.createdTimestamp - a.createdTimestamp);

    // Borrar duplicados viejos; conservar el más reciente
    for (const extra of panels.slice(1)) {
        await extra.delete().catch(() => null);
    }
    return panels[0] || null;
}

function persistMessageRef(channelId, messageId) {
    memState = { channelId, messageId };
    writeState({ channelId, messageId });
}

async function withDiscordRetry(fn, label = 'discord') {
    try {
        return await fn();
    } catch (error) {
        const msg = String(error?.message || error || '');
        const transient = /timeout|EAI_AGAIN|ENOTFOUND|ECONNRESET|fetch failed|network/i.test(msg);
        if (!transient) throw error;
        console.warn(`[mc-live] ${label} reintento tras:`, error?.message || error);
        await new Promise((r) => setTimeout(r, 1500));
        return fn();
    }
}

async function upsertLiveMessage(channel, payload) {
    let msg = await findExistingPanelMessage(channel);
    if (msg) {
        await withDiscordRetry(() => msg.edit(payload), 'edit');
        persistMessageRef(channel.id, msg.id);
        return msg;
    }

    const sent = await withDiscordRetry(() => channel.send(payload), 'send');
    try { await sent.pin(); } catch { /* ignore */ }
    persistMessageRef(channel.id, sent.id);
    return sent;
}

async function tick() {
    if (running || !clientRef) return;
    running = true;
    try {
        if (!rcon.isConfigured() || !GUILD_ID()) return;
        const channel = await ensureChannel(clientRef);
        const snapshot = await collectSnapshot();
        const fp = snapshotFingerprint(snapshot);
        const now = Date.now();
        const stale =
            !lastForcedEditAt || (now - lastForcedEditAt) >= FORCE_EDIT_MS;
        // Si no cambió nada, no editar (evita “parpadeo” / ruido),
        // salvo un refresh forzado periódico para que el timestamp no quede congelado.
        if (fp === lastFingerprint && memState.messageId && !stale) return;
        const payload = snapshot.rconOk
            ? buildPayload(snapshot)
            : {
                content: null,
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xed4245)
                        .setTitle('EyedCraft · en línea')
                        .setDescription('No se pudo leer el estado del servidor ahora mismo.')
                        .setTimestamp(new Date())
                ],
                components: []
            };
        await upsertLiveMessage(channel, payload);
        lastFingerprint = fp;
        lastForcedEditAt = now;
    } catch (error) {
        console.warn('[mc-live] tick:', error?.message || error);
    } finally {
        running = false;
    }
}

function startMcLiveStatusScheduler(client) {
    clientRef = client;
    if (timerRef) return;
    if (!rcon.isConfigured() || !GUILD_ID()) {
        console.log('ℹ️ Minecraft live status: desactivado');
        return;
    }
    const saved = readState();
    if (saved.channelId || saved.messageId) {
        memState = {
            channelId: saved.channelId || null,
            messageId: saved.messageId || null
        };
    }
    setTimeout(() => { tick().catch(() => null); }, 25_000).unref?.();
    timerRef = setInterval(() => { tick().catch(() => null); }, POLL_MS);
    timerRef.unref?.();
    console.log('⛏️ Minecraft live status: panel en Discord');
}

function stopMcLiveStatusScheduler() {
    if (timerRef) {
        clearInterval(timerRef);
        timerRef = null;
    }
    clientRef = null;
}

async function runOnce(client) {
    clientRef = client;
    await tick();
}

module.exports = {
    startMcLiveStatusScheduler,
    stopMcLiveStatusScheduler,
    runOnce,
    tick
};
