const fs = require('fs');
const path = require('path');

const STORE_PATH = path.join(__dirname, '..', '..', 'data', 'temp-roles.json');

function ensureStore() {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(STORE_PATH)) {
        fs.writeFileSync(STORE_PATH, JSON.stringify({ assignments: [] }, null, 2), 'utf8');
    }
}

function readStore() {
    ensureStore();
    try {
        const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8') || '{}');
        if (!parsed || typeof parsed !== 'object') return { assignments: [] };
        if (!Array.isArray(parsed.assignments)) parsed.assignments = [];
        return parsed;
    } catch {
        return { assignments: [] };
    }
}

function writeStore(data) {
    ensureStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function clampDays(value) {
    const days = Number.parseInt(String(value ?? 1), 10);
    if (!Number.isFinite(days)) return 1;
    return Math.max(1, Math.min(365, days));
}

function normalizeAssignment(raw = {}) {
    const id = String(raw.id || '').trim();
    const guildId = String(raw.guildId || '').replace(/\D/g, '').slice(0, 24);
    const userId = String(raw.userId || '').replace(/\D/g, '').slice(0, 24);
    const roleId = String(raw.roleId || '').replace(/\D/g, '').slice(0, 24);
    if (!id || !guildId || !userId || !roleId) return null;
    return {
        id,
        guildId,
        userId,
        roleId,
        userTag: String(raw.userTag || '').slice(0, 80),
        roleName: String(raw.roleName || '').slice(0, 100),
        days: clampDays(raw.days),
        reason: String(raw.reason || '').slice(0, 400),
        createdAt: String(raw.createdAt || new Date().toISOString()),
        expiresAt: String(raw.expiresAt || ''),
        createdBy: String(raw.createdBy || 'panel'),
        status: raw.status === 'revoked' || raw.status === 'expired' ? raw.status : 'active'
    };
}

function listAssignments(guildId, { includeInactive = false } = {}) {
    const gid = String(guildId || '').replace(/\D/g, '');
    const rows = readStore().assignments
        .map(normalizeAssignment)
        .filter(Boolean)
        .filter((row) => !gid || row.guildId === gid)
        .filter((row) => includeInactive || row.status === 'active');
    rows.sort((a, b) => String(a.expiresAt).localeCompare(String(b.expiresAt)));
    return rows;
}

function getAssignment(id) {
    const key = String(id || '').trim();
    return listAssignments('', { includeInactive: true }).find((row) => row.id === key) || null;
}

function upsertAssignment(entry) {
    const normalized = normalizeAssignment(entry);
    if (!normalized) throw new Error('Asignación inválida');
    const store = readStore();
    const idx = store.assignments.findIndex((row) => String(row.id) === normalized.id);
    if (idx >= 0) store.assignments[idx] = normalized;
    else store.assignments.push(normalized);
    writeStore(store);
    return normalized;
}

function markStatus(id, status) {
    const store = readStore();
    const idx = store.assignments.findIndex((row) => String(row.id) === String(id));
    if (idx < 0) return null;
    store.assignments[idx] = {
        ...store.assignments[idx],
        status: status === 'revoked' || status === 'expired' ? status : 'active'
    };
    writeStore(store);
    return normalizeAssignment(store.assignments[idx]);
}

function listDueAssignments(now = Date.now()) {
    return listAssignments('', { includeInactive: false }).filter((row) => {
        const ends = Date.parse(row.expiresAt);
        return Number.isFinite(ends) && ends <= now;
    });
}

module.exports = {
    clampDays,
    listAssignments,
    getAssignment,
    upsertAssignment,
    markStatus,
    listDueAssignments
};
