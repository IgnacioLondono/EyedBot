const { Routes } = require('discord.js');
const {
    DISCORD_GUILD_COMMAND_LIMIT,
    resolveSlashPayloadsForRegister,
    isDiscordCommandLimitError
} = require('./slash-command-limit');

const DEFAULT_POST_DELAY_MS = Math.max(500, Number.parseInt(process.env.SLASH_POST_DELAY_MS || '800', 10));
const DEFAULT_REQUEST_TIMEOUT_MS = Math.max(5000, Number.parseInt(process.env.SLASH_REQUEST_TIMEOUT_MS || '20000', 10));
const DEFAULT_BULK_TIMEOUT_MS = Math.max(15000, Number.parseInt(process.env.SLASH_BULK_TIMEOUT_MS || '120000', 10));
const DEFAULT_SETTLE_MS = Math.max(8000, Number.parseInt(process.env.SLASH_SETTLE_MS || '25000', 10));

function parseGuildIdList(raw = '') {
    return String(raw)
        .split(/[,;\s]+/)
        .map((id) => id.trim())
        .filter(Boolean);
}

function getIncrementalGuildIds() {
    return parseGuildIdList(process.env.SLASH_INCREMENTAL_GUILD_IDS || '');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withTimeout(promise, timeoutMs, label = 'request') {
    if (!timeoutMs || timeoutMs <= 0) return promise;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            setTimeout(() => reject(new Error(`${label} timeout ${timeoutMs}ms`)), timeoutMs);
        })
    ]);
}

async function getGuildCommands(rest, appId, guildId) {
    return rest.get(Routes.applicationGuildCommands(appId, guildId));
}

async function hasCommandName(rest, appId, guildId, name) {
    const list = await getGuildCommands(rest, appId, guildId);
    return list.some((cmd) => cmd.name === name);
}

async function postMissingCommand(rest, appId, guildId, payload, timeoutMs) {
    try {
        await withTimeout(
            rest.post(Routes.applicationGuildCommands(appId, guildId), { body: payload }),
            timeoutMs,
            'POST'
        );
        return { ok: true, limitHit: false };
    } catch (error) {
        if (isDiscordCommandLimitError(error)) {
            console.warn(
                `⚠️ Slash POST /${payload.name} (${guildId}): límite Discord ${DISCORD_GUILD_COMMAND_LIMIT} alcanzado.`
            );
            return { ok: false, limitHit: true };
        }
        if (error.status === 429) {
            const wait = Math.ceil((error.rawError?.retry_after || 5) * 1000) + 500;
            await sleep(wait);
            return postMissingCommand(rest, appId, guildId, payload, timeoutMs);
        }
        if (/timeout/i.test(error.message || '')) {
            await sleep(2500);
            const exists = await hasCommandName(rest, appId, guildId, payload.name);
            return { ok: exists, limitHit: false };
        }
        if (error.status) {
            console.warn(`⚠️ Slash POST /${payload.name} (${guildId}): HTTP ${error.status} — ${error.message || 'error'}`);
        }
        return { ok: false, limitHit: false };
    }
}

/**
 * Registra comandos faltantes uno a uno hasta que todos estén en la API.
 */
async function registerGuildCommandsIncremental(rest, appId, guildId, commandPayloads, options = {}) {
    const delayMs = options.delayMs ?? DEFAULT_POST_DELAY_MS;
    const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
    const batchSize = Math.max(1, options.batchSize ?? 5);
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const payloads = resolveSlashPayloadsForRegister(commandPayloads);

    let posted = 0;
    let failed = 0;
    let lastApiCount = 0;
    let stallPasses = 0;
    let rounds = 0;

    while (rounds < 8) {
        rounds += 1;
        const existing = await getGuildCommands(rest, appId, guildId);
        const existingNames = new Set(existing.map((cmd) => cmd.name));
        const pending = payloads.filter((payload) => !existingNames.has(payload.name));

        if (!pending.length) {
            console.log(`✅ Slash guild ${guildId}: ${existing.length}/${payloads.length} comandos listos.`);
            return {
                created: posted,
                updated: 0,
                skipped: payloads.length,
                failed: 0,
                total: existing.length,
                mode: 'incremental'
            };
        }

        console.log(`🔄 Slash guild ${guildId}: ${pending.length} pendientes (${existing.length}/${payloads.length} en API)...`);
        if (onProgress) onProgress('progress', pending.length, `${existing.length}/${payloads.length}`);

        let limitHit = false;
        for (let i = 0; i < pending.length; i++) {
            const result = await postMissingCommand(rest, appId, guildId, pending[i], timeoutMs);
            if (result.ok) posted += 1;
            else failed += 1;
            if (onProgress) onProgress(result.ok ? 'create' : 'skip', pending[i].name);
            if (result.limitHit) {
                limitHit = true;
                break;
            }

            if ((i + 1) % batchSize === 0) await sleep(2000);
            else await sleep(delayMs);
        }

        if (limitHit) {
            const mid = await getGuildCommands(rest, appId, guildId);
            console.warn(
                `⚠️ Slash guild ${guildId}: tope Discord ${DISCORD_GUILD_COMMAND_LIMIT}. ` +
                `Quedaron ${mid.length}/${payloads.length} (no se puede completar por API).`
            );
            return {
                created: posted,
                updated: 0,
                skipped: 0,
                failed: Math.max(0, payloads.length - mid.length),
                total: mid.length,
                mode: 'incremental-capped'
            };
        }

        await sleep(settleMs);
        const mid = await getGuildCommands(rest, appId, guildId);
        console.log(`   → ${mid.length}/${payloads.length} comandos en API`);

        if (mid.length >= payloads.length) {
            return {
                created: posted,
                updated: 0,
                skipped: payloads.length,
                failed: 0,
                total: mid.length,
                mode: 'incremental'
            };
        }

        if (mid.length === lastApiCount) {
            stallPasses += 1;
            if (stallPasses >= 2) {
                console.warn(
                    `⚠️ Slash guild ${guildId}: sin avance tras reintentos ` +
                    `(${mid.length}/${payloads.length}).`
                );
                return {
                    created: posted,
                    updated: 0,
                    skipped: 0,
                    failed: Math.max(failed, payloads.length - mid.length),
                    total: mid.length,
                    mode: 'incremental-stalled'
                };
            }
        } else {
            stallPasses = 0;
            lastApiCount = mid.length;
        }
    }

    const finalList = await getGuildCommands(rest, appId, guildId);
    return {
        created: posted,
        updated: 0,
        skipped: 0,
        failed: Math.max(0, payloads.length - finalList.length),
        total: finalList.length,
        mode: 'incremental-max-rounds'
    };
}

