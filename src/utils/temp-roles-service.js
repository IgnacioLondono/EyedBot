const crypto = require('crypto');
const store = require('./temp-roles-store');

let intervalRef = null;

function makeId() {
    return `tr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function canManageRole(me, role) {
    if (!me || !role) return false;
    if (!me.permissions.has('ManageRoles')) return false;
    if (role.managed) return false;
    if (role.id === role.guild.id) return false; // @everyone
    const highest = me.roles.highest;
    return Boolean(highest && role.comparePositionTo(highest) < 0);
}

async function assignTempRole(client, {
    guildId,
    userId,
    roleId,
    days,
    reason = '',
    createdBy = 'panel'
} = {}) {
    const guild = client.guilds.cache.get(String(guildId));
    if (!guild) throw new Error('Servidor no encontrado');

    const me = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
    if (!me) throw new Error('No se pudo validar al bot');

    const member = await guild.members.fetch(String(userId)).catch(() => null);
    if (!member) throw new Error('Usuario no encontrado en el servidor');

    const role = await guild.roles.fetch(String(roleId)).catch(() => null);
    if (!role) throw new Error('Rol no encontrado');
    if (!canManageRole(me, role)) {
        throw new Error('El bot no puede asignar ese rol (permisos o jerarquía)');
    }

    const safeDays = store.clampDays(days);
    const expiresAt = new Date(Date.now() + safeDays * 24 * 60 * 60_000).toISOString();
    const actionReason = String(reason || `Rol temporal ${safeDays}d desde el panel`).slice(0, 400);

    if (!member.roles.cache.has(role.id)) {
        await member.roles.add(role, actionReason);
    }

    // Si ya hay una activa mismo user+role, extender/reemplazar
    const existing = store.listAssignments(guild.id).find(
        (row) => row.userId === member.id && row.roleId === role.id && row.status === 'active'
    );
    const assignment = store.upsertAssignment({
        id: existing?.id || makeId(),
        guildId: guild.id,
        userId: member.id,
        roleId: role.id,
        userTag: member.user?.tag || member.displayName || member.id,
        roleName: role.name,
        days: safeDays,
        reason: actionReason,
        createdAt: existing?.createdAt || new Date().toISOString(),
        expiresAt,
        createdBy: String(createdBy || 'panel').slice(0, 80),
        status: 'active'
    });

    return assignment;
}

async function revokeTempRole(client, assignmentId, { reason = 'Rol temporal revocado desde el panel' } = {}) {
    const row = store.getAssignment(assignmentId);
    if (!row) throw new Error('Asignación no encontrada');
    if (row.status !== 'active') return row;

    const guild = client.guilds.cache.get(row.guildId);
    if (guild) {
        const me = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
        const member = await guild.members.fetch(row.userId).catch(() => null);
        const role = await guild.roles.fetch(row.roleId).catch(() => null);
        if (me && member && role && member.roles.cache.has(role.id) && canManageRole(me, role)) {
            await member.roles.remove(role, String(reason).slice(0, 400)).catch(() => null);
        }
    }

    return store.markStatus(row.id, 'revoked');
}

async function expireOne(client, row) {
    const guild = client.guilds.cache.get(row.guildId);
    if (guild) {
        const me = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
        const member = await guild.members.fetch(row.userId).catch(() => null);
        const role = await guild.roles.fetch(row.roleId).catch(() => null);
        if (me && member && role && member.roles.cache.has(role.id) && canManageRole(me, role)) {
            await member.roles.remove(role, `Rol temporal vencido (${row.days}d)`).catch(() => null);
        }
    }
    return store.markStatus(row.id, 'expired');
}

async function sweepExpiredTempRoles(client) {
    const due = store.listDueAssignments(Date.now());
    let removed = 0;
    for (const row of due) {
        try {
            await expireOne(client, row);
            removed += 1;
        } catch (error) {
            console.warn(`[temp-roles] no se pudo vencer ${row.id}:`, error?.message || error);
        }
    }
    return { checked: due.length, removed };
}

function startTempRolesScheduler(client) {
    if (intervalRef) return;
    const tick = () => {
        sweepExpiredTempRoles(client).catch((error) => {
            console.warn('[temp-roles] sweep falló:', error?.message || error);
        });
    };
    tick();
    intervalRef = setInterval(tick, 60_000);
    intervalRef.unref?.();
    console.log('⏳ Scheduler de roles temporales activo.');
}

function stopTempRolesScheduler() {
    if (!intervalRef) return;
    clearInterval(intervalRef);
    intervalRef = null;
}

module.exports = {
    assignTempRole,
    revokeTempRole,
    sweepExpiredTempRoles,
    startTempRolesScheduler,
    stopTempRolesScheduler,
    listAssignments: store.listAssignments
};
