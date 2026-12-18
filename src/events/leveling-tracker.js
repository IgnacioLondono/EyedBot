const { ChannelType, PermissionsBitField } = require('discord.js');
const levelingStore = require('../utils/leveling-store');
const guildActivityStore = require('../utils/guild-activity-store');
const communityStatsStore = require('../utils/community-stats-store');
const communityProgress = require('../utils/community-challenges-achievements');
const { communityEventBus } = require('../utils/community-event-bus');
const { getLevelFromXp, sanitizeDifficulty, scaleXpByMultiplier } = require('../utils/leveling-math');
const { parseRoleRewards } = require('../utils/leveling-rewards');
const mainBotGuildControl = require('../utils/main-bot-guild-control');
const {
    awardCoinsForXp,
    awardCoinsForLevelUp,
    awardCoinsForVoiceMinute
} = require('../utils/economy-rewards');

const messageCooldownMap = new Map();
const voiceAnalyticsSessions = new Map();
let voiceLoopTimer = null;
let voiceLoopRunning = false;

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
    }, `ranking:${guildId}`, 3000);
}

function getVoiceSessionKey(guildId, userId) {
    return `${guildId}:${userId}`;
}

function resolveEffectiveXpMultiplier(cfg) {
    const endsAt = Date.parse(cfg?.boostEndsAt || '');
    if (Number.isFinite(endsAt) && endsAt > Date.now()) {
        const boost = Number(cfg?.boostMultiplier);
        if (Number.isFinite(boost) && boost > 0) return boost;
    }
    return cfg?.xpMultiplier;
}

function canTrackVoiceChannel(channel) {
    return channel && (channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice);
}

async function beginVoiceAnalyticsSession(member, channel, startedAt = Date.now()) {
    if (!member?.guild || !member.user || member.user.bot || !canTrackVoiceChannel(channel)) return;
    const sessionKey = getVoiceSessionKey(member.guild.id, member.user.id);
    if (voiceAnalyticsSessions.has(sessionKey)) return;
    await communityStatsStore.beginVoiceSession(member.guild.id, member.user.id, new Date(startedAt));
    voiceAnalyticsSessions.set(sessionKey, {
        guildId: member.guild.id,
        userId: member.user.id,
        startedAt,
        legacyRemainderSeconds: 0
    });
}

async function checkpointVoiceAnalyticsSession(guildId, userId, endedAt = Date.now(), close = false) {
    const sessionKey = getVoiceSessionKey(guildId, userId);
    const session = voiceAnalyticsSessions.get(sessionKey);
    if (!session) return 0;

    const earnedSeconds = await communityStatsStore.checkpointVoiceSession(
        guildId, userId, new Date(endedAt), close
    );
    const accumulated = nonNegativeSeconds(session.legacyRemainderSeconds) + earnedSeconds;
    const earnedMinutes = Math.floor(accumulated / 60);
    session.legacyRemainderSeconds = accumulated % 60;
    if (earnedMinutes > 0) {
        await levelingStore.incrementUserStats(guildId, userId, { voiceMinutes: earnedMinutes });
        await guildActivityStore.incrementGuildMetric(guildId, 'voiceMinutes', earnedMinutes).catch(() => null);
    }
    if (earnedSeconds > 0) {
        await communityProgress.evaluateUser(guildId, userId).catch(() => null);
        emitStatsInvalidations(guildId, userId, 'voice');
    }
    if (close) voiceAnalyticsSessions.delete(sessionKey);
    return earnedSeconds;
}

function nonNegativeSeconds(value) {
    return Math.max(0, Number.parseInt(value || 0, 10) || 0);
}

async function flushVoiceAnalyticsSession(guildId, userId, endedAt = Date.now()) {
    return checkpointVoiceAnalyticsSession(guildId, userId, endedAt, true);
}

function randInt(min, max) {
    const low = Math.max(0, Number.parseInt(min, 10) || 0);
    const high = Math.max(low, Number.parseInt(max, 10) || low);
    return low + Math.floor(Math.random() * (high - low + 1));
}