async function registerGuildCommandsBulk(rest, appId, guildId, commandPayloads, timeoutMs) {
    const result = await withTimeout(
        rest.put(Routes.applicationGuildCommands(appId, guildId), { body: commandPayloads }),
        timeoutMs,
        'PUT'
    );
    const total = Array.isArray(result) ? result.length : commandPayloads.length;
    return { mode: 'bulk', total, failed: 0, created: 0, updated: 0, skipped: 0 };
}

async function registerGuildCommands(rest, appId, guildId, commandPayloads, options = {}) {
    const payloads = resolveSlashPayloadsForRegister(commandPayloads);
    const forceIncremental = options.forceIncremental === true
        || getIncrementalGuildIds().includes(guildId);
    const bulkTimeoutMs = options.bulkTimeoutMs ?? DEFAULT_BULK_TIMEOUT_MS;
    const bulkRetries = Math.max(1, Number(options.bulkRetries || 3));

    // PUT reemplaza el set completo. Es obligatorio cuando el guild ya está en el tope
    // de 100 con comandos viejos: el POST incremental no puede “meter” /accion.
    if (!forceIncremental) {
        let lastBulkError = null;
        for (let attempt = 1; attempt <= bulkRetries; attempt++) {
            try {
                const bulk = await registerGuildCommandsBulk(rest, appId, guildId, payloads, bulkTimeoutMs);
                if (bulk.total >= payloads.length) {
                    return bulk;
                }
                console.warn(
                    `⚠️ PUT slash devolvió ${bulk.total}/${payloads.length} en guild ${guildId} ` +
                    `(intento ${attempt}/${bulkRetries}).`
                );
            } catch (error) {
                lastBulkError = error;
                console.warn(
                    `⚠️ PUT slash falló en guild ${guildId} ` +
                    `(intento ${attempt}/${bulkRetries}: ${error.message || error}).`
                );
            }
            if (attempt < bulkRetries) await sleep(2000 * attempt);
        }

        // Si el guild ya está lleno, incremental solo empeora (HTTP 400 tope 100).
        try {
            const existing = await getGuildCommands(rest, appId, guildId);
            if (existing.length >= DISCORD_GUILD_COMMAND_LIMIT) {
                console.warn(
                    `⚠️ Guild ${guildId} sigue en ${existing.length}/${DISCORD_GUILD_COMMAND_LIMIT}. ` +
                    `No se usa incremental; se necesita PUT bulk exitoso.`
                );
                return {
                    mode: 'bulk-failed',
                    total: existing.length,
                    failed: Math.max(0, payloads.length - existing.length),
                    created: 0,
                    updated: 0,
                    skipped: 0,
                    error: lastBulkError?.message || 'PUT slash falló con guild lleno'
                };
            }
        } catch {
            // seguir a incremental solo si no pudimos leer el estado
        }

        console.warn(`⚠️ PUT slash no completó en guild ${guildId}. Completando uno a uno...`);
    }

    return registerGuildCommandsIncremental(rest, appId, guildId, payloads, options);
}

function prioritizeGuildIds(guildIds, primaryGuildId) {
    const unique = Array.from(new Set(guildIds.filter(Boolean)));
    if (!primaryGuildId || !unique.includes(primaryGuildId)) return unique;
    const others = unique.filter((id) => id !== primaryGuildId);
    return [...others, primaryGuildId];
}

module.exports = {
    DEFAULT_POST_DELAY_MS,
    DEFAULT_REQUEST_TIMEOUT_MS,
    DEFAULT_BULK_TIMEOUT_MS,
    getIncrementalGuildIds,
    registerGuildCommands,
    registerGuildCommandsBulk,
    registerGuildCommandsIncremental,
    prioritizeGuildIds
};
