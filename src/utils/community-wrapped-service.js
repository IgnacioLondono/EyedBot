const defaultStore = require('./community-stats-store');
const defaultLevelingStore = require('./leveling-store');

const WRAPPED_SCHEMA_VERSION = 8;
const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 25;
const WRAPPED_OPENS_MONTH = 12;
const WRAPPED_OPENS_DAY = 15;

function compareUserIds(left, right) {
    const a = String(left);
    const b = String(right);
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : a > b ? 1 : 0;
}

function rankYearXp(memberIds, xpValues, targetUserId) {
    const values = xpValues instanceof Map ? xpValues : new Map(Object.entries(xpValues || {}));
    const ranked = Array.from(new Set([
        ...(memberIds || []).map(String),
        ...Array.from(values.keys(), String)
    ]))
        .map((userId) => ({
            userId,
            xpEarned: Math.max(0, Number.parseInt(values.get(userId) || 0, 10) || 0)
        }))
        .sort((left, right) => (
            right.xpEarned - left.xpEarned || compareUserIds(left.userId, right.userId)
        ));
    const index = ranked.findIndex((entry) => entry.userId === String(targetUserId));
    return index < 0 ? null : index + 1;
}

function getPastTrackingYears(trackingStartedAt, timezone, now = new Date(), dateKey = defaultStore.dateKey) {
    if (!trackingStartedAt) return [];
    const firstYear = Number(dateKey(trackingStartedAt, timezone).slice(0, 4));
    const currentYear = Number(dateKey(now, timezone).slice(0, 4));
    if (!Number.isInteger(firstYear) || firstYear >= currentYear) return [];
    return Array.from({ length: currentYear - firstYear }, (_, index) => firstYear + index);
}

function snapshotKey(userId, year) {
    return `${String(userId)}:${Number(year)}`;
}

function selectMissingSnapshotTasks(memberIds, years, finalizedKeys, batchSize = DEFAULT_BATCH_SIZE) {
    const existing = finalizedKeys instanceof Set ? finalizedKeys : new Set(finalizedKeys || []);
    const limit = Math.max(1, Number.parseInt(batchSize, 10) || DEFAULT_BATCH_SIZE);
    const tasks = [];
    for (const year of [...years].sort((a, b) => a - b)) {
        for (const userId of Array.from(new Set(memberIds.map(String))).sort(compareUserIds)) {
            if (!existing.has(snapshotKey(userId, year))) tasks.push({ userId, year });
            if (tasks.length >= limit) return tasks;
        }
    }
    return tasks;
}

function isCurrentSnapshot(payload) {
    return Boolean(
        payload
        && Number.isInteger(payload.year)
        && Object.hasOwn(payload, 'dataFrom')
        && Object.hasOwn(payload, 'dataTo')
        && typeof payload.generatedAt === 'string'
        && payload.finalized === true
        && payload.schemaVersion === WRAPPED_SCHEMA_VERSION
        && Number.isInteger(payload.stats?.rank)
        && payload.story
    );
}

function resolveWrappedSeason(settings, timezone, now = new Date(), dateKey = defaultStore.dateKey) {
    const mode = settings?.wrappedSeasonMode === 'open' || settings?.wrappedSeasonMode === 'closed'
        ? settings.wrappedSeasonMode
        : 'auto';
    const key = dateKey(now, timezone || defaultStore.DEFAULT_TIMEZONE);
    const year = Number(key.slice(0, 4));
    const month = Number(key.slice(5, 7));
    const day = Number(key.slice(8, 10));
    const autoOpen = month > WRAPPED_OPENS_MONTH
        || (month === WRAPPED_OPENS_MONTH && day >= WRAPPED_OPENS_DAY);
    const open = mode === 'open' ? true : mode === 'closed' ? false : autoOpen;
    return {
        mode,
        open,
        year,
        opensOn: `${year}-${String(WRAPPED_OPENS_MONTH).padStart(2, '0')}-${String(WRAPPED_OPENS_DAY).padStart(2, '0')}`,
        autoOpen
    };
}

const COMMUNITY_GAME_ROLES = Object.freeze([
    { key: 'minecraft', label: 'Minecraft', names: ['minecraft'], icon: '/wrapped/games/minecraft.png' },
    { key: 'valorant', label: 'Valorant', names: ['valorant'], icon: '/wrapped/games/valorant.png' },
    { key: 'league', label: 'League of Legends', names: ['league of legends', 'league', 'lol'], icon: '/wrapped/games/league_of_legends.png' },
    { key: 'roblox', label: 'Roblox', names: ['roblox'], icon: '/wrapped/games/roblox.png' },
    { key: 'cs2', label: 'Counter-Strike', names: ['counter-strike', 'counter strike', 'cs2', 'cs'], icon: '/wrapped/games/counter_strike.png' }
]);