async function sendLevelUpAnnouncements(member, oldLevel, newLevel, cfg) {
    const channelId = String(cfg?.levelUpAnnounceChannelId || '').trim();
    if (!channelId || !member?.guild?.id || newLevel <= oldLevel) return;

    const guild = member.guild;
    const channel =
        guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel || !channel.isTextBased?.()) return;

    const me = guild.members.me;
    if (!me?.permissionsIn(channel)?.has(PermissionsBitField.Flags.SendMessages)) return;

    const mention = `<@${member.user.id}>`;

    const start = Math.max(1, oldLevel + 1);
    const end = Math.max(start, newLevel);
    const span = end - start + 1;

    try {
        if (span <= 5) {
            for (let lvl = start; lvl <= end; lvl += 1) {
                await channel.send({
                    content: `¡Felicidades ${mention}! Has alcanzado el nivel ${lvl}.`
                });
            }
        } else {
            await channel.send({
                content: `¡Felicidades ${mention}! Has pasado del nivel ${oldLevel} al ${newLevel}.`
            });
        }
    } catch (err) {
        console.warn('[leveling] No se pudo enviar aviso de nivel:', err?.message || err);
    }
}

async function applyRoleRewards(member, level, rewards) {
    if (!member || !member.guild) return;

    const me = member.guild.members.me;
    if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageRoles)) return;

    const sorted = [...rewards].sort((a, b) => a.level - b.level);
    const unlocked = sorted.filter((r) => level >= r.level);
    if (!unlocked.length) return;

    const currentReward = unlocked[unlocked.length - 1];
    const lowerRewards = unlocked.slice(0, -1);

    for (const prev of lowerRewards) {
        if (!member.roles.cache.has(prev.roleId)) continue;
        const prevRole = member.guild.roles.cache.get(prev.roleId)
            || await member.guild.roles.fetch(prev.roleId).catch(() => null);
        if (!prevRole) continue;
        if (me.roles.highest.position <= prevRole.position) continue;
        await member.roles.remove(prevRole, `Level automático: reemplazo por nivel ${level}`).catch(() => null);
    }

    const role = member.guild.roles.cache.get(currentReward.roleId)
        || await member.guild.roles.fetch(currentReward.roleId).catch(() => null);
    if (!role) return;
    if (me.roles.highest.position <= role.position) return;
    if (!member.roles.cache.has(role.id)) {
        await member.roles.add(role, `Level automático: nivel ${level}`).catch(() => null);
    }
}

/**
 * Aplica un cambio de XP (positivo o negativo). Usado por el tracker y por /xp.
 * @returns {{ oldXp, newXp, oldLevel, newLevel, delta } | null}
 */
async function applyXpDeltaToMember(member, delta, options = {}) {
    if (!member || !member.guild || member.user?.bot) return null;

    const signedDelta = Number.parseInt(delta, 10);
    if (!Number.isFinite(signedDelta) || signedDelta === 0) return null;

    const force = options.force === true;
    const awardCoins = options.awardCoins !== false;

    const guildId = member.guild.id;
    const userId = member.user.id;

    const cfg = await levelingStore.getLevelingConfig(guildId);
    if (!force && (!cfg || cfg.enabled !== true)) return null;

    const state = await levelingStore.getUserState(guildId, userId);
    const difficulty = sanitizeDifficulty(cfg?.difficulty || {});

    const oldXp = Math.max(0, Number.parseInt(state.xp || 0, 10) || 0);
    const oldLevel = Math.max(0, Number.parseInt(state.level || 0, 10) || 0);
    const newXp = Math.max(0, oldXp + signedDelta);
    const newLevel = getLevelFromXp(newXp, difficulty);

    const nextState = {
        ...state,
        xp: newXp,
        level: newLevel,
        updatedAt: new Date().toISOString()
    };

    await levelingStore.setUserState(guildId, userId, nextState);
    if (signedDelta > 0) {
        await communityStatsStore.incrementDailyUserStats(
            guildId,
            userId,
            { xpEarned: signedDelta }
        ).catch(() => null);
        await communityProgress.evaluateUser(guildId, userId).catch(() => null);
        emitStatsInvalidations(guildId, userId, 'xp');
    }

    if (signedDelta > 0 && awardCoins && cfg?.enabled === true) {
        await awardCoinsForXp(guildId, userId, signedDelta).catch(() => null);
    }

    if (newLevel > oldLevel && cfg?.enabled === true) {
        const rewards = parseRoleRewards(cfg.roleRewards);
        await applyRoleRewards(member, newLevel, rewards);
        await sendLevelUpAnnouncements(member, oldLevel, newLevel, cfg);
        await awardCoinsForLevelUp(guildId, userId, oldLevel, newLevel).catch(() => null);
    }

    return { oldXp, newXp, oldLevel, newLevel, delta: signedDelta };
}

