'use strict';

/** Límite duro de Discord por guild (application commands). */
const DISCORD_GUILD_COMMAND_LIMIT = 100;

/**
 * Antiguos top-level migrados a subcomandos (/accion, /voz).
 * No se cargan ni se registran como slash independientes.
 */
const LEGACY_SOCIAL_SLASH = [
    'hug', 'kiss', 'pat', 'slap', 'punch', 'wink', 'lick', 'tickle', 'bite', 'poke',
    'cuddle', 'highfive', 'handhold', 'feed', 'nom', 'bonk', 'yeet', 'patada',
    'blowkiss', 'dance', 'cry', 'wave'
];

const LEGACY_VOICE_SLASH = [
    'voznombre',
    'vozprivado',
    'vozinvitar',
    'vozquitar',
    'vozocultar'
];

const DISABLED_SLASH_COMMANDS = new Set([
    ...LEGACY_SOCIAL_SLASH,
    ...LEGACY_VOICE_SLASH
]);

/** Si aún hay overflow, se omiten del registro en este orden. */
const SLASH_REGISTER_OVERFLOW_DROP = [
    'ascii',
    'emojify',
    'urban',
    'qrcode',
    'color',
    'rate',
    'choose',
    'coinflip',
    'dice',
    '8ball'
];

function collectCommandPayloadsFromClient(client) {
    const collection = client?.commands;
    if (!collection || typeof collection.values !== 'function') return [];
    const payloads = [];
    for (const command of collection.values()) {
        if (!command?.data?.toJSON) continue;
        const name = String(command.data.name || '').trim();
        if (!name || DISABLED_SLASH_COMMANDS.has(name)) continue;
        payloads.push(command.data.toJSON());
    }
    return payloads;
}

function capSlashPayloads(payloads, limit = DISCORD_GUILD_COMMAND_LIMIT) {
    const list = (Array.isArray(payloads) ? payloads : [])
        .filter((p) => p && p.name && !DISABLED_SLASH_COMMANDS.has(String(p.name)));

    if (list.length <= limit) {
        return { payloads: list, dropped: [], limit };
    }

    const dropRank = new Map(
        SLASH_REGISTER_OVERFLOW_DROP.map((name, index) => [name, index])
    );
    const essential = [];
    const soft = [];
    for (const payload of list) {
        if (dropRank.has(payload.name)) soft.push(payload);
        else essential.push(payload);
    }
    soft.sort(
        (a, b) => (dropRank.get(a.name) ?? 999) - (dropRank.get(b.name) ?? 999)
    );

    const kept = [];
    const dropped = [];
    for (const payload of essential) {
        if (kept.length < limit) kept.push(payload);
        else dropped.push(payload.name);
    }
    for (const payload of soft) {
        if (kept.length < limit) kept.push(payload);
        else dropped.push(payload.name);
    }

    return { payloads: kept, dropped, limit };
}

function resolveSlashPayloadsForRegister(inputPayloads, limit = DISCORD_GUILD_COMMAND_LIMIT) {
    const capped = capSlashPayloads(inputPayloads, limit);
    if (capped.dropped.length) {
        console.warn(
            `⚠️ Slash: Discord permite máx. ${capped.limit}. ` +
            `Se registran ${capped.payloads.length}/${(inputPayloads || []).length}; ` +
            `omitidos: ${capped.dropped.join(', ')}`
        );
    }
    return capped.payloads;
}

function isDiscordCommandLimitError(error) {
    const status = Number(error?.status || error?.code || 0);
    const msg = String(error?.message || error?.rawError?.message || error || '');
    return status === 400 && /maximum number of application commands/i.test(msg);
}

module.exports = {
    DISCORD_GUILD_COMMAND_LIMIT,
    DISABLED_SLASH_COMMANDS,
    LEGACY_SOCIAL_SLASH,
    LEGACY_VOICE_SLASH,
    SLASH_REGISTER_OVERFLOW_DROP,
    collectCommandPayloadsFromClient,
    capSlashPayloads,
    resolveSlashPayloadsForRegister,
    isDiscordCommandLimitError
};