function normalizeRoleName(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

async function collectCommunityGames(guild, guildId, year, userId) {
    const byKey = new Map();
    const uid = String(userId);

    // Roles de juegos del servidor (onboarding EyedBot), no presencia Discord "ahora".
    for (const def of COMMUNITY_GAME_ROLES) {
        const role = guild?.roles?.cache?.find((entry) => (
            def.names.includes(normalizeRoleName(entry.name))
        )) || null;
        if (!role) continue;
        // size/has evitan materializar toda la colección de miembros del rol.
        const members = Math.max(0, Number(role.members?.size) || 0);
        if (!members) continue;
        byKey.set(def.key, {
            key: def.key,
            name: def.label,
            icon: def.icon,
            members,
            sessions: 0,
            mine: Boolean(role.members?.has?.(uid)),
            source: 'role'
        });
    }

    // Minijuegos EyedBot (party) del año.
    try {
        const db = require('./database');
        const rows = await db.query(
            `SELECT game_type, COUNT(*) AS sessions
             FROM community_party_sessions
             WHERE guild_id = ?
               AND created_at >= ?
               AND created_at < ?
             GROUP BY game_type`,
            [
                String(guildId),
                `${Number(year)}-01-01 00:00:00.000`,
                `${Number(year) + 1}-01-01 00:00:00.000`
            ]
        );
        for (const row of rows || []) {
            const type = String(row.game_type || '').toLowerCase();
            if (!type) continue;
            const key = `party-${type}`;
            const label = type === 'trivia' ? 'Trivia EyedBot' : type === 'dice' ? 'Dados EyedBot' : `Party ${type}`;
            const sessions = Math.max(0, Number.parseInt(row.sessions, 10) || 0);
            if (!sessions) continue;
            byKey.set(key, {
                key,
                name: label,
                icon: null,
                members: 0,
                sessions,
                mine: false,
                source: 'party'
            });
        }
    } catch {
        // Sin tabla/party aún: se mantienen solo roles.
    }

    return [...byKey.values()]
        .map((game) => ({
            ...game,
            score: (game.members * 10) + (game.sessions * 3) + (game.mine ? 8 : 0)
        }))
        .sort((left, right) => (
            right.score - left.score
            || right.members - left.members
            || left.name.localeCompare(right.name, 'es')
        ))
        .slice(0, 6)
        .map(({ score, ...game }) => game);
}

async function buildFeaturedMembers(guild, annualXp, limit = 5) {
    const ranked = [...annualXp.entries()]
        .map(([userId, xpEarned]) => ({
            userId: String(userId),
            xpEarned: Math.max(0, Number(xpEarned) || 0)
        }))
        .filter((entry) => entry.xpEarned > 0)
        .sort((left, right) => (
            right.xpEarned - left.xpEarned || compareUserIds(left.userId, right.userId)
        ))
        .slice(0, limit);

    // Solo cache de Discord: evitar N fetches que alargan el Wrapped.
    return ranked.map((entry, index) => {
        const member = guild?.members?.cache?.get(entry.userId) || null;
        if (!member || member.user?.bot) {
            return {
                userId: entry.userId,
                displayName: `Miembro`,
                username: entry.userId,
                avatarUrl: null,
                xpEarned: entry.xpEarned,
                rank: index + 1
            };
        }
        return {
            userId: entry.userId,
            displayName: member.displayName || member.user.globalName || member.user.username,
            username: member.user.username,
            avatarUrl: member.displayAvatarURL?.({ size: 128 }) || null,
            xpEarned: entry.xpEarned,
            rank: index + 1
        };
    });
}

async function buildUserAchievements(guildId, userId) {
    try {
        // Mismos desbloqueos que /achievements del portal (tabla achievement_unlocks).
        const db = require('./database');
        const rows = await db.query(
            `SELECT u.achievement_id, u.unlocked_at, d.title, d.description, d.reward_coins
             FROM achievement_unlocks u
             INNER JOIN achievement_definitions d ON d.achievement_id = u.achievement_id
             WHERE u.guild_id = ? AND u.user_id = ? AND d.enabled = TRUE
             ORDER BY u.unlocked_at DESC
             LIMIT 12`,
            [String(guildId), String(userId)]
        );
        return (rows || []).map((row) => ({
            id: String(row.achievement_id),
            title: row.title || String(row.achievement_id),
            description: row.description || '',
            rewardXp: Math.max(0, Number.parseInt(row.reward_coins || 0, 10) || 0),
            unlockedAt: row.unlocked_at ? new Date(row.unlocked_at).toISOString() : null
        }));
    } catch {
        return [];
    }
}

const LIVE_WRAPPED_CACHE_TTL_MS = Math.max(
    30_000,
    Number.parseInt(process.env.COMMUNITY_WRAPPED_LIVE_CACHE_MS, 10) || 180_000
);

function createWrappedService(options = {}) {
    const store = options.store || defaultStore;
    const levelingStore = options.levelingStore || defaultLevelingStore;
    const now = options.now || (() => new Date());
    const liveCache = new Map();
    const memberView = options.memberView || ((member) => ({
        id: member.user.id,
        username: member.user.username,
        displayName: member.displayName || member.user.globalName || member.user.username,
        avatarUrl: member.displayAvatarURL?.({ size: 128 }) || null,
        joinedAt: member.joinedAt?.toISOString?.() || null
    }));

    async function generate({ guildId, userId, year, member, memberIds, finalized, xpValues, guild }) {
        const [period, annualXp, lifetime, community] = await Promise.all([
            store.getUserYearStats(guildId, userId, year),
            xpValues ? Promise.resolve(xpValues) : store.getYearXpValues(guildId, year),
            levelingStore.getUserState(guildId, userId),
            store.getYearCommunityTotals(guildId, year)
        ]);
        const rank = rankYearXp(memberIds, annualXp, userId);
        if (rank === null) throw new Error('El usuario no está incluido entre los miembros humanos');

        const lifetimeLevel = Math.max(0, Number.parseInt(lifetime?.level || 0, 10) || 0);
        const lifetimeXp = Math.max(0, Number.parseInt(lifetime?.xp || 0, 10) || 0);
        const voiceHours = Math.round((period.voiceSeconds / 3600) * 10) / 10;
        const communityVoiceHours = Math.round((community.voiceSeconds / 3600) * 10) / 10;

        const [featuredMembers, achievements, games] = await Promise.all([
            buildFeaturedMembers(guild, annualXp, 5),
            buildUserAchievements(guildId, userId),
            collectCommunityGames(guild, guildId, year, userId)
        ]);
        const yourGames = games.filter((game) => game.mine);
        const communityLead = games.find((game) => !game.mine) || games[0] || null;
        const favoriteGame = yourGames[0]?.name || communityLead?.name || null;
        const gamesCopy = (() => {
            if (yourGames.length && communityLead && yourGames[0].name !== communityLead.name) {
                return `Tú: ${yourGames.map((g) => g.name).slice(0, 2).join(', ')}. En el servidor lidera ${communityLead.name}.`;
            }
            if (yourGames.length) {
                return `Tus juegos este año: ${yourGames.map((g) => g.name).slice(0, 3).join(', ')}.`;
            }
            if (communityLead) {
                return `En la comunidad este año destaca ${communityLead.name}.`;
            }
            return 'Aún no hay roles de juegos ni partidas EyedBot registradas este año.';
        })();

        const highlights = [];
        if (lifetimeLevel > 0) {
            highlights.push(`Tu nivel actual en el servidor es ${lifetimeLevel} (${lifetimeXp.toLocaleString('es')} XP), sincronizado con EyedBot y Discord.`);
        }
        if (period.messages > 0) {
            highlights.push(`Escribiste ${period.messages.toLocaleString('es')} mensajes en la comunidad.`);
        }
        if (period.voiceSeconds > 0) {
            highlights.push(`Compartiste ${Math.round(period.voiceSeconds / 3600)} horas en canales de voz.`);
        }
        if (period.xpEarned > 0) {
            highlights.push(`En ${year} sumaste ${period.xpEarned.toLocaleString('es')} XP de actividad.`);
        }
        if (rank) {
            highlights.push(`Quedaste #${rank} del ranking anual por XP entre miembros humanos.`);
        }
        if (favoriteGame) {
            highlights.push(`${favoriteGame} destaca entre los juegos de la comunidad este año.`);
        }

        const messageShare = community.messages > 0
            ? Math.round((period.messages / community.messages) * 1000) / 10
            : null;
        const voiceShare = community.voiceSeconds > 0
            ? Math.round((period.voiceSeconds / community.voiceSeconds) * 1000) / 10
            : null;
        const story = {
            mode: 'combined',
            messages: {
                value: period.messages,
                serverValue: community.messages,
                sharePct: messageShare,
                perActiveDay: period.activeDays > 0 ? Math.round(period.messages / period.activeDays) : 0,
                favoriteDay: period.favoriteDay,
                copy: period.messages > 0 || community.messages > 0
                    ? `Tú escribiste ${period.messages.toLocaleString('es')} mensajes; el servidor sumó ${community.messages.toLocaleString('es')}${messageShare != null ? ` · aportaste ${messageShare}%` : ''}.`
                    : 'Aún no hay mensajes registrados este año.'
            },
            voice: {
                hours: voiceHours,
                seconds: period.voiceSeconds,
                serverHours: communityVoiceHours,
                serverSeconds: community.voiceSeconds,
                sharePct: voiceShare,
                copy: period.voiceSeconds > 0 || community.voiceSeconds > 0
                    ? `Tú: ${voiceHours} h en voz. Servidor: ${communityVoiceHours} h${voiceShare != null ? ` · ${voiceShare}% del total` : ''}.`
                    : 'Todavía no hay tiempo de voz registrado este año.'
            },
            featuredMembers,
            games: games.map((game) => ({
                key: game.key,
                name: game.name,
                icon: game.icon,
                members: game.members,
                sessions: game.sessions,
                mine: Boolean(game.mine),
                source: game.source
            })),
            gamesCopy,
            favoriteGame,
            growth: {
                memberCount: Number(guild?.memberCount) || 0,
                activeMembers: community.activeMembers,
                totalMessages: community.messages,
                totalVoiceHours: communityVoiceHours,
                peakMonth: community.peakMonth,
                monthly: community.monthly,
                yourActiveDays: period.activeDays,
                yourXpEarned: period.xpEarned,
                yourRank: rank,
                copy: community.activeMembers > 0
                    ? `El servidor tuvo ${community.activeMembers.toLocaleString('es')} activos y ${community.messages.toLocaleString('es')} mensajes. Tú estuviste ${period.activeDays} días${rank ? ` · #${rank}` : ''}.`
                    : 'El crecimiento de este año todavía se está midiendo.'
            },
            achievements,
            achievementsCopy: achievements.length
                ? `Llevas ${achievements.length} logro${achievements.length === 1 ? '' : 's'} desbloqueado${achievements.length === 1 ? '' : 's'} en tu perfil.`
                : 'Todavía no tienes logros desbloqueados en el perfil. Sigue participando.',
            summary: {
                yourMessages: period.messages,
                serverMessages: community.messages,
                yourVoiceHours: voiceHours,
                serverVoiceHours: communityVoiceHours,
                favoriteGame,
                yourRank: rank,
                yourLevel: lifetimeLevel,
                activeMembers: community.activeMembers
            },
            closing: yourGames.length
                ? `Gracias por ser parte de EyedComun. Tú y el servidor compartieron ${yourGames.map((g) => g.name).slice(0, 2).join(' y ')} este año.`
                : 'Gracias por ser parte de EyedComun. Tu año y el del servidor van juntos. Nos vemos en el próximo capítulo.'
        };

        return {
            year: Number(year),
            dataFrom: period.dataFrom,
            dataTo: period.dataTo,
            trackingStartedAt: period.trackingStartedAt,
            timezone: period.timezone,
            generatedAt: now().toISOString(),
            finalized: finalized === true,
            schemaVersion: WRAPPED_SCHEMA_VERSION,
            user: memberView(member),
            stats: {
                messages: period.messages,
                voiceSeconds: period.voiceSeconds,
                voiceMinutes: period.voiceMinutes,
                xpEarned: period.xpEarned,
                activeDays: period.activeDays,
                favoriteDay: period.favoriteDay,
                monthly: period.monthly,
                rank
            },
            lifetime: {
                messages: Math.max(0, Number.parseInt(lifetime?.messageCount || 0, 10) || 0),
                voiceMinutes: Math.max(0, Number.parseInt(lifetime?.voiceMinutes || 0, 10) || 0),
                xp: lifetimeXp,
                level: lifetimeLevel,
                updatedAt: lifetime?.updatedAt || null
            },
            highlights,
            story
        };
    }

    async function getOrGenerate({ guildId, userId, year, member, memberIds, currentYear, guild, xpValues }) {
        const finalized = Number(year) < Number(currentYear);
        if (finalized) {
            const existing = await store.getWrappedSnapshot(guildId, userId, year);
            if (isCurrentSnapshot(existing)) return existing;
        } else {
            const cacheKey = `${String(guildId)}:${String(userId)}:${Number(year)}`;
            const cached = liveCache.get(cacheKey);
            if (cached && cached.expiresAt > Date.now() && isCurrentSnapshot({ ...cached.value, finalized: true })) {
                return cached.value;
            }
            // Cache hit laxo: misma schema + story.
            if (
                cached
                && cached.expiresAt > Date.now()
                && cached.value?.story
                && cached.value?.schemaVersion === WRAPPED_SCHEMA_VERSION
            ) {
                return cached.value;
            }
        }
        const payload = await generate({
            guildId, userId, year, member, memberIds, finalized, guild, xpValues
        });
        if (finalized) {
            await store.saveWrappedSnapshot(guildId, userId, year, payload, payload);
        } else {
            const cacheKey = `${String(guildId)}:${String(userId)}:${Number(year)}`;
            liveCache.set(cacheKey, {
                value: payload,
                expiresAt: Date.now() + LIVE_WRAPPED_CACHE_TTL_MS
            });
            if (liveCache.size > 200) {
                const oldest = liveCache.keys().next().value;
                if (oldest) liveCache.delete(oldest);
            }
        }
        return payload;
    }

    return { generate, getOrGenerate };
}

function createWrappedScheduler(options = {}) {
    const store = options.store || defaultStore;
    const wrapped = options.wrapped || createWrappedService({ store });
    const guildId = String(options.guildId || process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || '').trim();
    const intervalMs = Math.max(
        60_000,
        Number.parseInt(options.intervalMs || process.env.COMMUNITY_WRAPPED_INTERVAL_MS, 10)
            || DEFAULT_INTERVAL_MS
    );
    const batchSize = Math.max(
        1,
        Math.min(500, Number.parseInt(options.batchSize || process.env.COMMUNITY_WRAPPED_BATCH_SIZE, 10)
            || DEFAULT_BATCH_SIZE)
    );
    const logger = options.logger || console;
    let timer = null;
    let running = false;

    async function runOnce(client, at = new Date()) {
        if (running || !client || !guildId) return { skipped: true, reason: running ? 'locked' : 'unavailable' };
        running = true;
        try {
            const guild = client.guilds.cache.get(guildId)
                || await client.guilds.fetch(guildId).catch(() => null);
            if (!guild) return { skipped: true, reason: 'guild_unavailable' };
            const metadata = await store.getTrackingMetadata(guildId);
            const years = getPastTrackingYears(metadata.trackingStartedAt, metadata.timezone, at, store.dateKey);
            if (!years.length) return { processed: 0, pending: 0 };

            const fetched = await guild.members.fetch();
            const members = Array.from(fetched.values()).filter((member) => !member.user?.bot);
            const memberIds = members.map((member) => String(member.user.id));
            const finalized = await store.listFinalizedWrappedKeys(guildId, years, WRAPPED_SCHEMA_VERSION);
            const tasks = selectMissingSnapshotTasks(memberIds, years, finalized, batchSize);
            const membersById = new Map(members.map((member) => [String(member.user.id), member]));
            const xpByYear = new Map();
            let processed = 0;

            for (const task of tasks) {
                try {
                    if (!xpByYear.has(task.year)) {
                        xpByYear.set(task.year, await store.getYearXpValues(guildId, task.year));
                    }
                    const payload = await wrapped.generate({
                        guildId,
                        userId: task.userId,
                        year: task.year,
                        member: membersById.get(task.userId),
                        memberIds,
                        finalized: true,
                        xpValues: xpByYear.get(task.year),
                        guild
                    });
                    await store.saveWrappedSnapshot(guildId, task.userId, task.year, payload, payload);
                    processed += 1;
                } catch (error) {
                    logger.warn(
                        `[community-wrapped] Falló ${task.userId}/${task.year}:`,
                        error?.message || error
                    );
                }
            }
            return { processed, pending: tasks.length };
        } finally {
            running = false;
        }
    }

    function start(client) {
        if (timer || !client || !guildId) return;
        setImmediate(() => runOnce(client).catch((error) => {
            logger.warn('[community-wrapped] Falló cierre anual:', error?.message || error);
        }));
        timer = setInterval(() => {
            runOnce(client).catch((error) => {
                logger.warn('[community-wrapped] Falló cierre anual:', error?.message || error);
            });
        }, intervalMs);
        timer.unref?.();
    }

    function stop() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    return { runOnce, start, stop, get running() { return running; } };
}

module.exports = {
    WRAPPED_SCHEMA_VERSION,
    WRAPPED_OPENS_MONTH,
    WRAPPED_OPENS_DAY,
    compareUserIds,
    rankYearXp,
    getPastTrackingYears,
    snapshotKey,
    selectMissingSnapshotTasks,
    isCurrentSnapshot,
    resolveWrappedSeason,
    createWrappedService,
    createWrappedScheduler
};