async function awardXpToMember(member, amount, source = 'message') {
    const amt = Math.max(0, Number.parseInt(amount, 10) || 0);
    if (amt <= 0) return null;
    const result = await applyXpDeltaToMember(member, amt, { force: false, awardCoins: true });
    if (!result) return null;
    return levelingStore.getUserState(member.guild.id, member.user.id);
}

async function handleMessageCreate(message) {
    if (!message || !message.guild || message.author?.bot) return;
    if (mainBotGuildControl.isDataCollectionDisabled(message.guild.id)) return;

    await levelingStore.incrementUserStats(message.guild.id, message.author.id, { messageCount: 1 });
    await guildActivityStore.incrementGuildMetric(message.guild.id, 'messages', 1).catch(() => null);
    await communityStatsStore.incrementDailyUserStats(
        message.guild.id,
        message.author.id,
        { messages: 1 }
    ).catch(() => null);
    await communityProgress.evaluateUser(message.guild.id, message.author.id).catch(() => null);
    emitStatsInvalidations(message.guild.id, message.author.id, 'message');

    const cfg = await levelingStore.getLevelingConfig(message.guild.id);
    if (!cfg || cfg.enabled !== true || cfg.messageXpEnabled !== true) return;

    const cooldownMs = Math.max(10000, Number.parseInt(cfg.messageCooldownMs || 45000, 10) || 45000);
    const cooldownKey = `${message.guild.id}:${message.author.id}`;
    const last = messageCooldownMap.get(cooldownKey) || 0;
    const now = Date.now();
    if (now - last < cooldownMs) return;

    messageCooldownMap.set(cooldownKey, now);

    const rawXpGain = randInt(cfg.messageXpMin ?? 10, cfg.messageXpMax ?? 16);
    const xpGain = scaleXpByMultiplier(rawXpGain, resolveEffectiveXpMultiplier(cfg));
    const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!member) return;

    await awardXpToMember(member, xpGain, 'message');
    await communityProgress.evaluateUser(message.guild.id, message.author.id).catch(() => null);
}

async function handleAnalyticsVoiceStateUpdate(oldState, newState) {
    const member = newState?.member || oldState?.member;
    if (!member?.guild || member.user?.bot) return;
    const guildId = member.guild.id;
    if (mainBotGuildControl.isDataCollectionDisabled(guildId)) {
        const userId = member.user.id;
        if (voiceAnalyticsSessions.has(getVoiceSessionKey(guildId, userId))) {
            await flushVoiceAnalyticsSession(guildId, userId, Date.now());
        }
        return;
    }
    const userId = member.user.id;
    const oldChannelId = oldState?.channelId || null;
    const newChannelId = newState?.channelId || null;
    const oldTrackable = canTrackVoiceChannel(oldState?.channel);
    const newTrackable = canTrackVoiceChannel(newState?.channel);

    if (oldChannelId && (!newChannelId || oldChannelId !== newChannelId || !newTrackable)) {
        await flushVoiceAnalyticsSession(guildId, userId, Date.now());
    }

    if (newChannelId && newTrackable && oldChannelId !== newChannelId) {
        await beginVoiceAnalyticsSession(member, newState.channel, Date.now());
    }
}

