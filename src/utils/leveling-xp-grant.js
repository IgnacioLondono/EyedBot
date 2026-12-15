const levelingStore = require('./leveling-store');
const communityStatsStore = require('./community-stats-store');
const { getLevelFromXp, sanitizeDifficulty } = require('./leveling-math');
const { communityEventBus } = require('./community-event-bus');

function emitStatsInvalidations(guildId, userId, reason) {
    communityEventBus.appendCoalesced({
        guildId,
        type: 'activity.invalidated',
        scope: 'self',
        subjectUserId: userId,
        payload: { reason }
    }, `activity:${guildId}:${userId}`, 2000);
    communityEventBus.appendCoalesced({
        guildId,
        type: 'ranking.invalidated',
        scope: 'guild_public',
        payload: { reason }
    }, `ranking:${guildId}`, 2500);
}

/**
 * Otorga XP al sistema de niveles del servidor (MySQL/JSON + stats diarias).
 * No depende de Discord.js ni de community-challenges (evita ciclos).
 */
async function grantXpByIds(guildId, userId, amount, options = {}) {
    const amt = Math.max(0, Number.parseInt(amount, 10) || 0);
    if (!guildId || !userId || amt <= 0) return null;

    const cfg = await levelingStore.getLevelingConfig(guildId);
    if (options.force !== true && (!cfg || cfg.enabled !== true)) return null;

    const difficulty = sanitizeDifficulty(cfg?.difficulty || {});
    const state = await levelingStore.getUserState(guildId, userId);
    const oldXp = Math.max(0, Number.parseInt(state.xp || 0, 10) || 0);
    const oldLevel = Math.max(0, Number.parseInt(state.level || 0, 10) || 0);
    const newXp = oldXp + amt;
    const newLevel = getLevelFromXp(newXp, difficulty);

    await levelingStore.setUserState(guildId, userId, {
        ...state,
        xp: newXp,
        level: newLevel,
        updatedAt: new Date().toISOString()
    });

    await communityStatsStore.incrementDailyUserStats(
        guildId,
        userId,
        { xpEarned: amt }
    ).catch(() => null);

    emitStatsInvalidations(guildId, userId, options.source || 'xp_grant');

    return { oldXp, newXp, oldLevel, newLevel, delta: amt };
}

module.exports = {
    grantXpByIds
};
