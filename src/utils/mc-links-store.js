const db = require('./database');

let ensurePromise = null;

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS mc_links (
    discord_id VARCHAR(32) NOT NULL,
    guild_id VARCHAR(32) NOT NULL,
    mc_name VARCHAR(32) NOT NULL,
    mc_uuid VARCHAR(64) NULL,
    bedrock_name VARCHAR(32) NULL,
    linked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    active TINYINT(1) NOT NULL DEFAULT 1,
    PRIMARY KEY (discord_id, guild_id),
    UNIQUE KEY uq_mc_links_name_guild (guild_id, mc_name),
    INDEX idx_mc_links_active (guild_id, active),
    INDEX idx_mc_links_uuid (mc_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

const ALTER_BEDROCK = 'ALTER TABLE mc_links ADD COLUMN bedrock_name VARCHAR(32) NULL AFTER mc_uuid';
const ALTER_BEDROCK_UUID =
    'ALTER TABLE mc_links ADD COLUMN bedrock_uuid VARCHAR(64) NULL AFTER bedrock_name';

function normalizeName(name) {
    return String(name || '').trim().slice(0, 32);
}

function normalizeUuid(uuid) {
    const raw = String(uuid || '').trim();
    if (!raw) return null;
    return raw.slice(0, 64);
}

function mapRow(row) {
    if (!row) return null;
    return {
        discordId: String(row.discord_id),
        guildId: String(row.guild_id),
        mcName: String(row.mc_name),
        mcUuid: row.mc_uuid ? String(row.mc_uuid) : null,
        bedrockName: row.bedrock_name ? String(row.bedrock_name) : null,
        bedrockUuid: row.bedrock_uuid ? String(row.bedrock_uuid) : null,
        linkedAt: row.linked_at,
        updatedAt: row.updated_at,
        active: Number(row.active) === 1
    };
}

async function columnExists(columnName) {
    try {
        const rows = await db.query(
            `SELECT COUNT(*) AS c
             FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'mc_links'
               AND COLUMN_NAME = ?`,
            [String(columnName)]
        );
        return Number(rows?.[0]?.c || 0) > 0;
    } catch {
        return false;
    }
}

async function ensureColumn(columnName, sql) {
    if (await columnExists(columnName)) return;
    try {
        await db.query(sql);
    } catch (error) {
        const msg = String(error?.message || '');
        const code = String(error?.code || '');
        if (/Duplicate column|exists|ER_DUP_FIELDNAME|duplicate/i.test(`${msg} ${code}`)) {
            return;
        }
        throw error;
    }
}

async function ensureTable() {
    if (!ensurePromise) {
        ensurePromise = (async () => {
            await db.query(CREATE_SQL);
            await ensureColumn('bedrock_name', ALTER_BEDROCK);
            await ensureColumn('bedrock_uuid', ALTER_BEDROCK_UUID);
        })().catch((error) => {
            ensurePromise = null;
            throw error;
        });
    }
    await ensurePromise;
}

async function getByDiscord(discordId, guildId) {
    await ensureTable();
    const rows = await db.query(
        'SELECT * FROM mc_links WHERE discord_id = ? AND guild_id = ? LIMIT 1',
        [String(discordId), String(guildId)]
    );
    return mapRow(rows?.[0]);
}

function nameVariants(mcName) {
    const n = normalizeName(mcName);
    if (!n) return [];
    const out = new Set([n]);
    if (n.startsWith('.')) out.add(n.slice(1));
    else out.add(`.${n}`);
    return [...out];
}

async function getByMcName(mcName, guildId) {
    await ensureTable();
    const variants = nameVariants(mcName);
    if (!variants.length) return null;
    const ph = variants.map(() => '?').join(', ');
    const rows = await db.query(
        `SELECT * FROM mc_links
         WHERE guild_id = ?
           AND (mc_name IN (${ph}) OR bedrock_name IN (${ph}))
         LIMIT 1`,
        [String(guildId), ...variants, ...variants]
    );
    return mapRow(rows?.[0]);
}

async function listActive(guildId) {
    await ensureTable();
    const rows = await db.query(
        'SELECT * FROM mc_links WHERE guild_id = ? AND active = 1 ORDER BY linked_at DESC',
        [String(guildId)]
    );
    return (rows || []).map(mapRow);
}

async function upsertLink({
    discordId,
    guildId,
    mcName,
    mcUuid = null,
    bedrockName = null,
    bedrockUuid = null,
    active = true
}) {
    await ensureTable();
    const name = normalizeName(mcName);
    if (!name) throw new Error('Nick de Minecraft inválido');
    const bed = bedrockName ? normalizeName(bedrockName) : null;
    const bedUuid = normalizeUuid(bedrockUuid);

    await db.query(
        `INSERT INTO mc_links (discord_id, guild_id, mc_name, mc_uuid, bedrock_name, bedrock_uuid, linked_at, updated_at, active)
         VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), ?)
         ON DUPLICATE KEY UPDATE
            mc_name = VALUES(mc_name),
            mc_uuid = VALUES(mc_uuid),
            bedrock_name = VALUES(bedrock_name),
            bedrock_uuid = VALUES(bedrock_uuid),
            active = VALUES(active),
            updated_at = CURRENT_TIMESTAMP(3)`,
        [String(discordId), String(guildId), name, normalizeUuid(mcUuid), bed, bedUuid, active ? 1 : 0]
    );

    return getByDiscord(discordId, guildId);
}

async function setActive(discordId, guildId, active) {
    await ensureTable();
    await db.query(
        'UPDATE mc_links SET active = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE discord_id = ? AND guild_id = ?',
        [active ? 1 : 0, String(discordId), String(guildId)]
    );
    return getByDiscord(discordId, guildId);
}

async function updateUuid(discordId, guildId, mcUuid) {
    await ensureTable();
    await db.query(
        'UPDATE mc_links SET mc_uuid = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE discord_id = ? AND guild_id = ?',
        [normalizeUuid(mcUuid), String(discordId), String(guildId)]
    );
    return getByDiscord(discordId, guildId);
}

module.exports = {
    ensureTable,
    normalizeName,
    getByDiscord,
    getByMcName,
    listActive,
    upsertLink,
    setActive,
    updateUuid
};