async function seedVoiceAnalyticsSessions(client) {
    if (!client?.guilds?.cache) return;

    for (const guild of client.guilds.cache.values()) {
        if (mainBotGuildControl.isDataCollectionDisabled(guild.id)) continue;
        const liveMembers = new Map();
        for (const channel of guild.channels.cache.values()) {
            if (!canTrackVoiceChannel(channel)) continue;
            for (const member of channel.members.values()) {
                if (!member.user?.bot) liveMembers.set(member.user.id, { member, channel });
            }
        }
        const persisted = await communityStatsStore.getActiveVoiceSessions(guild.id).catch(() => []);
        for (const session of persisted) {
            const live = liveMembers.get(session.userId);
            if (!live) {
                await communityStatsStore.discardVoiceSession(guild.id, session.userId).catch(() => null);
                continue;
            }
            voiceAnalyticsSessions.set(getVoiceSessionKey(guild.id, session.userId), {
                guildId: guild.id,
                userId: session.userId,
                startedAt: new Date(session.startedAt).getTime(),
                legacyRemainderSeconds: 0
            });
            await checkpointVoiceAnalyticsSession(guild.id, session.userId, Date.now()).catch(() => null);
            liveMembers.delete(session.userId);
        }
        for (const { member, channel } of liveMembers.values()) {
            await beginVoiceAnalyticsSession(member, channel, Date.now()).catch(() => null);
        }
    }
}

function countHumanMembersInVoice(channel) {
    if (!channel || !channel.members) return 0;
    let count = 0;
    channel.members.forEach((member) => {
        if (!member.user?.bot) count += 1;
    });
    return count;
}

async function runVoiceXpCycle(client) {
    if (!client || voiceLoopRunning) return;
    voiceLoopRunning = true;

    try {
        for (const session of Array.from(voiceAnalyticsSessions.values())) {
            await checkpointVoiceAnalyticsSession(session.guildId, session.userId, Date.now()).catch(() => null);
        }
        const guilds = Array.from(client.guilds.cache.values());
        for (const guild of guilds) {
            if (mainBotGuildControl.isDataCollectionDisabled(guild.id)) continue;
            const cfg = await levelingStore.getLevelingConfig(guild.id);
            if (!cfg || cfg.enabled !== true || cfg.voiceXpEnabled !== true) continue;

            const voiceXpPerMinute = scaleXpByMultiplier(
                Math.max(1, Math.min(100, Number.parseInt(cfg.voiceXpPerMinute || 6, 10) || 6)),
                resolveEffectiveXpMultiplier(cfg)
            );
            const requirePeers = cfg.voiceRequirePeers !== false;

            const voiceChannels = guild.channels.cache.filter((channel) => channel.type === ChannelType.GuildVoice);
            for (const channel of voiceChannels.values()) {
                const humanCount = countHumanMembersInVoice(channel);
                if (requirePeers && humanCount < 2) continue;

                for (const member of channel.members.values()) {
                    if (member.user?.bot) continue;
                    await awardXpToMember(member, voiceXpPerMinute, 'voice');
                    await awardCoinsForVoiceMinute(guild.id, member.user.id).catch(() => null);
                }
            }
        }
    } catch (error) {
        console.error('Error en ciclo de XP de voz:', error);
    } finally {
        voiceLoopRunning = false;
    }
}

function startVoiceXpLoop(client) {
    if (voiceLoopTimer) clearInterval(voiceLoopTimer);
    voiceLoopTimer = setInterval(() => {
        runVoiceXpCycle(client);
    }, 60 * 1000);

    runVoiceXpCycle(client);
}

function stopVoiceXpLoop() {
    if (voiceLoopTimer) {
        clearInterval(voiceLoopTimer);
        voiceLoopTimer = null;
    }
}

async function flushAllVoiceAnalyticsSessions() {
    const sessions = Array.from(voiceAnalyticsSessions.values());
    for (const session of sessions) {
        await flushVoiceAnalyticsSession(session.guildId, session.userId, Date.now());
    }
}

module.exports = {
    handleMessageCreate,
    handleAnalyticsVoiceStateUpdate,
    seedVoiceAnalyticsSessions,
    flushAllVoiceAnalyticsSessions,
    startVoiceXpLoop,
    stopVoiceXpLoop,
    awardXpToMember,
    applyXpDeltaToMember
};
