// Cargar variables de entorno desde la raíz del proyecto
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const session = require('express-session');
const DiscordOauth2 = require('discord-oauth2');
const axios = require('axios');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const db = require('../src/utils/database');
const billingStore = require('../src/utils/billing-store');
const webpayBilling = require('../src/utils/webpay-billing');
const webPanelConfigStore = require('../src/utils/web-panel-config-store');
const welcomeStore = require('../src/utils/welcome-config-store');
const {
    canonicalWelcomeMediaUrl,
    canonicalPanelMediaUrl,
    extractUploadPath,
    resolveWelcomeUploadFile: resolveLocalUploadFile,
    resolveWelcomeCardBackground,
    applyWelcomeMediaToEmbed
} = require('../src/utils/welcome-upload-resolve');
const { applyGuildEmbedText } = require('../src/utils/embed-text-template');
const { resolveEmbedImageForDiscord } = require('../src/utils/discord-media-url');
const greetingImageStore = require('../src/utils/greeting-image-store');
let welcomeCardUtils = null;
function getWelcomeCardUtils() {
    if (!welcomeCardUtils) {
        welcomeCardUtils = require('../src/utils/welcome-card');
    }
    return welcomeCardUtils;
}
const verifyStore = require('../src/utils/verify-config-store');
const {
    buildVerifyComponents,
    usesReactionVerification,
    syncRestrictedRolePermissions
} = require('../src/utils/verify-service');
const eventsGiveawaysStore = require('../src/utils/events-giveaways-store');
const giveawayService = require('../src/utils/giveaway-service');
const ticketStore = require('../src/utils/ticket-config-store');
const levelingStore = require('../src/utils/leveling-store');
const guildActivityStore = require('../src/utils/guild-activity-store');
const communityStatsStore = require('../src/utils/community-stats-store');
const {
    createWrappedService,
    createWrappedScheduler,
    resolveWrappedSeason
} = require('../src/utils/community-wrapped-service');
const communityChallenges = require('../src/utils/community-challenges-achievements');
const {
    FEATURE_KEYS: COMMUNITY_FEATURE_KEYS,
    isCommunityAdmin,
    getCommunityAdminSettings,
    updateCommunityAdminSettings
} = require('../src/utils/community-admin-settings');
const { createPlansService, PlansError } = require('../src/utils/community-plans-service');
const { createPartyService, PartyError } = require('../src/utils/eyed-party-service');
const { createCommunityShopService, CommunityShopError } = require('../src/utils/community-shop-service');
const { attachPartyWebSocket } = require('../src/utils/eyed-party-websocket');
const { attachRoomsWebSocket, createRoomsTicket } = require('../src/utils/eyed-rooms-websocket');
const { createVoiceMonitor } = require('../src/utils/voice-monitor');
const { attachVoiceMonitorWebSocket } = require('../src/utils/voice-monitor-websocket');
const voiceMonitor = createVoiceMonitor();
let voiceMonitorWebSocket = null;
const {
    communityEventBus,
    HEARTBEAT_MS,
    RETRY_MS,
    REPLAY_LIMIT,
    parseEventId,
    formatSseEvent,
    heartbeatFrame
} = require('../src/utils/community-event-bus');
const communityPlans = createPlansService();
const eyedParty = createPartyService();
const communityShop = createCommunityShopService();
let partyWebSocket = null;
let roomsWebSocket = null;
const {
    safeSecretEqual,
    bearerToken,
    communityUserId,
    communityRateLimitKey,
    signedTargetMatches,
    verifyCommunitySignature,
    consumeCommunityNonce,
    encodeRankingCursor,
    decodeRankingCursor
} = require('../src/utils/community-access');
const tempVoiceStore = require('../src/utils/temp-voice-store');
const antiRaidStore = require('../src/utils/anti-raid-config-store');
const streamAlertStore = require('../src/utils/stream-alert-store');
const {
    fetchTwitchLiveByLogin,
    extractTwitchLoginFromUrlOrName,
    cacheBustPreviewUrl
} = require('../src/utils/twitch-stream-api');
const { buildRichStreamEmbed, buildWatchButtonRow } = require('../src/utils/stream-alert-embed');
const weeklySummaryStore = require('../src/utils/weekly-summary-store');
const weeklySummaryService = require('../src/utils/weekly-summary-service');
const paymentReceiptStore = require('../src/utils/payment-receipt-store');
const paymentReceiptService = require('../src/utils/payment-receipt-service');
const freeGamesStore = require('../src/utils/free-games-store');
const freeGamesService = require('../src/utils/free-games-service');
const crunchyrollStore = require('../src/utils/crunchyroll-store');
const crunchyrollService = require('../src/utils/crunchyroll-service');
const channelSetupTemplates = require('../src/utils/channel-setup-templates');
const { executeGuildNuke } = require('../src/utils/guild-nuke');
const gachaStore = require('../src/utils/gacha-store');
const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    EmbedBuilder,
    PermissionFlagsBits
} = require('discord.js');
const {
    ticketButtonCustomIdForGuild,
    acceptPendingFromWeb,
    claimTicketFromWeb,
    closeTicketFromWeb,
    listPendingRequests,
    listTicketReportSummaries,
    deleteTicketReportFromGuild,
    countTicketReports,
    getTicketReport,
    listActiveTicketChannels,
    listTicketChannelMessages,
    sendWebMessageToTicket
} = require('../src/events/ticket-interaction');
const { sanitizeDifficulty, sanitizeXpMultiplier, getProgress } = require('../src/utils/leveling-math');
const presenceStore = require('../src/utils/presence-store');
const mainBotGuildControl = require('../src/utils/main-bot-guild-control');

const app = express();
const PORT = process.env.WEB_PORT || 3000;
const NODE_ENV = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
const IS_PRODUCTION = NODE_ENV === 'production';

function isPremiumEnforcementEnabled() {
    return webPanelConfigStore.getEffectivePremiumRequired();
}
const {
    handleTwitchEventSubHttpRequest,
    isTwitchEventSubConfigured,
    resolveCallbackUrl: resolveTwitchCallbackUrl
} = require('../src/utils/twitch-eventsub');
const {
    handleYouTubeWebSubHttpRequest,
    isYouTubeWebSubConfigured,
    resolveCallbackUrl: resolveYouTubeCallbackUrl
} = require('../src/utils/youtube-websub');
const {
    handleFeedWebSubHttpRequest,
    isFeedWebSubConfigured,
    resolveCallbackUrl: resolveFeedCallbackUrl
} = require('../src/utils/feed-websub');
const { scheduleAllStreamPushSync } = require('../src/utils/stream-push-sync');
const { isStreamPushConfigured } = require('../src/utils/stream-push-common');

app.post(
    '/webhooks/twitch/eventsub',
    express.raw({ type: 'application/json' }),
    handleTwitchEventSubHttpRequest
);

app.get('/webhooks/youtube/websub', handleYouTubeWebSubHttpRequest);
app.post(
    '/webhooks/youtube/websub',
    express.raw({ type: 'application/json' }),
    handleYouTubeWebSubHttpRequest
);

app.get('/webhooks/feed/websub', handleFeedWebSubHttpRequest);
app.post(
    '/webhooks/feed/websub',
    express.raw({ type: 'application/json' }),
    handleFeedWebSubHttpRequest
);

app.post('/api/billing/webhook',
    rateLimit({
        windowMs: 60 * 1000,
        max: IS_PRODUCTION ? 120 : 500,
        standardHeaders: true,
        legacyHeaders: false
    }),
    express.raw({ type: 'application/json' }),
    async (req, res) => {
    if (!MP_ACCESS_TOKEN) {
        return res.status(503).json({ error: 'Mercado Pago no configurado' });
    }

    let payload = {};
    try {
        if (Buffer.isBuffer(req.body) && req.body.length) {
            payload = JSON.parse(req.body.toString('utf8'));
        }
    } catch {
        payload = {};
    }

    const topic = String(
        req.query.type
        || req.query.topic
        || payload.type
        || payload.topic
        || ''
    ).trim().toLowerCase();

    const resourceUrl = String(payload.resource || req.query.resource || '').trim();
    let preapprovalId = String(
        req.query['data.id']
        || req.query.id
        || payload?.data?.id
        || payload?.id
        || ''
    ).trim();

    if (!preapprovalId && resourceUrl.includes('/preapproval/')) {
        const match = resourceUrl.match(/\/preapproval\/([^/?]+)/i);
        preapprovalId = String(match?.[1] || '').trim();
    }

    if (IS_PRODUCTION && !MP_WEBHOOK_SECRET) {
        return res.status(503).json({ error: 'Webhook de Mercado Pago no configurado de forma segura' });
    }
    if (MP_WEBHOOK_SECRET && !validateMercadoPagoWebhookSignature(req, preapprovalId)) {
        return res.status(401).json({ error: 'Firma MP inválida' });
    }

    if (!preapprovalId) {
        return res.json({ ok: true, ignored: true, reason: 'no_preapproval_id' });
    }

    try {
        const subscription = await mercadoPagoRequest('get', `/preapproval/${encodeURIComponent(preapprovalId)}`);
        const discordUserId = parseUserIdFromExternalReference(subscription?.external_reference);
        if (!discordUserId) {
            return res.json({ ok: true, ignored: true, reason: 'missing_external_reference' });
        }

        const statusKey = mapMercadoPagoStatusToBillingStatus(subscription?.status);
        const fingerprint = `mp:${preapprovalId}:${statusKey}:${String(subscription?.last_modified || subscription?.date_modified || '')}`;
        const alreadyProcessed = await billingStore.hasProcessedEvent(fingerprint);
        if (alreadyProcessed) {
            return res.json({ ok: true, ignored: true, reason: 'event_already_processed' });
        }

        await persistMercadoPagoSubscriptionForUser(discordUserId, subscription, topic || 'mp_webhook');
        await billingStore.markEventProcessed(fingerprint, { sourceEvent: topic || 'mp_webhook' });
        return res.json({ ok: true });
    } catch (error) {
        console.error('❌ Error procesando webhook Mercado Pago:', error?.response?.data || error?.message || error);
        return res.status(500).json({ error: 'No se pudo procesar webhook' });
    }
});

function buildStreamPushStatus() {
    return {
        publicOriginConfigured: isStreamPushConfigured(),
        twitch: {
            configured: isTwitchEventSubConfigured(),
            callbackUrl: resolveTwitchCallbackUrl() || null
        },
        youtube: {
            configured: isYouTubeWebSubConfigured(),
            callbackUrl: resolveYouTubeCallbackUrl() || null
        },
        feed: {
            configured: isFeedWebSubConfigured(),
            callbackUrl: resolveFeedCallbackUrl() || null
        }
    };
}

app.get('/health', async (req, res) => {
    let dbOk = false;
    try {
        dbOk = await Promise.race([
            safeDbGet('__health_ping__', null, 2500).then(() => true),
            timeoutAfter(3000, 'health db ping')
        ]).then(() => true).catch(() => false);
    } catch {
        dbOk = false;
    }

    res.status(200).json({
        ok: true,
        service: 'web-panel',
        botConnected: Boolean(getBotClient()?.user?.id),
        dbOk,
        sessionCacheSize: sessionL1Cache.size
    });
});

const DISCORD_SNOWFLAKE_RE = /^\d{17,20}$/;

function requireEyedBotApiKey(req, res, next) {
    const key = String(process.env.EYEDBOT_API_KEY || '').trim();
    if (!key) {
        return res.status(503).json({ success: false, error: 'Presence API not configured' });
    }
    const auth = String(req.headers.authorization || '').trim();
    if (auth !== `Bearer ${key}`) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    return next();
}

async function resolveLivePresence(discordUserId) {
    const cached = presenceStore.getPresence(discordUserId);
    if (cached) return cached;

    if (!getBotClient()) return null;

    const filter = presenceStore.getPresenceGuildFilter();
    const guildIds = filter
        ? Array.from(filter)
        : Array.from(getBotClient().guilds.cache.keys());

    for (const guildId of guildIds) {
        if (mainBotGuildControl.isHiddenFromPanel(String(guildId))) continue;
        let guild = getBotClient().guilds.cache.get(String(guildId));
        if (!guild) {
            guild = await getBotClient().guilds.fetch(String(guildId)).catch(() => null);
        }
        if (!guild) continue;

        try {
            let member = guild.members.cache.get(discordUserId);
            if (!member) {
                member = await guild.members.fetch({ user: discordUserId, force: true });
            }
            const payload = presenceStore.serializeFromMember(member);
            if (payload) {
                presenceStore.setPresence(discordUserId, payload);
                return payload;
            }
        } catch {
            // Usuario no está en este guild
        }
    }

    return null;
}

app.get('/api/presence/:discordUserId', requireEyedBotApiKey, async (req, res) => {
    const discordUserId = String(req.params.discordUserId || '').trim();
    if (!DISCORD_SNOWFLAKE_RE.test(discordUserId)) {
        return res.status(400).json({ success: false, error: 'Invalid Discord user ID' });
    }

    if (!getBotClient()?.user?.id) {
        return res.status(503).json({ success: false, error: 'Bot not connected' });
    }

    try {
        const data = await resolveLivePresence(discordUserId);
        if (!data) {
            return res.status(404).json({
                success: false,
                error: 'User not found in tracked guilds or no presence cached'
            });
        }

        return res.status(200).json({ success: true, data });
    } catch (error) {
        console.error('Error en GET /api/presence:', error?.message || error);
        return res.status(500).json({ success: false, error: 'Internal server error' });
    }
});

function resolveWebOrigin(req) {
    const explicit = String(WEB_PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '');
    if (explicit) return explicit;
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    if (!host) return '';
    return `${proto}://${host}`;
}

function mapMercadoPagoStatusToBillingStatus(status = '') {
    const normalized = String(status || '').trim().toLowerCase();
    if (normalized === 'authorized') return 'active';
    if (normalized === 'paused') return 'past_due';
    if (normalized === 'cancelled' || normalized === 'canceled') return 'canceled';
    if (normalized === 'pending') return 'inactive';
    return 'inactive';
}

function buildMercadoPagoExternalReference(userId = '') {
    return `${MP_EXTERNAL_REFERENCE_PREFIX}:${String(userId || '').trim()}`;
}

function parseUserIdFromExternalReference(externalReference = '') {
    const raw = String(externalReference || '').trim();
    if (!raw) return '';
    const [prefix, ...rest] = raw.split(':');
    if (prefix !== MP_EXTERNAL_REFERENCE_PREFIX || !rest.length) return '';
    return String(rest.join(':') || '').trim();
}

function parseMercadoPagoSignatureHeader(signatureHeader = '') {
    const raw = String(signatureHeader || '').trim();
    if (!raw) return { ts: '', v1: '' };
    return raw
        .split(',')
        .map((part) => part.trim())
        .reduce((acc, part) => {
            const [k, ...rest] = part.split('=');
            const key = String(k || '').trim().toLowerCase();
            const value = String(rest.join('=') || '').trim();
            if (key === 'ts') acc.ts = value;
            if (key === 'v1') acc.v1 = value.toLowerCase();
            return acc;
        }, { ts: '', v1: '' });
}

function timingSafeEqualHex(expectedHex = '', providedHex = '') {
    try {
        const a = Buffer.from(String(expectedHex || '').trim().toLowerCase(), 'hex');
        const b = Buffer.from(String(providedHex || '').trim().toLowerCase(), 'hex');
        if (!a.length || !b.length || a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}

function validateMercadoPagoWebhookSignature(req, preapprovalId = '') {
    if (!MP_WEBHOOK_SECRET) return !IS_PRODUCTION;
    const signatureHeader = req.headers['x-signature'];
    const requestId = String(req.headers['x-request-id'] || '').trim();
    const { ts, v1 } = parseMercadoPagoSignatureHeader(signatureHeader);
    if (!ts || !v1 || !requestId || !preapprovalId) return false;

    // Patrón de manifiesto recomendado por Mercado Pago para webhooks.
    const manifest = `id:${preapprovalId};request-id:${requestId};ts:${ts};`;
    const expected = crypto
        .createHmac('sha256', MP_WEBHOOK_SECRET)
        .update(manifest)
        .digest('hex');
    return timingSafeEqualHex(expected, v1);
}

async function mercadoPagoRequest(method, endpoint, body = undefined, params = undefined) {
    if (!MP_ACCESS_TOKEN) {
        throw new Error('Mercado Pago no configurado');
    }
    const url = `https://api.mercadopago.com${endpoint}`;
    const response = await axios({
        method,
        url,
        data: body,
        params,
        timeout: 15000,
        headers: {
            Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
            'Content-Type': 'application/json'
        }
    });
    return response.data;
}

function envValue(name, fallback = '') {
    const raw = process.env[name];
    if (raw === undefined || raw === null) return fallback;
    return String(raw).trim();
}

const CLIENT_ID = envValue('CLIENT_ID') || envValue('DISCORD_CLIENT_ID');
const CLIENT_SECRET = envValue('CLIENT_SECRET') || envValue('DISCORD_CLIENT_SECRET');
const OWNER_IDS_FILE = path.join(__dirname, '..', 'data', 'web-owner-discord-ids.json');

function parseDiscordIdList(raw) {
    return String(raw || '')
        .split(',')
        .map((value) => String(value || '').trim().replace(/^['"]+|['"]+$/g, ''))
        .filter(Boolean);
}

function readOwnerDiscordIds() {
    const ids = parseDiscordIdList([
        envValue('WEB_OWNER_DISCORD_ID'),
        envValue('WEB_OWNER_DISCORD_IDS')
    ].filter(Boolean).join(','));

    try {
        if (fs.existsSync(OWNER_IDS_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(OWNER_IDS_FILE, 'utf8'));
            const extra = Array.isArray(parsed) ? parsed : parsed?.ids;
            if (Array.isArray(extra)) ids.push(...parseDiscordIdList(extra.join(',')));
        }
    } catch (error) {
        console.warn('No se pudo leer propietarios extra:', error?.message || error);
    }

    return [...new Set(ids)];
}

const OWNER_DISCORD_IDS = readOwnerDiscordIds();
const PREMIUM_DISCORD_IDS = (() => {
    const raw = envValue('WEB_PREMIUM_DISCORD_IDS', '399740358101303316');

    return raw
        .split(',')
        .map((value) => String(value || '').trim().replace(/^['"]+|['"]+$/g, ''))
        .filter(Boolean);
})();
/** Tarjeta PNG / imagen con fondo en bienvenidas — activar con WELCOME_CARD_STYLE_ENABLED=true en Portainer. */
const WELCOME_CARD_STYLE_ENABLED = envValue('WELCOME_CARD_STYLE_ENABLED', 'true').toLowerCase() === 'true';
const WEB_PUBLIC_ORIGIN = envValue('WEB_PUBLIC_ORIGIN') || envValue('PUBLIC_ORIGIN');
const MP_ACCESS_TOKEN = envValue('MP_ACCESS_TOKEN');
const MP_WEBHOOK_SECRET = envValue('MP_WEBHOOK_SECRET');
const SESSION_SECRET = envValue('SESSION_SECRET');
const BOT_INVITE_PERMISSIONS = envValue('BOT_INVITE_PERMISSIONS', '0');
const ALLOW_INSECURE_LOCAL_ORIGIN = envValue('ALLOW_INSECURE_LOCAL_ORIGIN', 'false').toLowerCase() === 'true';
const WEB_ALLOWED_ORIGINS = envValue('WEB_ALLOWED_ORIGINS')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
const MP_REASON = envValue('MP_REASON', 'EyedPlus+ mensual');
const MP_BACK_URL = envValue('MP_BACK_URL');
const MP_CURRENCY_ID = envValue('MP_CURRENCY_ID', 'USD');
const MP_MONTHLY_AMOUNT_RAW = Number.parseFloat(envValue('MP_MONTHLY_AMOUNT', '9.99'));
const MP_MONTHLY_AMOUNT = Number.isFinite(MP_MONTHLY_AMOUNT_RAW) && MP_MONTHLY_AMOUNT_RAW > 0
    ? MP_MONTHLY_AMOUNT_RAW
    : 9.99;
const MP_EXTERNAL_REFERENCE_PREFIX = envValue('MP_EXTERNAL_REFERENCE_PREFIX', 'eyedbot');
const BILLING_PROVIDER = envValue('BILLING_PROVIDER', 'auto').toLowerCase();

function resolveBillingProvider() {
    if (BILLING_PROVIDER === 'webpay') {
        return webpayBilling.isConfigured() ? 'webpay' : 'none';
    }
    if (BILLING_PROVIDER === 'mercadopago' || BILLING_PROVIDER === 'mercado_pago') {
        return MP_ACCESS_TOKEN ? 'mercadopago' : 'none';
    }
    if (webpayBilling.isConfigured()) return 'webpay';
    if (MP_ACCESS_TOKEN) return 'mercadopago';
    return 'none';
}

function isWebPaySubscription(subscription) {
    return String(subscription?.sourceEvent || '').includes('webpay');
}

function buildBillingPlanPayload() {
    const provider = resolveBillingProvider();
    if (provider === 'webpay') {
        return {
            configured: true,
            provider: 'webpay',
            ...webpayBilling.getPublicPlan()
        };
    }
    if (provider === 'mercadopago') {
        return {
            configured: true,
            provider: 'mercadopago',
            monthlyAmount: MP_MONTHLY_AMOUNT,
            currency: MP_CURRENCY_ID,
            currencyLabel: MP_CURRENCY_ID,
            periodDays: 30,
            productName: MP_REASON,
            paymentLabel: 'Mercado Pago'
        };
    }
    return {
        configured: false,
        provider: 'none',
        monthlyAmount: 0,
        currency: '',
        currencyLabel: '',
        periodDays: 30,
        productName: MP_REASON,
        paymentLabel: ''
    };
}
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 }
});
const ownerAttachmentUploadDir = path.join(os.tmpdir(), 'eyedbot-owner-uploads');
if (!fs.existsSync(ownerAttachmentUploadDir)) fs.mkdirSync(ownerAttachmentUploadDir, { recursive: true });
const ownerAttachmentUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, ownerAttachmentUploadDir),
        filename: (_req, file, cb) => {
            const safeBase = sanitizeUploadName(path.parse(file.originalname || 'archivo').name || 'archivo');
            const ext = path.extname(file.originalname || '') || '';
            cb(null, `${Date.now()}_${safeBase}${ext.slice(0, 12)}`);
        }
    }),
    limits: { fileSize: 1024 * 1024 * 1024 }
});

const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: IS_PRODUCTION ? 45 : 250,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiados intentos. Intenta de nuevo en unos minutos.' }
});

const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: IS_PRODUCTION ? 2000 : 5000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Límite de solicitudes alcanzado. Espera un momento.' },
    // Panel autenticado + previews de welcome: sin límite (Card Studio dispara muchas peticiones).
    skip: (req) => {
        const url = String(req.originalUrl || req.url || '');
        if (url.startsWith('/api/community')) return true;
        if (req.session?.user?.id) return true;
        if (/\/welcome-card-preview(?:\?|$)/i.test(url)) return true;
        if (/\/greeting-image\//i.test(url)) return true;
        if (/\/welcome-image(?:\?|$)/i.test(url)) return true;
        if (/\/welcome-test(?:\?|$)/i.test(url)) return true;
        return false;
    }
});

function assertProductionSecurityConfig() {
    if (!IS_PRODUCTION) return;
    const issues = [];
    if (!CLIENT_ID) issues.push('CLIENT_ID faltante');
    if (!CLIENT_SECRET) issues.push('CLIENT_SECRET faltante');
    if (!SESSION_SECRET || SESSION_SECRET === 'tu-secret-super-seguro-cambiar-en-produccion' || SESSION_SECRET === 'change_this_session_secret') {
        issues.push('SESSION_SECRET inseguro o faltante');
    }
    if (!OWNER_DISCORD_IDS.length) issues.push('WEB_OWNER_DISCORD_ID faltante');
    if (WEB_PUBLIC_ORIGIN && !/^https:\/\//i.test(WEB_PUBLIC_ORIGIN)) {
        if (!ALLOW_INSECURE_LOCAL_ORIGIN || !isLocalNetworkOrigin(WEB_PUBLIC_ORIGIN)) {
            issues.push('WEB_PUBLIC_ORIGIN debe ser HTTPS en producción (o permitir origen local explícitamente)');
        }
    }
    if (MP_ACCESS_TOKEN && !MP_WEBHOOK_SECRET) {
        issues.push('MP_WEBHOOK_SECRET es obligatorio cuando MP_ACCESS_TOKEN está activo');
    }
    if (issues.length) {
        throw new Error(`Configuración insegura para producción: ${issues.join(', ')}`);
    }
}

assertProductionSecurityConfig();

function isLocalNetworkOrigin(origin) {
    try {
        const parsed = new URL(String(origin || ''));
        const hostname = String(parsed.hostname || '').toLowerCase();
        if (!hostname) return false;
        if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
        if (/^10\./.test(hostname)) return true;
        if (/^192\.168\./.test(hostname)) return true;
        if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return true;
        return false;
    } catch {
        return false;
    }
}

function handleOwnerAttachmentUpload(req, res, next) {
    ownerAttachmentUpload.single('attachmentFile')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ error: 'El archivo supera el límite de 1 GB' });
            }
            return res.status(400).json({ error: err.message || 'Error al procesar el archivo' });
        }
        return next();
    });
}

function timeoutAfter(ms, label = 'timeout') {
    return new Promise((_, reject) => {
        setTimeout(() => reject(new Error(label)), ms);
    });
}

const OAUTH_REQUEST_TIMEOUT_MS = Number.parseInt(process.env.OAUTH_REQUEST_TIMEOUT_MS || '10000', 10) || 10000;
const OAUTH_STATE_TTL_MS = Number.parseInt(process.env.OAUTH_STATE_TTL_MS || '600000', 10) || 600000;
const EYEDBIO_LINK_RETURN_PREFIX = String(
    process.env.EYEDBIO_LINK_RETURN_PREFIX || 'https://eyedbio.eyedcomun.me/'
).trim();
const EYEDBIO_LINK_SESSION_TTL_MS = Math.max(
    60_000,
    Number.parseInt(process.env.EYEDBIO_LINK_SESSION_TTL_MS || '600000', 10) || 600_000
);
const oauthStateFallbackStore = new Map();

function pruneOauthStateFallbackStore(now = Date.now()) {
    for (const [stateKey, entry] of oauthStateFallbackStore.entries()) {
        if (!entry || Number(entry.expiresAt || 0) <= now) {
            oauthStateFallbackStore.delete(stateKey);
        }
    }
}

function rememberOauthState(state, sid) {
    const now = Date.now();
    pruneOauthStateFallbackStore(now);
    oauthStateFallbackStore.set(String(state), {
        sid: String(sid || ''),
        expiresAt: now + OAUTH_STATE_TTL_MS
    });
}

function consumeOauthStateFallback(state) {
    if (!state) return null;
    const key = String(state);
    const entry = oauthStateFallbackStore.get(key) || null;
    oauthStateFallbackStore.delete(key);
    if (!entry) return null;
    if (Number(entry.expiresAt || 0) <= Date.now()) return null;
    return entry;
}

function signEyedBioLink(discordUserId, state) {
    const key = String(process.env.EYEDBOT_API_KEY || '').trim();
    if (!key) return null;
    return crypto
        .createHmac('sha256', key)
        .update(`${discordUserId}.${state}`)
        .digest('hex');
}

function isValidEyedBioReturnUrl(returnUrl) {
    const value = String(returnUrl || '').trim();
    if (!value.startsWith(EYEDBIO_LINK_RETURN_PREFIX)) return false;
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

function getActiveEyedBioLink(session = {}) {
    const link = session.eyedbioLink;
    if (!link?.returnUrl || !link?.state) return null;
    const issuedAt = Number(link.issuedAt || 0);
    if (!issuedAt || Date.now() - issuedAt > EYEDBIO_LINK_SESSION_TTL_MS) return null;
    if (!isValidEyedBioReturnUrl(link.returnUrl)) return null;
    return link;
}

function saveSession(req) {
    return new Promise((resolve, reject) => {
        if (!req.session?.save) {
            resolve();
            return;
        }
        req.session.save((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
}

async function withOauthTimeout(promise, label) {
    return Promise.race([promise, timeoutAfter(OAUTH_REQUEST_TIMEOUT_MS, label)]);
}

async function safeDbGet(key, fallback = null, timeoutMs = 3000) {
    try {
        return await Promise.race([db.get(key), timeoutAfter(timeoutMs, `db.get timeout: ${key}`)]);
    } catch (error) {
        console.warn(`⚠️ safeDbGet fallback for ${key}:`, error.message);
        return fallback;
    }
}

async function safeDbSet(key, value, timeoutMs = 3000) {
    try {
        await Promise.race([db.set(key, value), timeoutAfter(timeoutMs, `db.set timeout: ${key}`)]);
        return true;
    } catch (error) {
        console.warn(`⚠️ safeDbSet failed for ${key}:`, error.message);
        return false;
    }
}

const SESSION_STORE_TIMEOUT_MS = Number.parseInt(process.env.SESSION_STORE_TIMEOUT_MS || '12000', 10) || 12000;
const SESSION_L1_TTL_MS = Number.parseInt(process.env.SESSION_L1_TTL_MS || '60000', 10) || 60000;
const SESSION_PERSIST_DEBOUNCE_MS = Number.parseInt(process.env.SESSION_PERSIST_DEBOUNCE_MS || '750', 10) || 750;
const sessionL1Cache = new Map();
const sessionPersistTimers = new Map();
let lastSessionPersistWarnAt = 0;

function warnSessionPersistThrottled(message) {
    const now = Date.now();
    if (now - lastSessionPersistWarnAt < 60_000) return;
    lastSessionPersistWarnAt = now;
    console.warn(message);
}

function queueSessionPersist(store, sid, sessionData, expires) {
    const key = String(sid || '').trim();
    if (!key || !sessionData) return;

    const dbKey = `${store.prefix}${key}`;
    const payload = {
        session: sessionData,
        expires: expires ? expires.toISOString() : null
    };

    const pending = sessionPersistTimers.get(key);
    if (pending?.timer) clearTimeout(pending.timer);

    const timer = setTimeout(() => {
        sessionPersistTimers.delete(key);
        db.set(dbKey, payload).catch((error) => {
            warnSessionPersistThrottled(`⚠️ session persist error: ${error?.message || error}`);
        });
    }, SESSION_PERSIST_DEBOUNCE_MS);

    sessionPersistTimers.set(key, { timer, dbKey, payload });
}

async function flushSessionPersist(sid) {
    const key = String(sid || '').trim();
    const pending = sessionPersistTimers.get(key);
    if (!pending) return;

    clearTimeout(pending.timer);
    sessionPersistTimers.delete(key);

    try {
        await db.set(pending.dbKey, pending.payload);
    } catch (error) {
        warnSessionPersistThrottled(`⚠️ session flush error: ${error?.message || error}`);
    }
}

function readSessionL1(sid) {
    const key = String(sid || '').trim();
    if (!key) return null;
    const entry = sessionL1Cache.get(key);
    if (!entry || Number(entry.expiresAt || 0) <= Date.now()) {
        sessionL1Cache.delete(key);
        return null;
    }
    return entry.data || null;
}

function writeSessionL1(sid, sessionData) {
    const key = String(sid || '').trim();
    if (!key || !sessionData) return;
    sessionL1Cache.set(key, {
        data: sessionData,
        expiresAt: Date.now() + SESSION_L1_TTL_MS
    });
}

function clearSessionL1(sid) {
    sessionL1Cache.delete(String(sid || '').trim());
}

class MySqlSessionStore extends session.Store {
    constructor(options = {}) {
        super();
        this.prefix = options.prefix || 'session:';
    }

    get(sid, callback) {
        const cached = readSessionL1(sid);
        if (cached) {
            return callback(null, cached);
        }

        let settled = false;
        const finish = (error, sessionData) => {
            if (settled) return;
            settled = true;
            callback(error, sessionData);
        };

        const timeoutId = setTimeout(() => {
            const fallback = readSessionL1(sid);
            if (fallback) {
                console.warn('⚠️ session.get timeout — usando caché en memoria de la sesión');
                return finish(null, fallback);
            }
            console.warn('⚠️ session.get timeout — sin sesión disponible');
            finish(null, null);
        }, SESSION_STORE_TIMEOUT_MS);

        db.get(`${this.prefix}${sid}`)
            .then((record) => {
                clearTimeout(timeoutId);
                if (!record || typeof record !== 'object') {
                    return finish(null, null);
                }

                if (record.expires && new Date(record.expires).getTime() <= Date.now()) {
                    clearSessionL1(sid);
                    return this.destroy(sid, () => finish(null, null));
                }

                const sessionData = record.session || null;
                if (sessionData) {
                    writeSessionL1(sid, sessionData);
                }
                return finish(null, sessionData);
            })
            .catch((error) => {
                clearTimeout(timeoutId);
                const fallback = readSessionL1(sid);
                if (fallback) {
                    console.warn('⚠️ session.get error — usando caché en memoria:', error?.message || error);
                    return finish(null, fallback);
                }
                console.warn('⚠️ session.get error:', error?.message || error);
                finish(null, null);
            });
    }

    set(sid, sessionData, callback) {
        writeSessionL1(sid, sessionData);
        queueSessionPersist(this, sid, sessionData, this.getExpiration(sessionData));
        if (callback) callback(null);
    }

    destroy(sid, callback) {
        clearSessionL1(sid);
        const key = String(sid || '').trim();
        const pending = sessionPersistTimers.get(key);
        if (pending?.timer) clearTimeout(pending.timer);
        sessionPersistTimers.delete(key);

        const finish = (error) => callback && callback(error || null);
        const flushPromise = pending
            ? db.set(pending.dbKey, pending.payload).catch((error) => {
                warnSessionPersistThrottled(`⚠️ session flush error: ${error?.message || error}`);
            })
            : Promise.resolve();

        flushPromise
            .then(() => db.delete(`${this.prefix}${sid}`))
            .then(() => finish(null))
            .catch((error) => finish(error));
    }

    touch(sid, sessionData, callback) {
        this.set(sid, sessionData, callback);
    }

    length(callback) {
        db.all()
            .then((entries) => {
                const count = entries.filter((entry) => String(entry.ID || '').startsWith(this.prefix)).length;
                callback(null, count);
            })
            .catch((error) => callback(error));
    }

    clear(callback) {
        db.all()
            .then((entries) => Promise.all(
                entries
                    .filter((entry) => String(entry.ID || '').startsWith(this.prefix))
                    .map((entry) => db.delete(entry.ID))
            ))
            .then(() => callback && callback(null))
            .catch((error) => callback && callback(error));
    }

    getExpiration(sessionData) {
        if (sessionData?.cookie?.expires) {
            return new Date(sessionData.cookie.expires);
        }

        if (sessionData?.cookie?.maxAge) {
            return new Date(Date.now() + sessionData.cookie.maxAge);
        }

        return null;
    }
}

// Validar variables de entorno requeridas
if (!CLIENT_ID) {
    console.error('❌ ERROR: CLIENT_ID no está configurado en .env');
    console.log('💡 Agrega CLIENT_ID=tu_client_id a tu archivo .env');
}

if (!CLIENT_SECRET) {
    console.error('❌ ERROR: CLIENT_SECRET no está configurado en .env');
    console.log('💡 Agrega CLIENT_SECRET=tu_client_secret a tu archivo .env');
    console.log('💡 Obtén el CLIENT_SECRET de Discord Developer Portal > OAuth2');
}

// Configuración de OAuth2
const redirectUri = process.env.REDIRECT_URI || `http://localhost:${PORT}/callback`;
const redirectIsHttps = /^https:\/\//i.test(redirectUri);
const cookieSecure = (process.env.SESSION_COOKIE_SECURE || (redirectIsHttps ? 'true' : 'false')).toLowerCase() === 'true';

const oauth = new DiscordOauth2({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: redirectUri
});

console.log('🔐 OAuth2 configurado:');
console.log(`   Client ID: ${CLIENT_ID ? '✅ Configurado' : '❌ Faltante'}`);
console.log(`   Client Secret: ${CLIENT_SECRET ? '✅ Configurado' : '❌ Faltante'}`);
console.log(`   Redirect URI: ${redirectUri}`);
console.log(`   Session Cookie Secure: ${cookieSecure ? '✅ true' : '⚠️ false (HTTP/local)'}`);

// Middleware
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(cors({
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (!IS_PRODUCTION) return callback(null, true);
        const allowed = new Set([
            String(WEB_PUBLIC_ORIGIN || '').replace(/\/+$/, ''),
            `http://localhost:${PORT}`,
            `http://127.0.0.1:${PORT}`,
            ...WEB_ALLOWED_ORIGINS
        ]);
        const normalized = String(origin).replace(/\/+$/, '');
        if (allowed.has(normalized)) return callback(null, true);
        if (ALLOW_INSECURE_LOCAL_ORIGIN && isLocalNetworkOrigin(normalized)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true
}));
app.use('/auth/discord', authRateLimiter);
app.use('/api/link/eyedbio', authRateLimiter);
app.use('/callback', authRateLimiter);
app.use((req, res, next) => {
    const path = String(req.path || '');
    const neverCachePrefixes = ['/login', '/logout', '/auth/discord', '/api/link/eyedbio', '/callback', '/t/', '/api/user', '/api/guilds', '/api/panel/bootstrap', '/owner-app'];
    if (neverCachePrefixes.some((prefix) => path.startsWith(prefix))) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Surrogate-Control', 'no-store');
    } else if (path.startsWith('/_next/static/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/\.(?:svg|ico|png|jpe?g|webp|gif|woff2?|css|js|map)$/i.test(path)) {
        res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    } else if (!path.startsWith('/api') && !path.startsWith('/webhooks')) {
        res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!res.getHeader('Cross-Origin-Resource-Policy')) {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    next();
});
app.use(compression({
    level: 6,
    threshold: 1024,
    filter: (req, res) => {
        const acceptHeader = String(req.headers.accept || '').toLowerCase();
        if (acceptHeader.includes('text/event-stream')) return false;
        return compression.filter(req, res);
    }
}));
app.use(express.json({
    verify: (req, res, buffer) => {
        req.rawJsonBody = Buffer.from(buffer);
    }
}));
app.use(express.urlencoded({ extended: true }));
// Necesario si se usa proxy inverso para respetar cookies seguras.
app.set('trust proxy', 1);

const sessionStore = new MySqlSessionStore();
app.use(session({
    store: sessionStore,
    secret: SESSION_SECRET || 'tu-secret-super-seguro-cambiar-en-produccion',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: cookieSecure,
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: 'lax'
    },
    name: 'tulabot.session'
}));

// Después de session para poder saltar el límite a usuarios autenticados del panel.
app.use('/api/', apiRateLimiter);

const panelFaviconIcoPath = path.join(__dirname, 'panel', 'app', 'favicon.ico');
const panelFaviconPublicPath = path.join(__dirname, 'panel', 'public', 'favicon.ico');
const panelFaviconSvgPath = path.join(__dirname, 'panel', 'public', 'eyedbot-icon.svg');
app.get('/favicon.ico', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const icoPath = fs.existsSync(panelFaviconIcoPath)
        ? panelFaviconIcoPath
        : panelFaviconPublicPath;
    if (fs.existsSync(icoPath)) {
        res.type('image/x-icon');
        return res.sendFile(icoPath);
    }
    if (fs.existsSync(panelFaviconSvgPath)) {
        res.type('image/svg+xml');
        return res.sendFile(panelFaviconSvgPath);
    }
    res.status(404).end();
});

const uploadsRoot = path.join(__dirname, 'uploads');
const ownerAppRoot = path.join(__dirname, 'owner-app');
app.use('/owner-app', express.static(ownerAppRoot, {
    index: 'index.html',
    fallthrough: true,
    setHeaders(res, filePath) {
        if (/\.(?:html|webmanifest|js)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
    }
}));
app.get(['/owner-app', '/owner-app/'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(ownerAppRoot, 'index.html'));
});

app.use('/uploads', express.static(uploadsRoot, {
    maxAge: '1h',
    etag: true,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Access-Control-Allow-Origin', '*');
        // Evita heredar COOP de helmet en assets estáticos (rompe <img>/<image> en algunos navegadores).
        res.removeHeader('Cross-Origin-Opener-Policy');
        res.removeHeader('Origin-Agent-Cluster');
    }
}));

// Variable global para el cliente del bot (se inyectará desde index.js)
const { AsyncLocalStorage } = require('async_hooks');
const { runWithBotScope, MAIN_BOT_ID } = require('../src/utils/config-scope');
const botClientAls = new AsyncLocalStorage();
let mainBotClient = null;

function resolveBotClient(req) {
    const tenantId = String(req?.session?.tenantBotId || '').trim();
    if (tenantId) {
        try {
            const ownerBotManager = require('../src/utils/owner-bot-manager');
            const client = ownerBotManager.getRuntimeClient(tenantId);
            if (client) return client;
        } catch {
            /* noop */
        }
    }
    return mainBotClient;
}

function getBotClient(req) {
    if (req) return resolveBotClient(req);
    return botClientAls.getStore()?.client || mainBotClient;
}

/** @deprecated use getBotClient(); kept as alias for gradual migration */
function botClientRef() {
    return getBotClient();
}

// Scope multi-tenant: config stores + client Discord activo por request
app.use((req, res, next) => {
    const tenantId = String(req.session?.tenantBotId || '').trim();
    const botId = tenantId || MAIN_BOT_ID;
    const client = resolveBotClient(req);
    runWithBotScope(botId, () => {
        botClientAls.run({ client }, () => next());
    });
});

const templatesFilePath = path.join(__dirname, '..', 'data', 'embed-templates.json');

function ensureTemplateStore() {
    const dir = path.dirname(templatesFilePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(templatesFilePath)) fs.writeFileSync(templatesFilePath, JSON.stringify({ guilds: {} }, null, 2), 'utf8');
}

function readTemplateStore() {
    ensureTemplateStore();
    try {
        const raw = fs.readFileSync(templatesFilePath, 'utf8');
        const parsed = JSON.parse(raw || '{}');
        if (!parsed || typeof parsed !== 'object') return { guilds: {} };
        if (!parsed.guilds || typeof parsed.guilds !== 'object') parsed.guilds = {};
        return parsed;
    } catch {
        return { guilds: {} };
    }
}

function writeTemplateStore(data) {
    ensureTemplateStore();
    fs.writeFileSync(templatesFilePath, JSON.stringify(data, null, 2), 'utf8');
}

function ensureEmbedTemplateUploadsDir(guildId) {
    const safeGuildId = String(guildId || '').replace(/[^0-9]/g, '');
    const uploadsDir = path.join(uploadsRoot, 'embed-templates', safeGuildId || 'shared');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return { uploadsDir, safeGuildId: safeGuildId || 'shared' };
}

function persistEmbedTemplateAsset(req, guildId, file, kind = 'image') {
    if (!file?.buffer) return '';
    const { uploadsDir, safeGuildId } = ensureEmbedTemplateUploadsDir(guildId);
    const baseName = sanitizeUploadName(path.parse(file.originalname || '').name || kind);
    const extension = extFromMimeOrName(file.mimetype, file.originalname);
    const fileName = `${kind}_${Date.now()}_${baseName}${extension}`;
    const outputPath = path.join(uploadsDir, fileName);
    fs.writeFileSync(outputPath, file.buffer);
    // Guardar ruta relativa: el panel y Discord la resuelven (adjunto local).
    return `/uploads/embed-templates/${safeGuildId}/${fileName}`;
}

function embedTemplateAssetUrl(value = '') {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/uploads/embed-templates/')) return raw;
    try {
        const parsed = new URL(raw);
        if (parsed.pathname.startsWith('/uploads/embed-templates/')) return parsed.pathname;
    } catch {
        // noop
    }
    return '';
}

function collectEmbedTemplateAssetUrls(embed = {}) {
    const urls = new Set();
    const imagePath = embedTemplateAssetUrl(embed.image);
    const thumbPath = embedTemplateAssetUrl(embed.thumbnail);
    if (imagePath) urls.add(imagePath);
    if (thumbPath) urls.add(thumbPath);
    const author = embed.author && typeof embed.author === 'object' ? embed.author : null;
    const authorPath = embedTemplateAssetUrl(author?.iconURL || author?.iconUrl);
    if (authorPath) urls.add(authorPath);
    return Array.from(urls);
}

function deleteEmbedTemplateAssets(urls = []) {
    for (const entry of urls) {
        const pathname = embedTemplateAssetUrl(entry);
        if (!pathname) continue;
        const relative = pathname.replace(/^\/uploads\//, '');
        const filePath = path.join(uploadsRoot, relative);
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch {
            // noop
        }
    }
}

function deleteUploadDiskFile(publicPath = '') {
    const normalized = String(publicPath || '').trim().split('?')[0];
    if (!normalized.startsWith('/uploads/')) return false;
    const filePath = path.join(uploadsRoot, normalized.replace(/^\/uploads\//, ''));
    try {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            return true;
        }
    } catch {
        // noop
    }
    return false;
}

function deleteWelcomeDiskImagesForSlot(guildId, slot) {
    const uploadsDir = ensureWelcomeUploadsDir();
    const safeGuildId = greetingImageStore.rawDiscordGuildId(guildId) || String(guildId || '').trim();
    const safeSlot = greetingImageStore.normalizeSlot(slot);
    const prefix = `${safeGuildId}_${safeSlot}_`;
    let removed = 0;
    try {
        for (const fileName of fs.readdirSync(uploadsDir)) {
            if (!fileName.startsWith(prefix)) continue;
            try {
                fs.unlinkSync(path.join(uploadsDir, fileName));
                removed += 1;
            } catch {
                // noop
            }
        }
    } catch {
        // noop
    }
    return removed;
}

function ensureWelcomeUploadsDir() {
    const uploadsDir = path.join(uploadsRoot, 'welcome');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return uploadsDir;
}

function ensureVerifyUploadsDir() {
    const uploadsDir = path.join(uploadsRoot, 'verify');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return uploadsDir;
}

function ensureTicketUploadsDir() {
    const uploadsDir = path.join(uploadsRoot, 'tickets');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return uploadsDir;
}

function ensureGachaCatalogUploadsDir() {
    const uploadsDir = path.join(uploadsRoot, 'gacha-catalog');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return uploadsDir;
}

function ensureCommunityShopUploadsDir(guildId = '') {
    const safeGuildId = String(guildId || 'shared').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'shared';
    const uploadsDir = path.join(uploadsRoot, 'community-shop', safeGuildId);
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    return { uploadsDir, safeGuildId };
}

function deleteCommunityShopUploadIfOwned(imageUrl = '') {
    const raw = String(imageUrl || '').trim();
    if (!raw) return false;
    try {
        const pathname = raw.startsWith('http') ? new URL(raw).pathname : raw.split('?')[0];
        if (!pathname.startsWith('/uploads/community-shop/')) return false;
        return deleteUploadDiskFile(pathname);
    } catch {
        return false;
    }
}

function sanitizeUploadName(name = 'welcome-image') {
    return String(name)
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^[-_.]+|[-_.]+$/g, '')
        .slice(0, 60) || 'welcome-image';
}

function extFromMimeOrName(mimeType = '', originalName = '') {
    const mime = String(mimeType).toLowerCase();
    if (mime === 'image/png') return '.png';
    if (mime === 'image/webp') return '.webp';
    if (mime === 'image/gif') return '.gif';
    if (mime === 'image/jpeg' || mime === 'image/jpg') return '.jpg';

    const fromName = path.extname(String(originalName).toLowerCase());
    return ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(fromName) ? (fromName === '.jpeg' ? '.jpg' : fromName) : '.jpg';
}

/** URL absoluta para archivos bajo /public (embeds de Discord, etc.). Usa WEB_PUBLIC_ORIGIN o PUBLIC_ORIGIN si está definida. */
function buildPublicUploadUrl(req, publicPath) {
    const p = String(publicPath || '').startsWith('/') ? String(publicPath) : `/${publicPath}`;
    const fromEnv = String(process.env.WEB_PUBLIC_ORIGIN || process.env.PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '');
    if (fromEnv) {
        const normalized = fromEnv.replace(/^http:\/\//i, 'https://');
        return `${IS_PRODUCTION && !fromEnv.startsWith('http://localhost') ? normalized : fromEnv}${p}`;
    }
    let proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    if (IS_PRODUCTION || redirectIsHttps) {
        proto = 'https';
    }
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    if (!host) {
        return p;
    }
    return `${proto}://${host}${p}`;
}

const LOGIN_ANALYTICS_KEY = 'web:analytics:global_logins_v1';
const LOGIN_ANALYTICS_VERSION = 1;
const LOGIN_ANALYTICS_FILE_PATH = path.join(__dirname, '..', 'data', 'web-login-registry.json');
const PERMISSION_ADMINISTRATOR = 0x8n;
const PERMISSION_MANAGE_GUILD = 0x20n;
const PERMISSION_MANAGE_CHANNELS = 0x10n;

function isOwnerUser(user = null) {
    const userId = String(user?.id || '').trim();
    if (!userId) return false;
    return readOwnerDiscordIds().includes(userId);
}

function isOwnerModeEnabled(req) {
    return req?.session?.ownerModeEnabled !== false;
}

function panelIsOwner(req) {
    return isOwnerUser(req?.session?.user) && isOwnerModeEnabled(req);
}

function hasPremiumGrant(user = null, options = {}) {
    const userId = String(user?.id || '').trim();
    if (!userId) return false;
    const countOwner = options.countOwner !== false;
    if (countOwner && isOwnerUser(user)) return true;
    return PREMIUM_DISCORD_IDS.includes(userId);
}

function moduleConfigActive(config, channelKey = 'channelId') {
    if (!config || typeof config !== 'object') return false;
    if (config.enabled === false) return false;
    if (config.enabled === true) return true;
    return Boolean(String(config[channelKey] || config.channel || config.panelChannelId || '').trim());
}

async function buildGuildDashboardSummary(guildId) {
    const guild = getBotClient()?.guilds.cache.get(String(guildId));
    if (!guild) return null;

    const owner = await resolveGuildOwnerProfile(guild);

    const [
        welcomeCfg,
        goodbyeCfg,
        verifyCfg,
        ticketCfg,
        levelingCfg,
        gachaCfg,
        freeGamesCfg,
        tempVoiceCfg,
        antiRaidCfg,
        streamCfg,
        trackedUsers,
        guildActivity,
        gachaStats
    ] = await Promise.all([
        welcomeStore.getWelcomeConfig(guildId).catch(() => null),
        welcomeStore.getGoodbyeConfig(guildId).catch(() => null),
        verifyStore.getVerifyConfig(guildId).catch(() => null),
        ticketStore.getTicketConfig(guildId).catch(() => null),
        levelingStore.getLevelingConfig(guildId).catch(() => null),
        gachaStore.getConfig(guildId).catch(() => null),
        freeGamesStore.getFreeGamesConfig(guildId).catch(() => null),
        tempVoiceStore.getTempVoiceConfig(guildId).catch(() => null),
        antiRaidStore.getAntiRaidConfig(guildId).catch(() => null),
        streamAlertStore.getStreamAlertConfig(guildId).catch(() => null),
        levelingStore.listGuildUsersMerged(guildId).catch(() => []),
        guildActivityStore.getGuildActivity(guildId).catch(() => null),
        gachaStore.getGuildStats(guildId).catch(() => null)
    ]);

    const activeTracked = (Array.isArray(trackedUsers) ? trackedUsers : []).filter((entry) => (
        Number.parseInt(entry.messageCount || 0, 10) > 0
        || Number.parseInt(entry.voiceMinutes || 0, 10) > 0
    ));

    const totalMessages = activeTracked.reduce(
        (sum, entry) => sum + (Number.parseInt(entry.messageCount || 0, 10) || 0),
        0
    );
    const totalVoiceMinutes = activeTracked.reduce(
        (sum, entry) => sum + (Number.parseInt(entry.voiceMinutes || 0, 10) || 0),
        0
    );

    const joins = Number.parseInt(guildActivity?.totals?.joins || 0, 10) || 0;
    const leaves = Number.parseInt(guildActivity?.totals?.leaves || 0, 10) || 0;
    const nonBotMembers = guild.members.cache.filter((member) => !member.user?.bot).size;
    const botMembers = guild.members.cache.filter((member) => member.user?.bot).size;

    return {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ dynamic: true, size: 128 }),
        banner: typeof guild.bannerURL === 'function' ? guild.bannerURL({ dynamic: true, size: 512 }) : null,
        memberCount: guild.memberCount,
        channelCount: guild.channels.cache.size,
        roleCount: guild.roles.cache.size,
        premiumTier: guild.premiumTier,
        premiumSubscriptionCount: guild.premiumSubscriptionCount || 0,
        createdAt: guild.createdAt.toISOString(),
        owner,
        members: {
            humans: nonBotMembers,
            bots: botMembers
        },
        channels: {
            text: guild.channels.cache.filter((c) => c.type === 0 || c.type === 5).size,
            voice: guild.channels.cache.filter((c) => c.type === 2 || c.type === 13).size,
            category: guild.channels.cache.filter((c) => c.type === 4).size
        },
        activity: {
            trackedUsers: activeTracked.length,
            totalMessages,
            totalVoiceMinutes,
            joins,
            leaves,
            net: joins - leaves
        },
        modules: {
            welcome: moduleConfigActive(welcomeCfg),
            goodbye: moduleConfigActive(goodbyeCfg),
            verify: moduleConfigActive(verifyCfg),
            tickets: moduleConfigActive(ticketCfg),
            leveling: moduleConfigActive(levelingCfg, 'announceChannelId') || levelingCfg?.enabled === true,
            gacha: moduleConfigActive(gachaCfg, 'shopChannelId') || gachaCfg?.enabled === true,
            freeGames: moduleConfigActive(freeGamesCfg),
            tempVoice: moduleConfigActive(tempVoiceCfg, 'hubChannelId'),
            antiRaid: antiRaidCfg?.enabled === true,
            streamAlerts: moduleConfigActive(streamCfg, 'channelId') || (Array.isArray(streamCfg?.watchlist) && streamCfg.watchlist.length > 0)
        },
        economy: gachaStats && typeof gachaStats === 'object'
            ? {
                profiles: Number.parseInt(gachaStats.totalUsers || 0, 10) || 0,
                cards: Number.parseInt(gachaStats.totalCollection || 0, 10) || 0
            }
            : null
    };
}

function sanitizeGuildSnapshot(guild) {
    const guildId = String(guild?.id || '');
    const iconHash = String(guild?.icon || '').trim();
    const isOwner = guild?.owner === true;
    const isAdmin = hasAdminOrManageGuildPermission(guild);
    const botGuild = getBotClient()?.guilds?.cache?.get(guildId);

    return {
        name: String(guild?.name || 'Servidor sin nombre').slice(0, 120),
        id: guildId,
        idSuffix: guildId.slice(-4),
        iconUrl: guildId && iconHash
            ? `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.png?size=128`
            : null,
        isOwner,
        manages: isOwner || isAdmin,
        role: isOwner ? 'owner' : (isAdmin ? 'admin' : 'member'),
        botInGuild: Boolean(botGuild),
        memberCount: botGuild?.memberCount ?? null
    };
}

async function resolveGuildOwnerProfile(guild) {
    const ownerId = String(guild?.ownerId || '').trim();
    if (!ownerId) {
        return { id: '', tag: 'Desconocido', avatar: null };
    }

    const cachedMember = guild.members?.cache?.get(ownerId);
    const cachedUser = cachedMember?.user;
    if (cachedUser?.tag) {
        return {
            id: ownerId,
            tag: cachedUser.tag,
            avatar: cachedUser.displayAvatarURL({ dynamic: true, size: 128 })
        };
    }
    if (cachedMember?.displayName) {
        return {
            id: ownerId,
            tag: cachedMember.displayName,
            avatar: typeof cachedMember.displayAvatarURL === 'function'
                ? cachedMember.displayAvatarURL({ dynamic: true, size: 128 })
                : null
        };
    }

    if (!getBotClient()) {
        return { id: ownerId, tag: `···${ownerId.slice(-4)}`, avatar: null };
    }

    try {
        const user = await getBotClient().users.fetch(ownerId);
        return {
            id: ownerId,
            tag: user.tag || user.username || `···${ownerId.slice(-4)}`,
            avatar: user.displayAvatarURL({ dynamic: true, size: 128 })
        };
    } catch {
        try {
            const member = await guild.members.fetch(ownerId);
            return {
                id: ownerId,
                tag: member.user?.tag || member.displayName || `···${ownerId.slice(-4)}`,
                avatar: typeof member.displayAvatarURL === 'function'
                    ? member.displayAvatarURL({ dynamic: true, size: 128 })
                    : null
            };
        } catch {
            return { id: ownerId, tag: `···${ownerId.slice(-4)}`, avatar: null };
        }
    }
}

async function enrichUserRegistryGuilds(guilds = [], userId = '') {
    const list = Array.isArray(guilds) ? guilds : [];
    return Promise.all(list.map(async (guildEntry) => {
        const guildId = String(guildEntry?.id || '');
        const botGuild = getBotClient()?.guilds?.cache?.get(guildId);
        const isOwner = guildEntry?.isOwner === true
            || (botGuild && String(botGuild.ownerId) === String(userId));
        const isAdmin = guildEntry?.role === 'admin' || (guildEntry?.manages === true && !isOwner);
        const manages = isOwner || isAdmin || guildEntry?.manages === true;

        let guildOwnerTag = '';
        let memberCount = guildEntry?.memberCount ?? null;
        const botInGuild = Boolean(botGuild);

        let iconUrl = guildEntry?.iconUrl || null;
        if (botGuild) {
            const ownerProfile = await resolveGuildOwnerProfile(botGuild);
            guildOwnerTag = ownerProfile.tag;
            memberCount = botGuild.memberCount;
            iconUrl = botGuild.iconURL({ dynamic: true, size: 128 }) || iconUrl;
        }

        return {
            id: guildId,
            name: String(guildEntry?.name || 'Servidor sin nombre').slice(0, 120),
            idSuffix: String(guildEntry?.idSuffix || guildId.slice(-4)),
            iconUrl,
            isOwner,
            isAdmin: isAdmin && !isOwner,
            manages,
            role: isOwner ? 'owner' : (isAdmin ? 'admin' : 'member'),
            botInGuild,
            memberCount,
            guildOwnerTag
        };
    }));
}

function hasAdminOrManageGuildPermission(guild = {}) {
    try {
        const raw = guild?.permissions;
        if (raw === undefined || raw === null || raw === '') return false;
        const permissions = BigInt(String(raw));
        return (permissions & PERMISSION_ADMINISTRATOR) !== 0n || (permissions & PERMISSION_MANAGE_GUILD) !== 0n;
    } catch {
        return false;
    }
}

/** Administrador, gestionar servidor o gestionar canales (OAuth del usuario). */
function canManageServerChannels(sessionGuild = {}) {
    try {
        const raw = sessionGuild?.permissions;
        if (raw === undefined || raw === null || raw === '') return false;
        const p = BigInt(String(raw));
        return (p & PERMISSION_ADMINISTRATOR) !== 0n
            || (p & PERMISSION_MANAGE_GUILD) !== 0n
            || (p & PERMISSION_MANAGE_CHANNELS) !== 0n;
    } catch {
        return false;
    }
}

function sessionGuildAllowsManagement(sessionGuilds = [], guildId = '') {
    return (Array.isArray(sessionGuilds) ? sessionGuilds : []).some((guild) => (
        String(guild?.id || '') === String(guildId) && hasAdminOrManageGuildPermission(guild)
    ));
}

function filterTrackableGuilds(guilds = [], client = getBotClient()) {
    const list = Array.isArray(guilds) ? guilds : [];
    return list.filter((guild) => {
        if (!guild?.id) return false;
        if (!hasAdminOrManageGuildPermission(guild)) return false;
        if (!client) return false;
        if (!client.guilds.cache.has(String(guild.id))) return false;
        // El propietario puede ocultar servidores del bot principal en el panel.
        if (mainBotGuildControl.isHiddenFromPanel(String(guild.id))) return false;
        return true;
    });
}

function normalizeLoginAnalytics(raw) {
    const base = {
        version: LOGIN_ANALYTICS_VERSION,
        totals: {
            totalLogins: 0,
            uniqueUsers: 0,
            uniqueGuildsSeen: 0
        },
        users: {},
        updatedAt: null
    };

    if (!raw || typeof raw !== 'object') return base;
    if (!raw.users || typeof raw.users !== 'object') raw.users = {};
    if (!raw.totals || typeof raw.totals !== 'object') raw.totals = {};

    return {
        version: raw.version || LOGIN_ANALYTICS_VERSION,
        totals: {
            totalLogins: Number(raw.totals.totalLogins) || 0,
            uniqueUsers: Number(raw.totals.uniqueUsers) || 0,
            uniqueGuildsSeen: Number(raw.totals.uniqueGuildsSeen) || 0
        },
        users: raw.users,
        updatedAt: raw.updatedAt || null
    };
}

function ensureLoginAnalyticsFileStore() {
    const dir = path.dirname(LOGIN_ANALYTICS_FILE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(LOGIN_ANALYTICS_FILE_PATH)) {
        fs.writeFileSync(
            LOGIN_ANALYTICS_FILE_PATH,
            JSON.stringify(normalizeLoginAnalytics(null), null, 2),
            'utf8'
        );
    }
}

function readLoginAnalyticsFromFile() {
    try {
        ensureLoginAnalyticsFileStore();
        const raw = fs.readFileSync(LOGIN_ANALYTICS_FILE_PATH, 'utf8');
        const parsed = JSON.parse(raw || '{}');
        return normalizeLoginAnalytics(parsed);
    } catch (error) {
        console.warn('⚠️ No se pudo leer web-login-registry.json:', error.message);
        return normalizeLoginAnalytics(null);
    }
}

function writeLoginAnalyticsToFile(analytics) {
    try {
        ensureLoginAnalyticsFileStore();
        fs.writeFileSync(
            LOGIN_ANALYTICS_FILE_PATH,
            JSON.stringify(normalizeLoginAnalytics(analytics), null, 2),
            'utf8'
        );
        return true;
    } catch (error) {
        console.warn('⚠️ No se pudo escribir web-login-registry.json:', error.message);
        return false;
    }
}

async function loadLoginAnalyticsSnapshot() {
    const dbSnapshot = normalizeLoginAnalytics(await safeDbGet(LOGIN_ANALYTICS_KEY, null));
    const hasDbData =
        Object.keys(dbSnapshot.users || {}).length > 0 ||
        Number(dbSnapshot?.totals?.totalLogins || 0) > 0;

    if (hasDbData) {
        writeLoginAnalyticsToFile(dbSnapshot);
        return dbSnapshot;
    }

    const fileSnapshot = readLoginAnalyticsFromFile();
    const hasFileData =
        Object.keys(fileSnapshot.users || {}).length > 0 ||
        Number(fileSnapshot?.totals?.totalLogins || 0) > 0;

    if (hasFileData) {
        await safeDbSet(LOGIN_ANALYTICS_KEY, fileSnapshot);
    }

    return fileSnapshot;
}

function summarizeAnalytics(analytics) {
    const users = Object.values(analytics.users || {});
    const uniqueGuildIds = new Set();

    users.forEach((entry) => {
        (entry.guilds || []).forEach((g) => {
            if (g?.id) {
                uniqueGuildIds.add(String(g.id));
                return;
            }
            if (g?.name) uniqueGuildIds.add(`name:${String(g.name).toLowerCase()}`);
        });
    });

    return {
        totalLogins: users.reduce((acc, u) => acc + (Number(u.loginCount) || 0), 0),
        uniqueUsers: users.length,
        uniqueGuildsSeen: uniqueGuildIds.size
    };
}

function analyticsGuildIdsKey(guilds = []) {
    return (Array.isArray(guilds) ? guilds : [])
        .map((guild) => String(guild?.id || ''))
        .filter(Boolean)
        .sort()
        .join('|');
}

async function updateUserAnalyticsGuilds(user, oauthGuilds = [], options = {}) {
    if (!user?.id) return;

    const incrementLogin = options.incrementLogin === true;
    const analytics = await loadLoginAnalyticsSnapshot();
    const userId = String(user.id);
    const nowIso = new Date().toISOString();
    const guildList = filterTrackableGuilds(oauthGuilds);
    const sanitizedGuilds = guildList.slice(0, 60).map(sanitizeGuildSnapshot);

    const current = analytics.users[userId] || {
        userId,
        username: String(user.username || 'Usuario'),
        globalName: String(user.global_name || user.username || 'Usuario'),
        avatar: user.avatar || null,
        loginCount: 0,
        firstLoginAt: nowIso,
        lastLoginAt: nowIso,
        guildCount: 0,
        guilds: []
    };

    const profileChanged =
        current.username !== String(user.username || current.username || 'Usuario')
        || current.globalName !== String(user.global_name || user.username || current.globalName || 'Usuario')
        || current.avatar !== (user.avatar || null);
    const guildsChanged = analyticsGuildIdsKey(current.guilds) !== analyticsGuildIdsKey(sanitizedGuilds);

    if (!incrementLogin && !profileChanged && !guildsChanged) {
        return;
    }

    current.username = String(user.username || current.username || 'Usuario');
    current.globalName = String(user.global_name || user.username || current.globalName || 'Usuario');
    current.avatar = user.avatar || null;
    current.guildCount = guildList.length;
    current.guilds = sanitizedGuilds;
    current.guildsSyncedAt = nowIso;

    if (incrementLogin) {
        current.loginCount = (Number(current.loginCount) || 0) + 1;
        current.lastLoginAt = nowIso;
        if (!current.firstLoginAt) current.firstLoginAt = nowIso;
    }

    analytics.users[userId] = current;
    analytics.totals = summarizeAnalytics(analytics);
    analytics.updatedAt = nowIso;

    await safeDbSet(LOGIN_ANALYTICS_KEY, analytics);
    writeLoginAnalyticsToFile(analytics);
}

async function recordGlobalLoginEvent(user, guilds = []) {
    await updateUserAnalyticsGuilds(user, guilds, { incrementLogin: true });
}

function scheduleUserAnalyticsGuildSync(user, oauthGuilds = []) {
    if (!user?.id || !Array.isArray(oauthGuilds)) return;
    setImmediate(() => {
        updateUserAnalyticsGuilds(user, oauthGuilds, { incrementLogin: false }).catch((error) => {
            console.warn('⚠️ No se pudo actualizar servidores en analytics:', error.message);
        });
    });
}

function summarizePeakDay(daily = {}, key) {
    let bestDate = null;
    let bestValue = 0;

    Object.entries(daily || {}).forEach(([date, entry]) => {
        const value = Math.max(0, Number.parseInt(entry?.[key] || 0, 10) || 0);
        if (value > bestValue) {
            bestValue = value;
            bestDate = date;
        }
    });

    return {
        date: bestDate,
        count: bestValue
    };
}

function resolveGuildUserTag(guild, userId) {
    if (!guild || !userId) return 'Desconocido';
    const member = guild.members.cache.get(userId);
    if (member?.user?.tag) return member.user.tag;
    if (member?.displayName) return member.displayName;
    const cachedUser = getBotClient()?.users?.cache?.get(String(userId));
    if (cachedUser?.tag) return cachedUser.tag;
    if (cachedUser?.username) return cachedUser.username;
    return `Usuario ${String(userId).slice(-4)}`;
}

function resolveGuildUserAvatar(guild, userId) {
    if (!guild || !userId) return null;
    const member = guild.members.cache.get(userId);
    if (typeof member?.displayAvatarURL === 'function') {
        return member.displayAvatarURL({ dynamic: true, size: 128 });
    }
    if (typeof member?.user?.displayAvatarURL === 'function') {
        return member.user.displayAvatarURL({ dynamic: true, size: 128 });
    }
    const cachedUser = getBotClient()?.users?.cache?.get(String(userId));
    if (typeof cachedUser?.displayAvatarURL === 'function') {
        return cachedUser.displayAvatarURL({ dynamic: true, size: 128 });
    }
    return null;
}

async function resolveGuildMemberProfile(guild, userId) {
    const id = String(userId || '').trim();
    if (!id || !guild) {
        return { id, tag: 'Desconocido', username: 'Usuario', avatar: null };
    }

    const cachedMember = guild.members.cache.get(id);
    if (cachedMember?.user) {
        return {
            id,
            tag: cachedMember.user.tag || cachedMember.displayName || cachedMember.user.username,
            username: cachedMember.user.username || cachedMember.displayName || 'Usuario',
            avatar: typeof cachedMember.displayAvatarURL === 'function'
                ? cachedMember.displayAvatarURL({ dynamic: true, size: 128 })
                : cachedMember.user.displayAvatarURL?.({ dynamic: true, size: 128 }) || null
        };
    }

    const cachedUser = getBotClient()?.users?.cache?.get(id);
    if (cachedUser) {
        return {
            id,
            tag: cachedUser.tag || cachedUser.username || `···${id.slice(-4)}`,
            username: cachedUser.username || cachedUser.globalName || 'Usuario',
            avatar: cachedUser.displayAvatarURL?.({ dynamic: true, size: 128 }) || null
        };
    }

    if (!getBotClient()) {
        return { id, tag: `Usuario ···${id.slice(-4)}`, username: 'Usuario', avatar: null };
    }

    try {
        const member = await guild.members.fetch(id);
        return {
            id,
            tag: member.user?.tag || member.displayName || member.user?.username || `···${id.slice(-4)}`,
            username: member.user?.username || member.displayName || 'Usuario',
            avatar: typeof member.displayAvatarURL === 'function'
                ? member.displayAvatarURL({ dynamic: true, size: 128 })
                : member.user?.displayAvatarURL?.({ dynamic: true, size: 128 }) || null
        };
    } catch {
        try {
            const user = await getBotClient().users.fetch(id);
            return {
                id,
                tag: user.tag || user.username || `···${id.slice(-4)}`,
                username: user.username || user.globalName || 'Usuario',
                avatar: user.displayAvatarURL({ dynamic: true, size: 128 })
            };
        } catch {
            return { id, tag: `Usuario ···${id.slice(-4)}`, username: 'Usuario', avatar: null };
        }
    }
}

async function resolveGuildMemberProfilesMap(guild, userIds = []) {
    const unique = [...new Set((Array.isArray(userIds) ? userIds : [])
        .map((value) => String(value || '').trim())
        .filter(Boolean))];

    const pairs = await Promise.all(unique.map(async (userId) => {
        const profile = await resolveGuildMemberProfile(guild, userId);
        return [userId, profile];
    }));

    return new Map(pairs);
}

function summarizeChannelType(channel) {
    const type = Number(channel?.type);
    if (type === 0) return 'Texto';
    if (type === 2) return 'Voz';
    if (type === 4) return 'Categoria';
    if (type === 5) return 'Anuncios';
    if (type === 13) return 'Escenario';
    if (type === 15) return 'Foro';
    return `Tipo ${type}`;
}

const SELECTABLE_GUILD_CHANNEL_TYPES = new Set([
    ChannelType.GuildText,
    ChannelType.GuildVoice,
    ChannelType.GuildCategory,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildStageVoice,
    ChannelType.GuildForum
]);

function channelIsPrivateForEveryone(channel, guild) {
    const everyoneRole = guild?.roles?.everyone;
    if (!everyoneRole) return false;
    const everyonePerms = channel.permissionsFor?.(everyoneRole);
    if (!everyonePerms) return false;
    return !everyonePerms.has(PermissionFlagsBits.ViewChannel);
}

function memberCanViewChannel(channel, member) {
    if (!member || !channel) return false;
    const perms = channel.permissionsFor?.(member);
    return perms?.has(PermissionFlagsBits.ViewChannel) === true;
}

function botCanViewChannel(channel, guild) {
    const me = guild?.members?.me;
    if (!me || !channel) return false;
    const perms = channel.permissionsFor?.(me);
    return perms?.has(PermissionFlagsBits.ViewChannel) === true;
}

function mapSelectableGuildChannel(channel, guild, member = null) {
    return {
        id: channel.id,
        name: channel.name,
        type: channel.type,
        typeName: summarizeChannelType(channel).toLowerCase(),
        parentId: channel.parentId || null,
        position: Number(channel.rawPosition ?? channel.position ?? 0),
        isPrivate: channelIsPrivateForEveryone(channel, guild),
        userCanView: member ? memberCanViewChannel(channel, member) : true,
        botCanAccess: botCanViewChannel(channel, guild)
    };
}

function sortSelectableGuildChannels(a, b) {
    const parentA = String(a.parentId || '');
    const parentB = String(b.parentId || '');
    if (parentA !== parentB) return parentA.localeCompare(parentB, 'es');
    if (a.position !== b.position) return a.position - b.position;
    return String(a.name || '').localeCompare(String(b.name || ''), 'es');
}

async function listSelectableGuildChannels(guild, sessionUserId = '') {
    try {
        await guild.channels.fetch();
    } catch {
        /* noop */
    }

    const member = sessionUserId
        ? (guild.members.cache.get(String(sessionUserId))
            || await guild.members.fetch(String(sessionUserId)).catch(() => null))
        : null;

    const rows = guild.channels.cache
        .filter((channel) => SELECTABLE_GUILD_CHANNEL_TYPES.has(channel.type))
        .filter((channel) => (member ? memberCanViewChannel(channel, member) : true))
        .map((channel) => mapSelectableGuildChannel(channel, guild, member))
        .sort(sortSelectableGuildChannels);

    return rows;
}

function sanitizeChannelSnapshot(channel) {
    const connectedUsers = channel.members
        ? channel.members
            .filter((member) => !member.user?.bot)
            .map((member) => ({
                id: member.id,
                tag: member.user?.tag || member.displayName || `Usuario ${String(member.id).slice(-4)}`,
                avatar: typeof member.displayAvatarURL === 'function'
                    ? member.displayAvatarURL({ dynamic: true, size: 128 })
                    : (typeof member.user?.displayAvatarURL === 'function'
                        ? member.user.displayAvatarURL({ dynamic: true, size: 128 })
                        : null)
            }))
            .sort((a, b) => a.tag.localeCompare(b.tag, 'es'))
        : [];

    return {
        id: channel.id,
        name: channel.name,
        type: summarizeChannelType(channel),
        parentName: channel.parent?.name || 'Sin categoria',
        position: Number(channel.rawPosition || channel.position || 0),
        topic: typeof channel.topic === 'string' ? channel.topic.slice(0, 120) : '',
        userCount: connectedUsers.length,
        users: connectedUsers
    };
}

function toIsoDayKey(date) {
    return new Date(date).toISOString().slice(0, 10);
}

function buildLast7DaysTimeline(daily = {}) {
    const points = [];
    const now = new Date();

    for (let i = 6; i >= 0; i -= 1) {
        const date = new Date(now);
        date.setUTCDate(now.getUTCDate() - i);
        const key = toIsoDayKey(date);
        points.push({
            date: key,
            joins: Number.parseInt(daily[key]?.joins || 0, 10) || 0,
            leaves: Number.parseInt(daily[key]?.leaves || 0, 10) || 0,
            messages: Number.parseInt(daily[key]?.messages || 0, 10) || 0,
            voiceMinutes: Number.parseInt(daily[key]?.voiceMinutes || 0, 10) || 0
        });
    }

    return points;
}

function buildWeeklyTimeline(sinceDate, daily = {}) {
    const start = new Date(sinceDate || Date.now());
    const end = new Date();

    start.setUTCHours(0, 0, 0, 0);
    end.setUTCHours(0, 0, 0, 0);

    const points = [];
    let cursor = new Date(start);
    let weekIndex = 1;

    while (cursor <= end) {
        const weekStart = new Date(cursor);
        const weekEnd = new Date(cursor);
        weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
        if (weekEnd > end) weekEnd.setTime(end.getTime());

        const bucket = {
            week: weekIndex,
            start: toIsoDayKey(weekStart),
            end: toIsoDayKey(weekEnd),
            joins: 0,
            leaves: 0,
            messages: 0,
            voiceMinutes: 0
        };

        const dayCursor = new Date(weekStart);
        while (dayCursor <= weekEnd) {
            const key = toIsoDayKey(dayCursor);
            bucket.joins += Number.parseInt(daily[key]?.joins || 0, 10) || 0;
            bucket.leaves += Number.parseInt(daily[key]?.leaves || 0, 10) || 0;
            bucket.messages += Number.parseInt(daily[key]?.messages || 0, 10) || 0;
            bucket.voiceMinutes += Number.parseInt(daily[key]?.voiceMinutes || 0, 10) || 0;
            dayCursor.setUTCDate(dayCursor.getUTCDate() + 1);
        }

        points.push(bucket);
        cursor.setUTCDate(cursor.getUTCDate() + 7);
        weekIndex += 1;
    }

    return points;
}

// Función para inyectar el cliente del bot
function setBotClient(client) {
    mainBotClient = client;
    const twitchEventSub = require('../src/utils/twitch-eventsub');
    const { setDiscordClient } = require('../src/utils/stream-push-runtime');
    setDiscordClient(client);
    twitchEventSub.setDiscordClient(client);
    if (client) scheduleAllStreamPushSync();
    if (client && !client.__communityAccessRevocationListener) {
        client.__communityAccessRevocationListener = true;
        client.on('guildMemberAdd', (member) => {
            invalidateCommunityMemberSnapshot(member.guild?.id);
        });
        client.on('guildMemberRemove', (member) => {
            const guildId = String(member.guild?.id || '');
            const userId = String(member.id || '');
            if (!guildId || !userId) return;
            invalidateCommunityMemberSnapshot(guildId);
            partyWebSocket?.disconnectUser(guildId, userId);
            const communityGuildId = String(process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || '');
            if (!communityGuildId || guildId === communityGuildId) {
                for (const response of communityEventConnections.get(userId) || []) {
                    response.end();
                }
            }
        });
    }
    communityWrappedScheduler.start(client);
}

// Rutas de autenticación
app.get('/api/link/eyedbio', (req, res) => {
    if (!CLIENT_ID) {
        return res.status(500).json({ success: false, error: 'OAuth not configured' });
    }

    const returnUrl = String(req.query.returnUrl || '').trim();
    const state = String(req.query.state || '').trim();

    if (!returnUrl || !state) {
        return res.status(400).json({ success: false, error: 'returnUrl and state are required' });
    }

    if (!isValidEyedBioReturnUrl(returnUrl)) {
        return res.status(400).json({ success: false, error: 'Invalid returnUrl' });
    }

    if (!String(process.env.EYEDBOT_API_KEY || '').trim()) {
        return res.status(503).json({ success: false, error: 'EYEDBOT_API_KEY not configured' });
    }

    try {
        req.session.oauthState = state;
        req.session.oauthStateIssuedAt = Date.now();
        req.session.oauthFlow = 'eyedbio';
        req.session.eyedbioLink = {
            returnUrl,
            state,
            issuedAt: Date.now()
        };
        rememberOauthState(state, req.sessionID);

        saveSession(req)
            .then(() => {
                const url = oauth.generateAuthUrl({
                    scope: ['identify'],
                    state
                });
                console.log('🔗 Eyed.bio link: redirigiendo a Discord OAuth...');
                res.redirect(url);
            })
            .catch((sessionError) => {
                console.error('❌ Error guardando sesión Eyed.bio link:', sessionError);
                res.status(500).json({ success: false, error: 'session_error' });
            });
    } catch (error) {
        console.error('❌ Error iniciando link Eyed.bio:', error);
        res.status(500).json({ success: false, error: 'link_start_failed' });
    }
});

app.get('/auth/discord', (req, res) => {
    if (!CLIENT_ID) {
        return res.status(500).send(`
            <html>
                <head><title>Error de Configuración</title></head>
                <body style="font-family: Arial; padding: 2rem; background: #1a1a1a; color: white;">
                    <h1>❌ Error de Configuración</h1>
                    <p>CLIENT_ID no está configurado en el archivo .env</p>
                    <p>Por favor, agrega <code>CLIENT_ID=tu_client_id</code> a tu archivo .env</p>
                    <p><a href="/" style="color: #FFA500;">Volver</a></p>
                </body>
            </html>
        `);
    }

    try {
        // Generar estado fresco y guardarlo; evita depender de regeneración de sesión.
        const state = crypto.randomBytes(24).toString('hex');
        req.session.oauthState = state;
        req.session.oauthStateIssuedAt = Date.now();
        delete req.session.oauthFlow;
        delete req.session.eyedbioLink;
        const nextRaw = String(req.query.next || '').trim();
        if (nextRaw === '/owner-app' || nextRaw === '/owner-app/') {
            req.session.postLoginRedirect = '/owner-app/';
        } else {
            delete req.session.postLoginRedirect;
        }
        rememberOauthState(state, req.sessionID);

        saveSession(req)
            .then(() => {
                const url = oauth.generateAuthUrl({
                    scope: ['identify', 'guilds'],
                    state: state
                });
                console.log('🔗 Redirigiendo a Discord OAuth2...');
                res.redirect(url);
            })
            .catch((sessionError) => {
                console.error('❌ Error guardando estado OAuth en sesión:', sessionError);
                res.redirect('/login?error=session_error');
            });
    } catch (error) {
        console.error('❌ Error generando URL de autorización:', error);
        res.status(500).send(`
            <html>
                <head><title>Error</title></head>
                <body style="font-family: Arial; padding: 2rem; background: #1a1a1a; color: white;">
                    <h1>❌ Error</h1>
                    <p>Error al generar URL de autorización: ${error.message}</p>
                    <p>Verifica que CLIENT_ID y CLIENT_SECRET estén correctamente configurados.</p>
                    <p><a href="/" style="color: #FFA500;">Volver</a></p>
                </body>
            </html>
        `);
    }
});

app.get('/callback', async (req, res) => {
    try {
        const { code, error, state } = req.query;
        
        // Si Discord devuelve un error
        if (error) {
            console.error('❌ Error de Discord OAuth2:', error);
            return res.redirect('/login?error=discord_error');
        }

        if (!code) {
            console.error('❌ No se recibió código de autorización');
            return res.redirect('/login?error=no_code');
        }

        // Verificar que CLIENT_SECRET esté configurado
        if (!CLIENT_SECRET) {
            console.error('❌ CLIENT_SECRET no está configurado en .env');
            return res.redirect('/login?error=config_error');
        }

        // Verificar estado (CSRF protection). Si la sesión llegó tarde/rota, usa fallback temporal.
        const sessionState = String(req.session.oauthState || '');
        const stateFromQuery = String(state || '');
        const stateMatchesSession = Boolean(stateFromQuery && sessionState && stateFromQuery === sessionState);
        const fallbackStateEntry = !stateMatchesSession ? consumeOauthStateFallback(stateFromQuery) : null;

        if (!stateMatchesSession && !fallbackStateEntry) {
            console.error('❌ Estado OAuth no coincide - posible ataque CSRF');
            return res.redirect('/login?error=auth_failed');
        }
        if (!stateMatchesSession && fallbackStateEntry) {
            console.warn('⚠️ OAuth state validado por fallback temporal (sesión no sincronizada a tiempo)');
        }

        console.log('🔐 Intercambiando código por token...');
        console.log(`   Redirect URI: ${redirectUri}`);
        console.log(`   Client ID: ${CLIENT_ID ? '✅ Configurado' : '❌ Faltante'}`);
        console.log(`   Client Secret: ${CLIENT_SECRET ? '✅ Configurado' : '❌ Faltante'}`);

        const pendingEyedBioLink = getActiveEyedBioLink(req.session);
        const isEyedBioOAuth = req.session.oauthFlow === 'eyedbio' || Boolean(pendingEyedBioLink);
        const oauthScope = isEyedBioOAuth ? 'identify' : 'identify guilds';

        const tokenData = await withOauthTimeout(oauth.tokenRequest({
            code,
            scope: oauthScope,
            grantType: 'authorization_code'
        }), 'oauth.tokenRequest timeout');

        if (!tokenData || !tokenData.access_token) {
            console.error('❌ No se recibió token de acceso');
            return res.redirect('/login?error=auth_failed');
        }

        console.log('👤 Obteniendo información del usuario...');
        const user = await withOauthTimeout(oauth.getUser(tokenData.access_token), 'oauth.getUser timeout');

        if (!user || !user.id) {
            console.error('❌ No se pudo obtener información del usuario');
            return res.redirect('/login?error=auth_failed');
        }

        const eyedBioLink = getActiveEyedBioLink(req.session);
        if (req.session.oauthFlow === 'eyedbio' && !eyedBioLink) {
            delete req.session.oauthFlow;
            delete req.session.eyedbioLink;
            delete req.session.oauthState;
            delete req.session.oauthStateIssuedAt;
            return res.redirect('/login?error=link_expired');
        }

        if (eyedBioLink) {
            const discordUserId = String(user.id);
            const linkState = String(eyedBioLink.state);
            const sig = signEyedBioLink(discordUserId, linkState);

            delete req.session.eyedbioLink;
            delete req.session.oauthFlow;
            delete req.session.oauthState;
            delete req.session.oauthStateIssuedAt;

            if (!sig) {
                return res.redirect('/login?error=config_error');
            }

            try {
                await saveSession(req);
            } catch (err) {
                console.error('❌ Error guardando sesión tras link Eyed.bio:', err);
                return res.redirect('/login?error=session_error');
            }

            const url = new URL(eyedBioLink.returnUrl);
            url.searchParams.set('state', linkState);
            url.searchParams.set('discordUserId', discordUserId);
            url.searchParams.set('sig', sig);

            console.log(`✅ Eyed.bio link completado para usuario ${discordUserId}`);
            return res.redirect(url.toString());
        }

        const userId = String(user.id || '').trim();
        if (webPanelConfigStore.isMaintenanceMode() && !isOwnerUser(user)) {
            return res.redirect('/login?error=maintenance');
        }

        if (!webPanelConfigStore.isNewLoginAllowed() && !isOwnerUser(user)) {
            try {
                const analytics = await loadLoginAnalyticsSnapshot();
                const existed = Boolean(analytics?.users?.[userId]);
                if (!existed) {
                    return res.redirect('/login?error=registration_closed');
                }
            } catch (loginCheckError) {
                console.warn('⚠️ No se pudo validar registro de login:', loginCheckError?.message || loginCheckError);
            }
        }

        const previousGuilds = Array.isArray(req.session.guilds) ? req.session.guilds : [];
        let guilds = previousGuilds;

        try {
            const freshGuilds = await withOauthTimeout(
                oauth.getUserGuilds(tokenData.access_token),
                'oauth.getUserGuilds login'
            );
            if (Array.isArray(freshGuilds)) {
                guilds = freshGuilds;
            }
        } catch (guildSyncError) {
            console.warn('⚠️ No se pudieron cargar servidores en el login:', guildSyncError.message);
        }

        req.session.user = user;
        req.session.guilds = guilds;
        req.session.guildsSyncedAt = Date.now();
        req.session.accessToken = tokenData.access_token;
        delete req.session.tenantBotId;
        delete req.session.oauthState;
        delete req.session.oauthStateIssuedAt;

        try {
            await saveSession(req);
        } catch (err) {
            console.error('❌ Error guardando sesión:', err);
            return res.redirect('/login?error=session_error');
        }

        if (userId && Array.isArray(guilds)) {
            const botGuilds = buildBotGuildsPayload(filterTrackableGuilds(guilds));
            guildsApiResponseCache.set(userId, {
                data: botGuilds,
                expiresAt: Date.now() + GUILDS_API_RESPONSE_CACHE_TTL_MS
            });
        }

        console.log(`✅ Usuario autenticado: ${user.username}#${user.discriminator} (${user.id})`);
        console.log(`   Servidores en sesión: ${Array.isArray(guilds) ? guilds.length : 0}`);

        setImmediate(() => {
            recordGlobalLoginEvent(user, Array.isArray(guilds) ? guilds : []).catch((error) => {
                console.warn('⚠️ Analytics post-login:', error?.message || error);
            });
        });

        const postLoginRedirect = String(req.session.postLoginRedirect || '').trim();
        delete req.session.postLoginRedirect;
        if (postLoginRedirect === '/owner-app' || postLoginRedirect === '/owner-app/') {
            return res.redirect('/owner-app/');
        }
        return res.redirect('/');
    } catch (error) {
        console.error('❌ Error en callback:', error);
        console.error('   Mensaje:', error.message);
        
        // Manejar específicamente el error 401
        if (error.message && error.message.includes('401')) {
            console.error('❌ Error 401: CLIENT_SECRET incorrecto o no coincide');
            console.error('💡 Verifica:');
            console.error('   1. CLIENT_SECRET en .env coincide con Discord Developer Portal');
            console.error('   2. Redirect URI coincide exactamente: ' + redirectUri);
            console.error('   3. La aplicación OAuth2 está habilitada en Discord');
            return res.redirect('/login?error=invalid_secret');
        }

        res.redirect('/login?error=auth_failed');
    }
});

function buildPublicOrigin() {
    try {
        const fromRedirect = String(redirectUri || '').replace(/\/callback\/?$/i, '');
        if (fromRedirect) return fromRedirect.replace(/\/+$/, '');
    } catch {
        /* noop */
    }
    return String(process.env.WEB_PUBLIC_ORIGIN || `http://localhost:${PORT}`).replace(/\/+$/, '');
}

function getOauthForTenant(record) {
    const clientId = String(record?.clientId || record?.applicationId || '').trim();
    const clientSecret = String(record?.clientSecret || '').trim();
    const slug = String(record?.slug || '').trim();
    if (!clientId || !clientSecret || !slug) return null;
    const tenantRedirectUri = `${buildPublicOrigin()}/t/${encodeURIComponent(slug)}/callback`;
    return {
        oauth: new DiscordOauth2({
            clientId,
            clientSecret,
            redirectUri: tenantRedirectUri
        }),
        redirectUri: tenantRedirectUri,
        clientId
    };
}

function tenantLandingHtml(record, opts = {}) {
    const brand = record.brand || {};
    const name = brand.name || record.label || 'Panel';
    const color = brand.primaryColor ? `#${brand.primaryColor}` : '#f59e0b';
    const logo = brand.logoUrl
        ? `<img src="${String(brand.logoUrl).replace(/"/g, '')}" alt="" style="width:72px;height:72px;border-radius:18px;object-fit:cover;margin:0 auto 1rem;display:block;" />`
        : '';
    const error = opts.error
        ? `<p style="color:#fca5a5;margin-top:1rem;">${String(opts.error).replace(/</g, '&lt;')}</p>`
        : '';
    const authPath = `/t/${encodeURIComponent(record.slug)}/auth`;
    return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${name}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Segoe UI,system-ui,sans-serif;
background:radial-gradient(circle at top,${color}33,transparent 45%),#0a0a0b;color:#fafafa}
.card{width:min(420px,92vw);text-align:center;padding:2rem;border:1px solid #ffffff14;border-radius:24px;background:#111214cc;backdrop-filter:blur(12px)}
a.btn{display:inline-block;margin-top:1.25rem;padding:.85rem 1.4rem;border-radius:999px;background:${color};color:#111;font-weight:700;text-decoration:none}
p{opacity:.8;line-height:1.5}
</style></head><body><div class="card">${logo}<h1 style="margin:0 0 .5rem;font-size:1.6rem">${name}</h1>
<p>Entrá al panel de módulos de tu bot.</p>
<a class="btn" href="${authPath}">Activar / entrar al panel</a>${error}</div></body></html>`;
}

app.get('/t/:slug', (req, res) => {
    try {
        const ownerBotManager = require('../src/utils/owner-bot-manager');
        const record = ownerBotManager.getRecordBySlug(req.params.slug);
        if (!record || record.panelEnabled !== true) {
            return res.status(404).send('Panel no encontrado');
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.type('html').send(tenantLandingHtml(record));
    } catch (error) {
        console.error('Error en landing tenant:', error);
        return res.status(500).send('Error');
    }
});

app.get('/t/:slug/auth', (req, res) => {
    try {
        const ownerBotManager = require('../src/utils/owner-bot-manager');
        const record = ownerBotManager.getRecordBySlug(req.params.slug);
        if (!record || record.panelEnabled !== true) {
            return res.status(404).send('Panel no encontrado');
        }
        const oauthPack = getOauthForTenant(record);
        if (!oauthPack) {
            return res.status(503).send(tenantLandingHtml(record, {
                error: 'Falta Client ID / Client Secret en este bot. Pedile al admin que los complete.'
            }));
        }

        const state = crypto.randomBytes(24).toString('hex');
        req.session.oauthState = state;
        req.session.oauthStateIssuedAt = Date.now();
        req.session.oauthFlow = 'tenant';
        req.session.oauthTenantBotId = record.id;
        req.session.oauthTenantSlug = record.slug;
        delete req.session.eyedbioLink;
        rememberOauthState(state, req.sessionID);

        saveSession(req)
            .then(() => {
                const url = oauthPack.oauth.generateAuthUrl({
                    scope: ['identify', 'guilds'],
                    state
                });
                res.redirect(url);
            })
            .catch((sessionError) => {
                console.error('❌ Error guardando OAuth tenant:', sessionError);
                res.redirect(`/t/${encodeURIComponent(record.slug)}?error=session`);
            });
    } catch (error) {
        console.error('Error iniciando OAuth tenant:', error);
        res.status(500).send('Error OAuth');
    }
});

app.get('/t/:slug/callback', async (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const fail = (code = 'auth_failed') => res.redirect(`/t/${encodeURIComponent(slug)}?error=${encodeURIComponent(code)}`);
    try {
        const ownerBotManager = require('../src/utils/owner-bot-manager');
        const record = ownerBotManager.getRecordBySlug(slug);
        if (!record || record.panelEnabled !== true) return res.status(404).send('Panel no encontrado');

        const { code, error, state } = req.query;
        if (error || !code) return fail('discord_error');

        const oauthPack = getOauthForTenant(record);
        if (!oauthPack) return fail('config_error');

        const sessionState = String(req.session.oauthState || '');
        const stateFromQuery = String(state || '');
        const stateMatchesSession = Boolean(stateFromQuery && sessionState && stateFromQuery === sessionState);
        const fallbackStateEntry = !stateMatchesSession ? consumeOauthStateFallback(stateFromQuery) : null;
        if (!stateMatchesSession && !fallbackStateEntry) return fail('auth_failed');

        const tokenData = await withOauthTimeout(oauthPack.oauth.tokenRequest({
            code,
            scope: 'identify guilds',
            grantType: 'authorization_code'
        }), 'tenant oauth.tokenRequest timeout');

        if (!tokenData?.access_token) return fail('auth_failed');

        const user = await withOauthTimeout(oauthPack.oauth.getUser(tokenData.access_token), 'tenant oauth.getUser timeout');
        if (!user?.id) return fail('auth_failed');

        const isOwner = isOwnerUser(user);
        if (!ownerBotManager.userCanAccessTenant(record, user.id, { isOwner })) {
            return fail('forbidden');
        }

        let guilds = [];
        try {
            const freshGuilds = await withOauthTimeout(
                oauthPack.oauth.getUserGuilds(tokenData.access_token),
                'tenant oauth.getUserGuilds'
            );
            if (Array.isArray(freshGuilds)) guilds = freshGuilds;
        } catch (guildSyncError) {
            console.warn('⚠️ Tenant guilds sync:', guildSyncError.message);
        }

        req.session.user = user;
        req.session.guilds = guilds;
        req.session.guildsSyncedAt = Date.now();
        req.session.accessToken = tokenData.access_token;
        req.session.tenantBotId = record.id;
        delete req.session.oauthState;
        delete req.session.oauthStateIssuedAt;
        delete req.session.oauthFlow;
        delete req.session.oauthTenantBotId;
        delete req.session.oauthTenantSlug;

        await saveSession(req);

        const userId = String(user.id || '').trim();
        if (userId && Array.isArray(guilds)) {
            const tenantClient = ownerBotManager.getRuntimeClient(record.id);
            const botGuilds = buildBotGuildsPayload(filterTrackableGuilds(guilds, tenantClient));
            guildsApiResponseCache.set(`tenant:${record.id}:${userId}`, {
                data: botGuilds,
                expiresAt: Date.now() + GUILDS_API_RESPONSE_CACHE_TTL_MS
            });
        }

        console.log(`✅ Tenant login: ${user.username} → bot ${record.slug} (${record.id})`);
        return res.redirect('/dashboard');
    } catch (error) {
        console.error('❌ Error en callback tenant:', error);
        return fail('auth_failed');
    }
});

app.post('/api/panel/tenant/select', requireAuth, async (req, res) => {
    try {
        const ownerBotManager = require('../src/utils/owner-bot-manager');
        const botId = String(req.body?.botId || '').trim();
        const userId = String(req.session?.user?.id || '').trim();

        if (!botId) {
            delete req.session.tenantBotId;
            if (userId) invalidateGuildsApiCache(userId);
            await saveSession(req).catch(() => null);
            return res.json({ success: true, tenant: null });
        }

        const record = ownerBotManager.getRecordById(botId);
        const isOwner = isOwnerUser(req.session.user);
        if (!ownerBotManager.userCanAccessTenant(record, req.session.user?.id, { isOwner })) {
            return res.status(403).json({ error: 'Sin acceso a este panel' });
        }

        req.session.tenantBotId = record.id;
        if (userId) {
            invalidateGuildsApiCache(userId);
            invalidateGuildsApiCache(`tenant:${record.id}:${userId}`);
        }
        await saveSession(req).catch(() => null);
        return res.json({ success: true, tenant: ownerBotManager.sanitizePublicRecord(record) });
    } catch (error) {
        console.error('Error seleccionando tenant:', error);
        return res.status(500).json({ error: 'No se pudo cambiar de panel' });
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('tulabot.session', {
            path: '/',
            httpOnly: true,
            secure: cookieSecure,
            sameSite: 'lax'
        });
        res.redirect('/login');
    });
});

// Middleware para verificar autenticación
function isApiHttpRequest(req) {
    const original = String(req.originalUrl || '');
    const base = String(req.baseUrl || '');
    const path = String(req.path || '');
    // app.use('/api/guild/:guildId', …) deja req.path sin el prefijo /api/
    if (original.startsWith('/api/') || base.startsWith('/api/') || path.startsWith('/api/')) {
        return true;
    }
    const accept = String(req.get('accept') || '');
    if (accept.includes('application/json')) return true;
    const xhr = String(req.get('x-requested-with') || '').toLowerCase();
    return xhr === 'xmlhttprequest';
}

function requireAuth(req, res, next) {
    if (!req.session || !req.session.user) {
        console.log('⚠️ Intento de acceso sin autenticación a:', req.originalUrl || req.path);
        if (isApiHttpRequest(req)) {
            return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
        }
        return res.redirect('/login');
    }

    if (webPanelConfigStore.isMaintenanceMode() && !isOwnerUser(req.session.user)) {
        if (isApiHttpRequest(req)) {
            return res.status(503).json({
                error: 'Panel en mantenimiento',
                code: 'maintenance_mode',
                message: webPanelConfigStore.getConfig().maintenanceMessage
            });
        }
        return res.redirect('/login?error=maintenance');
    }

    next();
}

function requireOwner(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
    }

    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Acceso restringido al creador del bot' });
    }

    next();
}

const GUILDS_SESSION_SYNC_TTL_MS = Number.parseInt(process.env.GUILDS_SESSION_SYNC_TTL_MS || '', 10) || (3 * 60 * 1000);
const GUILDS_API_RESPONSE_CACHE_TTL_MS = Number.parseInt(process.env.GUILDS_API_RESPONSE_CACHE_TTL_MS || '', 10) || (90 * 1000);
const guildsApiResponseCache = new Map();

function invalidateGuildsApiCache(userId = '') {
    const key = String(userId || '').trim();
    if (!key) {
        guildsApiResponseCache.clear();
        return;
    }
    guildsApiResponseCache.delete(key);
    for (const cacheKey of Array.from(guildsApiResponseCache.keys())) {
        if (String(cacheKey) === key || String(cacheKey).endsWith(`:${key}`)) {
            guildsApiResponseCache.delete(cacheKey);
        }
    }
}

function buildBotGuildsPayload(guilds = [], client = getBotClient()) {
    const list = Array.isArray(guilds) ? guilds : [];
    if (!client) return [];

    return list.reduce((acc, guild) => {
        const botGuild = client.guilds.cache.get(String(guild.id));
        if (!botGuild) return acc;

        acc.push({
            id: guild.id,
            name: guild.name,
            icon: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png` : null,
            permissions: guild.permissions,
            botGuild: {
                memberCount: botGuild.memberCount
            }
        });
        return acc;
    }, []);
}

async function syncSessionGuilds(req, options = {}) {
    const force = options.force === true;
    const currentGuilds = Array.isArray(req.session?.guilds) ? req.session.guilds : [];

    if (!req.session?.accessToken) return currentGuilds;

    const lastSyncedAt = Number.parseInt(req.session.guildsSyncedAt || 0, 10) || 0;
    if (!force && (Date.now() - lastSyncedAt) < GUILDS_SESSION_SYNC_TTL_MS) {
        return currentGuilds;
    }

    try {
        const freshGuilds = await withOauthTimeout(
            oauth.getUserGuilds(req.session.accessToken),
            'oauth.getUserGuilds syncSessionGuilds timeout'
        );
        if (!Array.isArray(freshGuilds)) return currentGuilds;

        req.session.guilds = freshGuilds;
        req.session.guildsSyncedAt = Date.now();
        req.session.save(() => {});
        invalidateGuildsApiCache(req.session?.user?.id);

        if (req.session?.user) {
            scheduleUserAnalyticsGuildSync(req.session.user, freshGuilds);
        }

        return freshGuilds;
    } catch (error) {
        console.warn('⚠️ No se pudo sincronizar la lista de servidores del usuario:', error.message);
        return currentGuilds;
    }
}

async function requireGuildManagementAccess(req, res, next) {
    if (isOwnerUser(req.session?.user)) {
        return next();
    }
    const guildId = String(req.params?.guildId || req.body?.guildId || '').trim();
    if (!guildId) {
        return res.status(400).json({ error: 'Falta guildId' });
    }

    let guilds = Array.isArray(req.session?.guilds) ? req.session.guilds : [];
    let hasAccess = sessionGuildAllowsManagement(guilds, guildId);
    if (!hasAccess) {
        guilds = await syncSessionGuilds(req, { force: true });
        hasAccess = sessionGuildAllowsManagement(guilds, guildId);
    }
    if (!hasAccess) {
        return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
    }
    return next();
}

async function persistMercadoPagoSubscriptionForUser(userId, subscription, sourceEvent = '') {
    const sid = String(subscription?.id || '').trim();
    const customerId = String(subscription?.payer_id || subscription?.payer?.id || '').trim();
    const status = mapMercadoPagoStatusToBillingStatus(subscription?.status);
    const currentPeriodEndRaw = subscription?.next_payment_date || subscription?.auto_recurring?.end_date || null;
    let currentPeriodEnd = null;
    if (currentPeriodEndRaw) {
        const parsed = new Date(currentPeriodEndRaw);
        if (!Number.isNaN(parsed.getTime())) {
            currentPeriodEnd = parsed.toISOString();
        }
    }
    return billingStore.setUserSubscription(userId, {
        userId,
        status,
        customerId,
        subscriptionId: sid,
        currentPeriodEnd,
        cancelAtPeriodEnd: status === 'canceled',
        sourceEvent: String(sourceEvent || ''),
        updatedAt: new Date().toISOString()
    });
}

async function requirePremium(req, res, next) {
    if (!isPremiumEnforcementEnabled()) {
        return next();
    }

    // Paneles tenant asignados no usan EyedPlus+ del bot principal.
    if (String(req.session?.tenantBotId || '').trim()) {
        return next();
    }

    const userId = String(req.session?.user?.id || '').trim();
    if (!userId) {
        return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
    }

    if (hasPremiumGrant(req.session?.user, { countOwner: isOwnerModeEnabled(req) })) {
        return next();
    }

    try {
        const subscription = await billingStore.getUserSubscription(userId);
        if (!billingStore.isPremiumActive(subscription)) {
            return res.status(402).json({
                error: 'EyedPlus+ requerido',
                code: 'premium_required',
                billing: {
                    status: subscription?.status || 'inactive',
                    active: false
                }
            });
        }
        return next();
    } catch (error) {
        console.error('Error validando premium:', error);
        return res.status(500).json({ error: 'No se pudo validar premium' });
    }
}

async function resolveBillingStatusForUser(user, options = {}) {
    const userId = String(user?.id || '').trim();
    if (!userId) {
        return {
            active: false,
            status: 'inactive',
            grantType: null
        };
    }

    const countOwner = options.countOwner !== false;
    if (hasPremiumGrant(user, { countOwner })) {
        const asOwner = countOwner && isOwnerUser(user);
        return {
            active: true,
            status: asOwner ? 'owner' : 'granted',
            grantType: asOwner ? 'owner' : 'allowlist',
            customerId: '',
            subscriptionId: '',
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            updatedAt: new Date().toISOString(),
            provider: resolveBillingProvider()
        };
    }

    const subscription = await billingStore.getUserSubscription(userId);
    const paymentProvider = isWebPaySubscription(subscription)
        ? 'webpay'
        : (subscription?.subscriptionId ? 'mercadopago' : null);
    return {
        active: billingStore.isPremiumActive(subscription),
        status: subscription?.status || 'inactive',
        grantType: billingStore.isPremiumActive(subscription) ? 'subscription' : null,
        customerId: subscription?.customerId || '',
        subscriptionId: subscription?.subscriptionId || '',
        currentPeriodEnd: subscription?.currentPeriodEnd || null,
        cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd === true,
        updatedAt: subscription?.updatedAt || null,
        provider: paymentProvider || resolveBillingProvider()
    };
}

function requireWebModuleEnabled(req, res, next) {
    const moduleKey = webPanelConfigStore.resolveModuleFromRequestPath(req.originalUrl || req.url || '');
    if (moduleKey && !webPanelConfigStore.isModuleEnabled(moduleKey)) {
        return res.status(403).json({
            error: 'Módulo desactivado por el administrador',
            code: 'module_disabled',
            module: moduleKey
        });
    }
    return next();
}

// Rutas protegidas
app.get('/api/user', requireAuth, async (req, res) => {
    const guilds = Array.isArray(req.session?.guilds) ? req.session.guilds : [];
    const inviteUrl = CLIENT_ID
        ? `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(CLIENT_ID)}&permissions=${encodeURIComponent(BOT_INVITE_PERMISSIONS)}&scope=bot%20applications.commands`
        : '';

    res.json({
        user: req.session.user,
        guilds,
        inviteUrl,
        isOwner: isOwnerUser(req.session.user)
    });
});

async function resolvePanelGuildsForUser(req, options = {}) {
    const userId = String(req.session?.user?.id || '').trim();
    const tenantId = String(req.session?.tenantBotId || '').trim();
    const cacheKey = userId ? (tenantId ? `tenant:${tenantId}:${userId}` : userId) : '';
    const forceRefresh = options.force === true;
    const cached = cacheKey ? guildsApiResponseCache.get(cacheKey) : null;
    if (!forceRefresh && cached && Number(cached.expiresAt || 0) > Date.now()) {
        return cached.data;
    }

    let sessionGuilds = Array.isArray(req.session?.guilds) ? req.session.guilds : [];
    const lastSyncedAt = Number.parseInt(req.session?.guildsSyncedAt || 0, 10) || 0;
    const guildsAreStale = (Date.now() - lastSyncedAt) >= GUILDS_SESSION_SYNC_TTL_MS;
    const shouldSync = forceRefresh || !sessionGuilds.length || guildsAreStale;

    if (shouldSync && req.session?.accessToken) {
        try {
            sessionGuilds = await withOauthTimeout(
                syncSessionGuilds(req, { force: forceRefresh }),
                'panel guilds sync timeout'
            );
        } catch (syncError) {
            console.warn('⚠️ Sincronización de guilds incompleta:', syncError.message);
            sessionGuilds = Array.isArray(req.session?.guilds) ? req.session.guilds : sessionGuilds;
        }
    }

    const botGuilds = buildBotGuildsPayload(filterTrackableGuilds(sessionGuilds, getBotClient(req)), getBotClient(req));
    if (cacheKey) {
        guildsApiResponseCache.set(cacheKey, {
            data: botGuilds,
            expiresAt: Date.now() + GUILDS_API_RESPONSE_CACHE_TTL_MS
        });
    }
    return botGuilds;
}

app.get('/api/panel/bootstrap', requireAuth, async (req, res) => {
    try {
        const forceRefresh = String(req.query?.refresh || '') === '1';
        const ownerBotManager = require('../src/utils/owner-bot-manager');
        const tenantId = String(req.session?.tenantBotId || '').trim();
        const tenantRecord = tenantId ? ownerBotManager.getRecordById(tenantId) : null;
        const tenantPublic = tenantRecord ? ownerBotManager.sanitizePublicRecord(tenantRecord) : null;
        const inviteClientId = tenantPublic?.clientId
            || (tenantRecord?.applicationId)
            || CLIENT_ID;
        const inviteUrl = inviteClientId
            ? `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(inviteClientId)}&permissions=${encodeURIComponent(BOT_INVITE_PERMISSIONS)}&scope=bot%20applications.commands`
            : '';
        const guilds = await resolvePanelGuildsForUser(req, { force: forceRefresh });
        const assignedTenants = isOwnerUser(req.session.user)
            ? ownerBotManager.listBotsPublic().filter((b) => b.panelEnabled)
            : ownerBotManager.listBotsForAssignee(req.session.user?.id);

        res.setHeader('Cache-Control', 'no-store');
        res.json({
            user: req.session.user,
            sessionGuilds: Array.isArray(req.session?.guilds) ? req.session.guilds : [],
            guilds,
            inviteUrl,
            ownerModeEnabled: isOwnerModeEnabled(req),
            isRealOwner: isOwnerUser(req.session.user),
            isOwner: panelIsOwner(req),
            hasPremium: tenantPublic
                ? true
                : hasPremiumGrant(req.session.user, { countOwner: isOwnerModeEnabled(req) }),
            premiumRequired: tenantPublic ? false : isPremiumEnforcementEnabled(),
            botConnected: Boolean(getBotClient(req)?.user?.id),
            guildsSyncedAt: Number.parseInt(req.session?.guildsSyncedAt || 0, 10) || 0,
            welcomeCardStyleEnabled: WELCOME_CARD_STYLE_ENABLED,
            webConfig: webPanelConfigStore.getPublicConfig(),
            tenant: tenantPublic
                ? {
                    id: tenantPublic.id,
                    slug: tenantPublic.slug,
                    label: tenantPublic.label,
                    brand: tenantPublic.brand,
                    panelPath: tenantPublic.panelPath,
                    inviteUrl: tenantPublic.inviteUrl
                }
                : null,
            assignedTenants: assignedTenants.map((b) => ({
                id: b.id,
                slug: b.slug,
                label: b.label,
                brand: b.brand,
                panelPath: b.panelPath
            }))
        });
    } catch (error) {
        console.error('❌ Error en /api/panel/bootstrap:', error);
        res.status(500).json({ error: 'No se pudo iniciar el panel' });
    }
});

app.get('/api/user/my-bots', requireAuth, async (req, res) => {
    try {
        const manager = require('../src/utils/owner-bot-manager');
        const assignedBots = manager.listBotsForAssignee(req.session.user?.id);
        const botsWithDetails = assignedBots.map((b) => {
            const client = manager.getRuntimeClient(b.id);
            const user = client?.user;
            return {
                id: b.id,
                slug: b.slug,
                label: b.label,
                description: b.description || '',
                avatarUrl: b.avatarUrl || (user ? user.displayAvatarURL({ size: 256 }) : null),
                bannerUrl: b.bannerUrl || (user ? user.bannerURL?.({ size: 512 }) : null),
                username: b.username || (user ? user.username : ''),
                applicationId: b.applicationId,
                panelPath: b.panelPath,
                status: b.status,
                enabled: b.enabled,
                panelEnabled: b.panelEnabled
            };
        });

        res.setHeader('Cache-Control', 'no-store');
        res.json({ bots: botsWithDetails });
    } catch (error) {
        console.error('Error en /api/user/my-bots:', error);
        res.status(500).json({ error: 'No se pudieron cargar tus bots' });
    }
});

app.get('/api/panel/dashboard-summary', requireAuth, async (req, res) => {
    try {
        const forceRefresh = String(req.query?.refresh || '') === '1';
        const guilds = await resolvePanelGuildsForUser(req, { force: forceRefresh });
        const summaries = [];

        for (const guild of guilds) {
            const summary = await buildGuildDashboardSummary(guild.id);
            if (summary) summaries.push(summary);
        }

        res.setHeader('Cache-Control', 'no-store');
        res.json({ guilds: summaries, generatedAt: new Date().toISOString() });
    } catch (error) {
        console.error('❌ Error en /api/panel/dashboard-summary:', error);
        res.status(500).json({ error: 'No se pudo cargar el resumen del dashboard' });
    }
});

/** Webhook público de comprobantes (API externa). Auth solo por secreto, sin sesión panel. */
app.post('/api/payment-receipt/webhook/:guildId', async (req, res) => {
    try {
        const { guildId } = req.params;
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const cfg = await paymentReceiptStore.getConfig(guildId);
        if (!cfg.enabled) return res.status(403).json({ error: 'Notificaciones de pago desactivadas' });
        if (!paymentReceiptService.verifyWebhookSecret(cfg, req)) {
            return res.status(401).json({ error: 'Secreto de webhook inválido' });
        }

        const result = await paymentReceiptService.sendPaymentNotification(getBotClient(), guildId, req.body || {}, {
            force: true,
            source: 'webhook'
        });

        if (!result.ok) {
            return res.status(400).json({ error: result.reason || 'send_failed', details: result });
        }

        res.json({
            success: true,
            channelSent: result.channelSent,
            dmSent: result.dmSent,
            orderId: result.receipt?.orderId || null
        });
    } catch (error) {
        console.error('Error en payment receipt webhook:', error);
        res.status(500).json({ error: 'Error procesando webhook de pago' });
    }
});

// Protección global para endpoints por servidor.
app.use('/api/guild/:guildId', requireAuth, requireGuildManagementAccess, requireWebModuleEnabled);

app.get('/api/billing/status', requireAuth, async (req, res) => {
    const userId = String(req.session?.user?.id || '').trim();
    if (!userId) {
        return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
    }

    try {
        const billing = await resolveBillingStatusForUser(req.session.user, {
            countOwner: isOwnerModeEnabled(req)
        });
        return res.json(billing);
    } catch (error) {
        console.error('Error consultando estado de facturación:', error);
        return res.status(500).json({ error: 'No se pudo obtener estado premium' });
    }
});

app.get('/api/owner/panel-mode', requireAuth, (req, res) => {
    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Solo el propietario puede consultar este ajuste' });
    }
    return res.json({
        success: true,
        ownerModeEnabled: isOwnerModeEnabled(req),
        isOwner: panelIsOwner(req)
    });
});

app.post('/api/owner/panel-mode', requireAuth, (req, res) => {
    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Solo el propietario puede cambiar este ajuste' });
    }
    const enabled = req.body?.enabled !== false;
    req.session.ownerModeEnabled = enabled;
    return res.json({
        success: true,
        ownerModeEnabled: enabled,
        isOwner: enabled
    });
});

app.get('/api/owner/voice-monitor/guilds', requireOwner, (req, res) => {
    try {
        const client = getBotClient();
        if (!client?.isReady?.()) {
            return res.status(503).json({ error: 'El bot aún no está conectado a Discord.' });
        }
        const guilds = [...client.guilds.cache.values()]
            .map((guild) => ({ id: guild.id, name: guild.name }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
        return res.json({ guilds });
    } catch (error) {
        console.error('Error listando guilds del monitor de voz:', error);
        return res.status(500).json({ error: 'No se pudieron cargar los servidores.' });
    }
});

app.get('/api/owner/voice-monitor/guilds/:guildId/channels', requireOwner, async (req, res) => {
    try {
        const client = getBotClient();
        if (!client?.isReady?.()) {
            return res.status(503).json({ error: 'El bot aún no está conectado a Discord.' });
        }
        const guildId = String(req.params.guildId || '').trim();
        let guild = client.guilds.cache.get(guildId);
        if (!guild) guild = await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado.' });
        await guild.channels.fetch().catch(() => null);
        const botVoiceChannelId = String(guild.members.me?.voice?.channelId || '').trim();
        let ttsActive = false;
        try {
            const tts = require('../src/utils/tts-voice-manager');
            ttsActive = Boolean(tts.hasGuildSession?.(guildId));
        } catch {
            ttsActive = false;
        }
        const channels = [...guild.channels.cache.values()]
            .filter((channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice)
            .map((channel) => {
                // El panel formatea: `${name} (${memberCount} conectado/s)`
                const memberCount = Number(channel.members?.size || 0);
                return {
                    id: channel.id,
                    name: channel.name,
                    type: channel.type === ChannelType.GuildStageVoice ? 'stage' : 'voice',
                    userLimit: channel.userLimit || 0,
                    memberCount,
                    members: memberCount,
                    botConnected: botVoiceChannelId === String(channel.id),
                    ttsSession: ttsActive && botVoiceChannelId === String(channel.id)
                };
            })
            .sort((a, b) => {
                // Canales con gente primero; luego el del bot/TTS; luego nombre.
                const aScore = (a.memberCount > 0 ? 2 : 0) + (a.botConnected ? 1 : 0);
                const bScore = (b.memberCount > 0 ? 2 : 0) + (b.botConnected ? 1 : 0);
                if (bScore !== aScore) return bScore - aScore;
                return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
            });
        return res.json({
            channels,
            botVoiceChannelId: botVoiceChannelId || null,
            ttsActive
        });
    } catch (error) {
        console.error('Error listando canales del monitor de voz:', error);
        return res.status(500).json({ error: 'No se pudieron cargar los canales.' });
    }
});

app.post('/api/owner/voice-monitor/start', requireOwner, async (req, res) => {
    try {
        const client = getBotClient();
        if (!client?.isReady?.()) {
            return res.status(503).json({ error: 'El bot aún no está conectado a Discord.' });
        }
        const guildId = String(req.body?.guildId || '').trim();
        const channelId = String(req.body?.channelId || '').trim();
        const consented = req.body?.consented === true;
        const status = voiceMonitor.getStatus();
        // Misma guild (p. ej. canal TTS ya enganchado): reutiliza sin reiniciar.
        if (status.active && status.guildId === guildId) {
            return res.json(status);
        }
        const next = await voiceMonitor.start(client, { guildId, channelId, consented });
        return res.json(next);
    } catch (error) {
        console.error('Error iniciando monitor de voz:', error);
        return res.status(400).json({ error: error?.message || 'No se pudo iniciar el monitor de voz.' });
    }
});

app.post('/api/owner/voice-monitor/stop', requireOwner, async (req, res) => {
    try {
        // Si otro dispositivo sigue escuchando, solo suelta a este cliente.
        if (voiceMonitorWebSocket?.hasOpenListeners?.()) {
            return res.json({
                ...voiceMonitor.getStatus(),
                stopped: false,
                listenersRemain: true
            });
        }
        await voiceMonitor.stop('panel_stop');
        return res.json({ active: false, stopped: true });
    } catch (error) {
        console.error('Error deteniendo monitor de voz:', error);
        return res.status(500).json({ error: error?.message || 'No se pudo detener el monitor.' });
    }
});

app.post('/api/owner/voice-monitor/self-deafen', requireOwner, async (req, res) => {
    try {
        const selfDeaf = req.body?.selfDeaf === true;
        const status = await voiceMonitor.setSelfDeaf(selfDeaf);
        return res.json(status);
    } catch (error) {
        console.error('Error cambiando deafen del monitor:', error);
        return res.status(400).json({ error: error?.message || 'No se pudo cambiar el estado de voz.' });
    }
});

app.get('/api/owner/voice-monitor/ws-ticket', requireOwner, (req, res) => {
    try {
        if (!voiceMonitorWebSocket) {
            return res.status(503).json({ error: 'WebSocket del monitor no está listo.' });
        }
        if (!voiceMonitor.getStatus().active) {
            return res.status(409).json({ error: 'No hay un monitor de voz activo.' });
        }
        const ticket = voiceMonitorWebSocket.issueTicket(req.session.user.id);
        return res.json({ ticket });
    } catch (error) {
        console.error('Error emitiendo ticket del monitor de voz:', error);
        return res.status(500).json({ error: 'No se pudo emitir el ticket de audio.' });
    }
});

app.get('/api/owner/voice-monitor/status', requireOwner, (req, res) => {
    try {
        return res.json(voiceMonitor.getStatus());
    } catch (error) {
        console.error('Error consultando estado del monitor de voz:', error);
        return res.status(500).json({ error: 'No se pudo consultar el monitor de voz.' });
    }
});

app.get('/api/billing/plan', requireAuth, async (req, res) => {
    try {
        return res.json(buildBillingPlanPayload());
    } catch (error) {
        console.error('Error consultando plan de facturación:', error);
        return res.status(500).json({ error: 'No se pudo obtener el plan' });
    }
});

app.post('/api/billing/webpay/return', async (req, res) => {
    const origin = resolveWebOrigin(req);
    const premiumUrl = `${origin || ''}/premium`;
    const token = String(req.body?.token_ws || req.query?.token_ws || '').trim();

    if (!token) {
        return res.redirect(`${premiumUrl}?billing=error&reason=missing_token`);
    }

    try {
        const result = await webpayBilling.commitCheckout(token);
        if (result.ok) {
            return res.redirect(`${premiumUrl}?billing=success`);
        }
        return res.redirect(`${premiumUrl}?billing=failed`);
    } catch (error) {
        console.error('Error confirmando pago WebPay:', error?.payload || error?.message || error);
        return res.redirect(`${premiumUrl}?billing=error`);
    }
});

app.post('/api/billing/checkout-session', requireAuth, async (req, res) => {
    const userId = String(req.session?.user?.id || '').trim();
    if (!userId) {
        return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
    }

    const provider = resolveBillingProvider();
    if (provider === 'none') {
        return res.status(503).json({ error: 'Pagos no configurados en el servidor' });
    }

    if (!webPanelConfigStore.isBillingEnabled()) {
        return res.status(503).json({ error: 'Los pagos están desactivados temporalmente' });
    }

    try {
        const origin = resolveWebOrigin(req);
        if (!origin) {
            return res.status(500).json({ error: 'No se pudo resolver el origen público de la web' });
        }

        if (provider === 'webpay') {
            const returnUrl = `${origin}/api/billing/webpay/return`;
            const session = await webpayBilling.createCheckout({ userId, returnUrl });
            return res.json({ url: session.url, provider: 'webpay' });
        }

        if (!MP_ACCESS_TOKEN) {
            return res.status(503).json({ error: 'Mercado Pago no configurado en el servidor' });
        }

        const successBackUrl = String(MP_BACK_URL || `${origin}/premium?billing=success`).trim();
        const notificationUrl = `${origin}/api/billing/webhook`;
        const payload = {
            reason: MP_REASON,
            external_reference: buildMercadoPagoExternalReference(userId),
            auto_recurring: {
                frequency: 1,
                frequency_type: 'months',
                transaction_amount: MP_MONTHLY_AMOUNT,
                currency_id: MP_CURRENCY_ID
            },
            back_url: successBackUrl,
            notification_url: notificationUrl,
            status: 'pending'
        };
        const session = await mercadoPagoRequest('post', '/preapproval', payload);

        if (!session?.init_point) {
            return res.status(500).json({ error: 'Mercado Pago no devolvió URL de checkout' });
        }

        return res.json({ url: session.init_point, provider: 'mercadopago' });
    } catch (error) {
        console.error('Error creando sesión de pago:', error?.response?.data || error?.payload || error?.message || error);
        return res.status(500).json({ error: 'No se pudo crear la sesión de pago' });
    }
});

app.post('/api/billing/portal', requireAuth, async (req, res) => {
    const userId = String(req.session?.user?.id || '').trim();
    if (!userId) {
        return res.status(401).json({ error: 'No autenticado', redirect: '/login' });
    }

    try {
        const subscription = await billingStore.getUserSubscription(userId);
        const subscriptionId = String(subscription?.subscriptionId || '').trim();

        if (isWebPaySubscription(subscription) || (resolveBillingProvider() === 'webpay' && !subscriptionId)) {
            const result = await webpayBilling.cancelRenewal(userId);
            if (!result.ok) {
                return res.status(400).json({ error: result.message || 'No hay EyedPlus+ activo' });
            }
            return res.json({
                ok: true,
                action: 'cancel_renewal',
                message: result.message
            });
        }

        if (!MP_ACCESS_TOKEN) {
            return res.status(503).json({ error: 'Mercado Pago no configurado en el servidor' });
        }

        if (!subscriptionId) {
            return res.status(400).json({ error: 'No existe una suscripción activa para este usuario' });
        }

        const updated = await mercadoPagoRequest('put', `/preapproval/${encodeURIComponent(subscriptionId)}`, {
            status: 'cancelled'
        });
        await persistMercadoPagoSubscriptionForUser(userId, updated, 'manual_cancel');

        return res.json({
            ok: true,
            action: 'cancelled',
            message: 'Suscripción cancelada en Mercado Pago'
        });
    } catch (error) {
        console.error('Error gestionando suscripción:', error?.response?.data || error?.message || error);
        return res.status(500).json({ error: 'No se pudo gestionar la suscripción' });
    }
});

const SHOWCASE_GIF_ACTIONS = new Set(['hug', 'pat', 'kiss']);
const SHOWCASE_GIF_UA =
    process.env.GIF_USER_AGENT
    || 'EyedBot (https://github.com/IgnacioLondono/EyedBot)';
const SHOWCASE_GIF_FALLBACKS = {
    hug: 'https://cdn.otakugifs.xyz/gifs/hug/acbFO8l7Hi.gif',
    pat: 'https://cdn.otakugifs.xyz/gifs/pat/5c90b301ee64c14a.gif',
    kiss: 'https://cdn.otakugifs.xyz/gifs/kiss/e344703a274d59e6.gif'
};

async function resolveShowcaseGifUrl(action) {
    try {
        const meta = await axios.get(`https://nekos.best/api/v2/${action}`, {
            timeout: 10000,
            headers: { 'User-Agent': SHOWCASE_GIF_UA, Accept: 'application/json' }
        });
        const url = meta?.data?.results?.[0]?.url;
        if (url) return url;
    } catch {
        /* continuar con fallbacks */
    }

    try {
        const otaku = await axios.get('https://api.otakugifs.xyz/gif', {
            timeout: 10000,
            params: { reaction: action },
            headers: { 'User-Agent': SHOWCASE_GIF_UA, Accept: 'application/json' }
        });
        if (otaku?.data?.url) return otaku.data.url;
    } catch {
        /* continuar */
    }

    return SHOWCASE_GIF_FALLBACKS[action] || null;
}

app.get('/api/showcase/gif/:action', async (req, res) => {
    const action = String(req.params.action || '').toLowerCase();
    if (!SHOWCASE_GIF_ACTIONS.has(action)) {
        return res.status(404).send('Not found');
    }

    try {
        const sourceUrl = await resolveShowcaseGifUrl(action);
        if (!sourceUrl) {
            return res.status(502).send('GIF unavailable');
        }

        const gifRes = await axios.get(sourceUrl, {
            timeout: 15000,
            responseType: 'arraybuffer',
            headers: { 'User-Agent': SHOWCASE_GIF_UA, Accept: 'image/gif,image/*,*/*' }
        });
        res.setHeader('Content-Type', gifRes.headers['content-type'] || 'image/gif');
        res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        return res.send(Buffer.from(gifRes.data));
    } catch (error) {
        console.error(`❌ Error en /api/showcase/gif/${action}:`, error?.message || error);
        return res.status(502).send('GIF unavailable');
    }
});

/** Proxy same-origin de avatares Discord (ruleta SVG / Edge tracking prevention). */
app.get('/api/media/discord-avatar/:userId', async (req, res) => {
    try {
        const userId = String(req.params.userId || '').trim();
        if (!/^\d{5,32}$/.test(userId)) {
            return res.status(400).send('invalid userId');
        }

        let hash = String(req.query.hash || '').trim();
        const size = Math.max(16, Math.min(512, Number.parseInt(String(req.query.size || '128'), 10) || 128));

        if (!hash) {
            const client = getBotClient();
            const cached = client?.users?.cache?.get(userId);
            if (cached?.avatar) {
                hash = String(cached.avatar);
            } else if (client) {
                const user = await client.users.fetch(userId).catch(() => null);
                if (user?.avatar) hash = String(user.avatar);
            }
        }

        let sourceUrl;
        if (hash && /^[a-zA-Z0-9_]+$/.test(hash)) {
            const ext = hash.startsWith('a_') ? 'gif' : 'png';
            sourceUrl = `https://cdn.discordapp.com/avatars/${userId}/${hash}.${ext}?size=${size}`;
        } else {
            let index = 0;
            try {
                index = Number(BigInt(userId) % 6n);
            } catch {
                index = 0;
            }
            sourceUrl = `https://cdn.discordapp.com/embed/avatars/${index}.png`;
        }

        const imgRes = await axios.get(sourceUrl, {
            timeout: 12000,
            responseType: 'arraybuffer',
            headers: {
                'User-Agent': 'EyedBotPanel/1.0',
                Accept: 'image/png,image/gif,image/webp,image/*,*/*'
            },
            validateStatus: (status) => status >= 200 && status < 400
        });

        res.removeHeader('Cross-Origin-Opener-Policy');
        res.removeHeader('Origin-Agent-Cluster');
        res.setHeader('Content-Type', imgRes.headers['content-type'] || 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.send(Buffer.from(imgRes.data));
    } catch (error) {
        console.error('Error en /api/media/discord-avatar:', error?.message || error);
        return res.status(502).send('avatar unavailable');
    }
});

app.get('/api/about-overview', (req, res) => {
    const totalServers = getBotClient()?.guilds?.cache?.size || 0;
    const totalCommands = getBotClient()?.commands?.size || 0;
    const botName = String(getBotClient()?.user?.username || 'EyedBot');
    const rawPing = Number(getBotClient()?.ws?.ping);
    const ping = Number.isFinite(rawPing) && rawPing >= 0 ? Math.round(rawPing) : null;

    res.json({
        botName,
        totalServers,
        totalCommands,
        purpose: 'Ayudar a gestionar comunidades de Discord con herramientas de organización, moderación y participación.',
        ping,
        uptime: Number.isFinite(Number(getBotClient()?.uptime)) ? Number(getBotClient().uptime) : null
    });
});

app.get('/api/admin/web-config', requireOwner, async (req, res) => {
    try {
        return res.json(webPanelConfigStore.getAdminConfig({
            premiumRequired: webPanelConfigStore.envPremiumRequired(),
            billingProvider: resolveBillingProvider()
        }));
    } catch (error) {
        console.error('Error leyendo configuración web:', error);
        return res.status(500).json({ error: 'No se pudo leer la configuración web' });
    }
});

app.put('/api/admin/web-config', requireOwner, async (req, res) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const updatedBy = String(
            req.session?.user?.global_name
            || req.session?.user?.username
            || req.session?.user?.id
            || ''
        ).trim();
        webPanelConfigStore.updateConfig(body, updatedBy);
        return res.json(webPanelConfigStore.getAdminConfig({
            premiumRequired: webPanelConfigStore.envPremiumRequired(),
            billingProvider: resolveBillingProvider()
        }));
    } catch (error) {
        console.error('Error guardando configuración web:', error);
        return res.status(500).json({ error: 'No se pudo guardar la configuración web' });
    }
});

app.get('/api/admin/login-registry', requireOwner, async (req, res) => {
    try {
        const analytics = await loadLoginAnalyticsSnapshot();
        const usersRaw = Object.values(analytics.users || {})
            .map((entry) => ({
                userId: String(entry.userId || ''),
                username: String(entry.username || 'Usuario'),
                globalName: String(entry.globalName || entry.username || 'Usuario'),
                avatar: entry.avatar || null,
                avatarUrl: sessionUserAvatarUrl({ id: entry.userId, avatar: entry.avatar }),
                loginCount: Number(entry.loginCount) || 0,
                firstLoginAt: entry.firstLoginAt || null,
                lastLoginAt: entry.lastLoginAt || null,
                guildCount: Number(entry.guildCount) || 0,
                guilds: Array.isArray(entry.guilds) ? entry.guilds : []
            }))
            .sort((a, b) => {
                const aTime = new Date(a.lastLoginAt || 0).getTime();
                const bTime = new Date(b.lastLoginAt || 0).getTime();
                return bTime - aTime;
            });

        const users = await Promise.all(usersRaw.map(async (entry) => {
            const sub = await billingStore.getUserSubscription(entry.userId);
            const guilds = await enrichUserRegistryGuilds(entry.guilds, entry.userId);
            const managedGuilds = guilds.filter((guild) => guild.manages);
            return {
                ...entry,
                guildCount: guilds.length,
                managedGuildCount: managedGuilds.length,
                guilds,
                managedGuilds,
                billing: {
                    active: billingStore.isPremiumActive(sub),
                    status: sub?.status || 'inactive',
                    currentPeriodEnd: sub?.currentPeriodEnd || null,
                    sourceEvent: sub?.sourceEvent || '',
                    updatedAt: sub?.updatedAt || null
                }
            };
        }));

        res.json({
            summary: {
                totalLogins: Number(analytics.totals.totalLogins) || 0,
                uniqueUsers: Number(analytics.totals.uniqueUsers) || 0,
                uniqueGuildsSeen: Number(analytics.totals.uniqueGuildsSeen) || 0,
                updatedAt: analytics.updatedAt || null
            },
            users
        });
    } catch (error) {
        console.error('Error obteniendo registro global de logins:', error);
        res.status(500).json({ error: 'Error al obtener registro global' });
    }
});

function buildAdminBillingPayload(body = {}) {
    const action = String(body.action || '').trim().toLowerCase();
    const daysRaw = Number.parseInt(`${body.days ?? 30}`, 10);
    const days = Number.isFinite(daysRaw) ? Math.max(1, Math.min(3650, daysRaw)) : 30;
    const periodEnd = new Date(Date.now() + (days * 24 * 60 * 60 * 1000)).toISOString();
    const now = new Date().toISOString();

    if (action === 'grant' || action === 'active') {
        return {
            status: 'active',
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            sourceEvent: 'admin_grant',
            updatedAt: now
        };
    }
    if (action === 'trial') {
        return {
            status: 'trialing',
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            sourceEvent: 'admin_trial',
            updatedAt: now
        };
    }
    if (action === 'revoke' || action === 'inactive') {
        return {
            status: 'inactive',
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            sourceEvent: 'admin_revoke',
            updatedAt: now
        };
    }
    if (action === 'canceled' || action === 'cancel') {
        return {
            status: 'canceled',
            currentPeriodEnd: null,
            cancelAtPeriodEnd: true,
            sourceEvent: 'admin_cancel',
            updatedAt: now
        };
    }

    const customStatus = String(body.status || '').trim().toLowerCase();
    if (customStatus) {
        const payload = {
            status: customStatus,
            cancelAtPeriodEnd: body.cancelAtPeriodEnd === true,
            sourceEvent: 'admin_custom',
            updatedAt: now
        };
        if (customStatus === 'active' || customStatus === 'trialing') {
            payload.currentPeriodEnd = body.currentPeriodEnd || periodEnd;
        } else {
            payload.currentPeriodEnd = body.currentPeriodEnd || null;
        }
        return payload;
    }

    return null;
}

app.put('/api/admin/user/:userId/billing', requireOwner, async (req, res) => {
    try {
        const userId = String(req.params.userId || '').trim();
        if (!/^\d{10,25}$/.test(userId)) {
            return res.status(400).json({ error: 'ID de usuario invalido' });
        }

        const payload = buildAdminBillingPayload(req.body || {});
        if (!payload) {
            return res.status(400).json({ error: 'Accion invalida. Usa grant, trial, revoke o status.' });
        }

        const saved = await billingStore.setUserSubscription(userId, payload);
        return res.json({
            success: true,
            billing: {
                active: billingStore.isPremiumActive(saved),
                status: saved.status,
                currentPeriodEnd: saved.currentPeriodEnd,
                sourceEvent: saved.sourceEvent,
                updatedAt: saved.updatedAt
            }
        });
    } catch (error) {
        console.error('Error actualizando billing de usuario (admin):', error);
        return res.status(500).json({ error: 'No se pudo actualizar EyedPlus+' });
    }
});

const ownerBotManager = require('../src/utils/owner-bot-manager');

function handleOwnerBotAvatarUpload(req, res, next) {
    upload.single('avatar')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ error: 'La imagen supera 8 MB' });
            }
            return res.status(400).json({ error: err.message || 'Error al procesar la imagen' });
        }
        return next();
    });
}

function handleOwnerBotBannerUpload(req, res, next) {
    upload.single('banner')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ error: 'La imagen supera 8 MB' });
            }
            return res.status(400).json({ error: err.message || 'Error al procesar la imagen' });
        }
        return next();
    });
}

function ownerBotError(res, error, fallback = 'Error en bot auxiliar') {
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    return res.status(statusCode).json({ error: error?.message || fallback });
}

function enrichAssignedBotPublic(b) {
    const client = ownerBotManager.getRuntimeClient(b.id);
    const user = client?.user;
    return {
        id: b.id,
        slug: b.slug,
        label: b.label,
        description: b.description || '',
        avatarUrl: b.avatarUrl || (user ? user.displayAvatarURL({ size: 256 }) : null),
        bannerUrl: b.bannerUrl || (user ? user.bannerURL?.({ size: 512 }) : null),
        username: b.username || (user ? user.username : ''),
        applicationId: b.applicationId,
        panelPath: b.panelPath,
        status: b.status,
        enabled: b.enabled,
        panelEnabled: b.panelEnabled
    };
}

function requireAssigneeBotAccess(req, res, botId) {
    const id = String(botId || '').trim();
    if (!id) {
        res.status(400).json({ error: 'Falta botId' });
        return null;
    }
    const record = ownerBotManager.getRecordById(id);
    if (!record) {
        res.status(404).json({ error: 'Bot no encontrado' });
        return null;
    }
    const allowed = ownerBotManager.userCanAccessTenant(record, req.session?.user?.id, {
        isOwner: isOwnerUser(req.session?.user)
    });
    if (!allowed) {
        res.status(403).json({ error: 'No tienes acceso a este bot' });
        return null;
    }
    return record;
}

app.post('/api/user/my-bots/:botId/profile', requireAuth, async (req, res) => {
    try {
        const record = requireAssigneeBotAccess(req, res, req.params.botId);
        if (!record) return;
        const bot = await ownerBotManager.updateBotProfile(record.id, {
            description: req.body?.description
        });
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error en /api/user/my-bots/:botId/profile:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el perfil');
    }
});

app.post('/api/user/my-bots/:botId/avatar', requireAuth, handleOwnerBotAvatarUpload, async (req, res) => {
    try {
        const record = requireAssigneeBotAccess(req, res, req.params.botId);
        if (!record) return;
        if (!req.file?.buffer?.length) {
            return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        }
        const bot = await ownerBotManager.updateBotAvatar(
            record.id,
            req.file.buffer,
            req.file.mimetype || 'image/png'
        );
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error en /api/user/my-bots/:botId/avatar:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el avatar');
    }
});

app.post('/api/user/my-bots/:botId/banner', requireAuth, handleOwnerBotBannerUpload, async (req, res) => {
    try {
        const record = requireAssigneeBotAccess(req, res, req.params.botId);
        if (!record) return;
        if (!req.file?.buffer?.length) {
            return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        }
        const bot = await ownerBotManager.updateBotBanner(
            record.id,
            req.file.buffer,
            req.file.mimetype || 'image/png'
        );
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error en /api/user/my-bots/:botId/banner:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el banner');
    }
});

app.get('/api/admin/bots', requireOwner, (_req, res) => {
    try {
        res.json({ bots: ownerBotManager.listBotsPublic() });
    } catch (error) {
        console.error('Error listando bots auxiliares:', error);
        res.status(500).json({ error: 'No se pudieron listar los bots' });
    }
});

app.post('/api/admin/bots', requireOwner, async (req, res) => {
    try {
        const {
            label,
            token,
            clientId,
            clientSecret,
            assignedDiscordUserId,
            assignedDiscordUserIds,
            slug,
            brand,
            panelEnabled
        } = req.body || {};
        const bot = await ownerBotManager.createBot({
            label,
            token,
            clientId,
            clientSecret,
            assignedDiscordUserId,
            assignedDiscordUserIds,
            slug,
            brand,
            panelEnabled
        });
        return res.status(201).json({ bot });
    } catch (error) {
        console.error('Error creando bot auxiliar:', error);
        return ownerBotError(res, error, 'No se pudo crear el bot');
    }
});

app.patch('/api/admin/bots/:botId', requireOwner, async (req, res) => {
    try {
        const bot = await ownerBotManager.updateBot(String(req.params.botId || ''), req.body || {});
        return res.json({ bot });
    } catch (error) {
        console.error('Error actualizando bot auxiliar:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el bot');
    }
});

app.delete('/api/admin/bots/:botId', requireOwner, async (req, res) => {
    try {
        await ownerBotManager.deleteBot(String(req.params.botId || ''));
        return res.json({ success: true });
    } catch (error) {
        console.error('Error eliminando bot auxiliar:', error);
        return ownerBotError(res, error, 'No se pudo eliminar el bot');
    }
});

function requireOwnerOrAssigneeBot(req, res, next) {
    if (isOwnerUser(req.session?.user)) return next();
    const record = requireAssigneeBotAccess(req, res, req.params.botId);
    if (!record) return;
    return next();
}

app.post('/api/admin/bots/:botId/profile', requireAuth, requireOwnerOrAssigneeBot, async (req, res) => {
    try {
        const bot = await ownerBotManager.updateBotProfile(String(req.params.botId || ''), req.body || {});
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error actualizando perfil del bot:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el perfil');
    }
});

app.post('/api/admin/bots/:botId/avatar', requireAuth, requireOwnerOrAssigneeBot, handleOwnerBotAvatarUpload, async (req, res) => {
    try {
        if (!req.file?.buffer?.length) {
            return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        }
        const bot = await ownerBotManager.updateBotAvatar(
            String(req.params.botId || ''),
            req.file.buffer,
            req.file.mimetype || 'image/png'
        );
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error actualizando avatar del bot:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el avatar');
    }
});

app.post('/api/admin/bots/:botId/banner', requireAuth, requireOwnerOrAssigneeBot, handleOwnerBotBannerUpload, async (req, res) => {
    try {
        if (!req.file?.buffer?.length) {
            return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        }
        const bot = await ownerBotManager.updateBotBanner(
            String(req.params.botId || ''),
            req.file.buffer,
            req.file.mimetype || 'image/png'
        );
        return res.json({ bot: enrichAssignedBotPublic(bot) });
    } catch (error) {
        console.error('Error actualizando banner del bot:', error);
        return ownerBotError(res, error, 'No se pudo actualizar el banner');
    }
});

app.get('/api/admin/bots/:botId/guilds', requireOwner, async (req, res) => {
    try {
        const guilds = await ownerBotManager.listBotGuilds(String(req.params.botId || ''));
        return res.json({ guilds });
    } catch (error) {
        console.error('Error listando guilds del bot:', error);
        return ownerBotError(res, error, 'No se pudieron listar servidores');
    }
});

app.get('/api/admin/bots/:botId/guilds/:guildId/channels', requireOwner, async (req, res) => {
    try {
        const channels = await ownerBotManager.listBotGuildChannels(
            String(req.params.botId || ''),
            String(req.params.guildId || '')
        );
        return res.json({ channels });
    } catch (error) {
        const isNotFound = error?.statusCode === 404;
        if (isNotFound) {
            console.warn('Canales del bot: servidor no encontrado', { botId: req.params.botId, guildId: req.params.guildId });
        } else {
            console.error('Error listando canales del bot:', error);
        }
        return ownerBotError(res, error, 'No se pudieron listar canales');
    }
});

app.get('/api/admin/bots/:botId/chat', requireOwner, async (req, res) => {
    try {
        const { guildId, channelId, limit, before } = req.query || {};
        if (!guildId || !channelId) {
            return res.status(400).json({ error: 'Faltan servidor o canal' });
        }
        const data = await ownerBotManager.fetchBotChatMessages(String(req.params.botId || ''), {
            guildId: String(guildId),
            channelId: String(channelId),
            limit,
            before: before ? String(before) : undefined
        });
        return res.json(data);
    } catch (error) {
        const isNotFound = error?.statusCode === 404;
        if (isNotFound) {
            console.warn('Chat del bot: servidor/canal no encontrado', { botId: req.params.botId, guildId, channelId });
        } else {
            console.error('Error leyendo chat del bot:', error);
        }
        return ownerBotError(res, error, 'No se pudo leer el chat');
    }
});

app.post('/api/admin/bots/:botId/chat', requireOwner, async (req, res) => {
    try {
        const { guildId, channelId, content } = req.body || {};
        if (!guildId || !channelId) {
            return res.status(400).json({ error: 'Faltan servidor o canal' });
        }
        const ownerTag = req.session.user?.global_name
            || req.session.user?.username
            || 'Propietario';
        const message = await ownerBotManager.sendBotChatMessage(String(req.params.botId || ''), {
            guildId: String(guildId),
            channelId: String(channelId),
            content,
            ownerTag
        });
        return res.json({ message });
    } catch (error) {
        console.error('Error enviando mensaje del bot:', error);
        return ownerBotError(res, error, 'No se pudo enviar el mensaje');
    }
});

// ─── Control del bot principal por servidor ─────────────────────────
// El propietario puede desactivar por servidor: comandos, recolección
// de datos y visibilidad del servidor en el panel web.

app.get('/api/admin/main-bot/guild-control', requireOwner, async (req, res) => {
    try {
        const client = getBotClient();
        const controls = mainBotGuildControl.listControls();
        const guilds = (client?.guilds?.cache?.size ? Array.from(client.guilds.cache.values()) : [])
            .map((guild) => {
                const control = controls[String(guild.id)] || mainBotGuildControl.DEFAULT_CONTROL;
                return {
                    guildId: String(guild.id),
                    name: String(guild.name || 'Servidor sin nombre').slice(0, 120),
                    memberCount: guild.memberCount ?? null,
                    iconUrl: typeof guild.iconURL === 'function'
                        ? (guild.iconURL({ dynamic: true, size: 128 }) || null)
                        : null,
                    commandsDisabled: control.commandsDisabled === true,
                    dataCollectionDisabled: control.dataCollectionDisabled === true,
                    hiddenFromPanel: control.hiddenFromPanel === true,
                    updatedAt: control.updatedAt || null,
                    updatedBy: control.updatedBy || null
                };
            })
            .sort((a, b) => String(a.name).localeCompare(String(b.name)));

        res.setHeader('Cache-Control', 'no-store');
        return res.json({ guilds, total: guilds.length });
    } catch (error) {
        console.error('Error obteniendo control del bot principal:', error);
        return res.status(500).json({ error: 'No se pudo obtener el control del bot principal' });
    }
});

async function applyGuildCommandsOnDiscord(client, guildId, commandsDisabled) {
    if (!client?.user?.id) {
        return { applied: false, reason: 'Bot principal no disponible' };
    }
    const guild = client?.guilds?.cache?.get(String(guildId));
    if (!guild) {
        return { applied: false, reason: 'El bot no está en ese servidor' };
    }
    try {
        const { REST, Routes } = require('discord.js');
        const { registerGuildCommands } = require('../src/utils/slash-command-register');
        const {
            collectCommandPayloadsFromClient,
            resolveSlashPayloadsForRegister
        } = require('../src/utils/slash-command-limit');
        const token = String(process.env.DISCORD_TOKEN || '').trim();
        if (!token) {
            return { applied: false, reason: 'Falta DISCORD_TOKEN' };
        }

        const rest = new REST({
            version: '10',
            timeout: Math.max(10_000, Number.parseInt(process.env.DISCORD_REST_TIMEOUT_MS || '20000', 10) || 20_000),
            retries: Math.max(0, Number.parseInt(process.env.DISCORD_REST_RETRIES || '3', 10) || 3)
        }).setToken(token);
        const appId = String(client.user.id);

        if (commandsDisabled) {
            await rest.put(Routes.applicationGuildCommands(appId, guildId), { body: [] });
            return { applied: true, action: 'clear', total: 0 };
        }

        // Mismo camino que el arranque: tope 100. Si el guild ya está lleno con
        // comandos viejos, un POST incremental falla; por eso se hace PUT (reemplazo).
        const payloads = resolveSlashPayloadsForRegister(collectCommandPayloadsFromClient(client));
        await rest.put(Routes.applicationGuildCommands(appId, String(guildId)), { body: payloads });
        const listed = await rest.get(Routes.applicationGuildCommands(appId, String(guildId)));
        const total = Array.isArray(listed) ? listed.length : 0;
        const ok = total >= payloads.length;
        return {
            applied: ok,
            action: 'restore',
            total,
            expected: payloads.length,
            mode: 'bulk-put',
            reason: ok ? null : `Registro incompleto: ${total}/${payloads.length}`
        };
    } catch (error) {
        console.error(`⚠️ No se pudo aplicar slash en Discord (guild ${guildId}):`, error?.message || error);
        return { applied: false, reason: error?.message || String(error) };
    }
}

app.put('/api/admin/main-bot/guild-control/:guildId', requireOwner, async (req, res) => {
    try {
        const guildId = String(req.params.guildId || '').trim();
        if (!guildId) return res.status(400).json({ error: 'Falta guildId' });

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const patch = {};
        if (body.commandsDisabled === true || body.commandsDisabled === false) {
            patch.commandsDisabled = body.commandsDisabled === true;
        }
        if (body.dataCollectionDisabled === true || body.dataCollectionDisabled === false) {
            patch.dataCollectionDisabled = body.dataCollectionDisabled === true;
        }
        if (body.hiddenFromPanel === true || body.hiddenFromPanel === false) {
            patch.hiddenFromPanel = body.hiddenFromPanel === true;
        }
        if (body.disabled === true || body.disabled === false) {
            const disabled = body.disabled === true;
            patch.commandsDisabled = disabled;
            patch.dataCollectionDisabled = disabled;
            patch.hiddenFromPanel = disabled;
        }

        const updatedBy = String(
            req.session?.user?.global_name
            || req.session?.user?.username
            || req.session?.user?.id
            || ''
        ).trim();

        const before = mainBotGuildControl.getControl(guildId);
        const control = mainBotGuildControl.setControl(guildId, patch, updatedBy);
        invalidateGuildsApiCache();

        let applied = null;
        if ('commandsDisabled' in patch && patch.commandsDisabled !== before.commandsDisabled) {
            applied = await applyGuildCommandsOnDiscord(getBotClient(req), guildId, patch.commandsDisabled);
        }

        return res.json({ ok: true, guildId, control, applied });
    } catch (error) {
        console.error('Error actualizando control del bot principal:', error);
        return res.status(500).json({ error: 'No se pudo actualizar el control del bot principal' });
    }
});

app.get('/api/guilds', requireAuth, async (req, res) => {
    try {
        const forceRefresh = String(req.query?.refresh || '') === '1';
        const botGuilds = await resolvePanelGuildsForUser(req, { force: forceRefresh });
        res.setHeader('Cache-Control', 'no-store');
        res.json(botGuilds);
    } catch (error) {
        console.error('❌ Error obteniendo servidores:', error);
        res.status(500).json({ error: 'Error al obtener servidores' });
    }
});

app.get('/api/guild/:guildId/channels', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        // Verificar que el usuario tenga permisos en el servidor
        if (!sessionGuildAllowsManagement(req.session.guilds, guildId)) {
            return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        }

        const sessionUserId = String(req.session?.user?.id || '').trim();
        const channels = await listSelectableGuildChannels(guild, sessionUserId);

        res.json(channels);
    } catch (error) {
        console.error('Error obteniendo canales:', error);
        res.status(500).json({ error: 'Error al obtener canales' });
    }
});

function applyWelcomeTemplate(text, member) {
    return applyGuildEmbedText(text, { guild: member?.guild, member });
}

function sessionUserAvatarUrl(user) {
    if (!user?.id) return 'https://cdn.discordapp.com/embed/avatars/0.png';
    if (user.avatar) {
        const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png';
        return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
    }
    const mod = Number((BigInt(user.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${mod}.png`;
}

function previewWelcomeMemberStub(guild, sessionUser) {
    const uname = sessionUser?.username || 'Usuario';
    return {
        id: String(sessionUser?.id || '0'),
        displayName: uname,
        user: { id: sessionUser?.id, username: uname },
        guild: { name: guild?.name || 'Servidor', memberCount: guild?.memberCount ?? 1 }
    };
}

function buildDefaultGreetingConfig(mode, fallbackChannel = '') {
    if (mode === 'goodbye') {
        return {
            enabled: Boolean(fallbackChannel),
            channelId: fallbackChannel || '',
            mentionUser: false,
            title: 'Hasta pronto',
            message: '{username} ha salido de **{server}**. Ahora somos {memberCount} miembros.',
            color: 'ff5f9e',
            footer: 'EyedBot Goodbye System',
            imageUrl: '',
            thumbnailMode: 'avatar',
            thumbnailUrl: '',
            dmEnabled: false,
            dmMessage: ''
        };
    }

    return {
        enabled: Boolean(fallbackChannel),
        channelId: fallbackChannel || '',
        mentionUser: false,
        title: '¡Bienvenido!',
        message: '¡Hola {user}! Bienvenido a **{server}**. Eres el miembro #{memberCount}.',
        color: '7c4dff',
        footer: 'EyedBot Welcome System',
        imageUrl: '',
        thumbnailMode: 'avatar',
        thumbnailUrl: '',
        dmEnabled: false,
        dmMessage: 'Bienvenido a {server}, {username}.',
        welcomeStyle: 'embed',
        cardAccentColor: '4ade80',
        cardTitleColor: 'ffffff',
        cardNameColor: 'f8fafc',
        cardSubtitleColor: 'e2e8f0',
        cardNameTemplate: '{username}',
        cardOverlayText: '',
        cardOverlayColor: 'ffffff',
        cardFontKey: 'system',
        cardLayout: getWelcomeCardUtils().mergeCardLayout(null)
    };
}

function sanitizeHexColor6(val, fallback) {
    const h = String(val || '').replace('#', '').trim().slice(0, 6);
    return /^[0-9a-fA-F]{6}$/.test(h) ? h.toLowerCase() : fallback;
}

function coerceWelcomeStyleForPanel(config) {
    if (!config || WELCOME_CARD_STYLE_ENABLED) return config;
    if (config.welcomeStyle === 'card') config.welcomeStyle = 'embed';
    return config;
}

function normalizeGreetingConfigInput(body = {}, mode, userId, existing = null) {
    const fallback = mode === 'goodbye'
        ? { title: 'Hasta pronto', message: '{username} ha salido de **{server}**.' }
        : { title: '¡Bienvenido!', message: '¡Hola {user}! Bienvenido a **{server}**.' };

    const rawImage = String(body.imageUrl ?? '').trim();
    let imageUrl = canonicalWelcomeMediaUrl(body.imageUrl);
    if (!imageUrl && existing?.imageUrl) {
        const keepExisting = !rawImage || /^(blob:|data:)/i.test(rawImage);
        if (keepExisting) imageUrl = canonicalWelcomeMediaUrl(existing.imageUrl);
    }

    const rawThumb = String(body.thumbnailUrl ?? '').trim();
    let thumbnailUrl = canonicalWelcomeMediaUrl(body.thumbnailUrl);
    if (!thumbnailUrl && existing?.thumbnailUrl) {
        const keepExisting = !rawThumb || /^(blob:|data:)/i.test(rawThumb);
        if (keepExisting) thumbnailUrl = canonicalWelcomeMediaUrl(existing.thumbnailUrl);
    }

    const base = {
        enabled: body.enabled !== false,
        channelId: String(body.channelId || ''),
        mentionUser: body.mentionUser === true,
        title: String(body.title || fallback.title).slice(0, 256),
        message: String(body.message || fallback.message).slice(0, 2000),
        color: String(body.color || (mode === 'goodbye' ? 'ff5f9e' : '7c4dff')).replace('#', '').slice(0, 6),
        footer: String(body.footer || '').slice(0, 300),
        imageUrl: imageUrl.slice(0, 1000),
        thumbnailMode: ['none', 'avatar', 'url'].includes(String(body.thumbnailMode || 'avatar')) ? String(body.thumbnailMode) : 'avatar',
        thumbnailUrl: thumbnailUrl.slice(0, 1000),
        dmEnabled: body.dmEnabled === true,
        dmMessage: String(body.dmMessage || '').slice(0, 1000),
        updatedAt: new Date().toISOString(),
        updatedBy: userId || 'unknown'
    };

    if (mode === 'welcome') {
        base.welcomeStyle = WELCOME_CARD_STYLE_ENABLED && body.welcomeStyle === 'card' ? 'card' : 'embed';
        base.cardAccentColor = sanitizeHexColor6(body.cardAccentColor, '4ade80');
        base.cardTitleColor = sanitizeHexColor6(body.cardTitleColor, 'ffffff');
        base.cardNameColor = sanitizeHexColor6(body.cardNameColor, 'f8fafc');
        base.cardSubtitleColor = sanitizeHexColor6(body.cardSubtitleColor, 'e2e8f0');
        base.cardNameTemplate = String(body.cardNameTemplate != null ? body.cardNameTemplate : '{username}').trim().slice(0, 120) || '{username}';
        base.cardOverlayText = String(body.cardOverlayText || '').slice(0, 200);
        base.cardOverlayColor = sanitizeHexColor6(body.cardOverlayColor, 'ffffff');
        base.cardFontKey = ['system', 'serif', 'mono', 'rounded', 'elegant', 'impact', 'trebuchet'].includes(String(body.cardFontKey || '').toLowerCase())
            ? String(body.cardFontKey).toLowerCase()
            : 'system';
        base.cardLayout = getWelcomeCardUtils().mergeCardLayout(body.cardLayout);
    }

    return base;
}

function normalizeVerifyEmojiInput(rawEmoji = '✅') {
    const raw = String(rawEmoji || '✅').trim();
    const custom = raw.match(/^<a?:\w+:(\d+)>$/);
    if (custom?.[1]) {
        return { reactValue: custom[1], stored: custom[1], display: raw };
    }
    return { reactValue: raw, stored: raw, display: raw };
}

async function buildVerifyEmbedFromConfig(cfg, guild) {
    const embed = new EmbedBuilder()
        .setColor((cfg.color || '7c4dff').replace('#', ''))
        .setTitle(applyGuildEmbedText(cfg.title || 'Verify', { guild }))
        .setDescription(applyGuildEmbedText(cfg.message || '¡Reacciona para verificarte!', { guild }));
    if (cfg.footer) embed.setFooter({ text: applyGuildEmbedText(cfg.footer, { guild }) });
    const files = [];
    if (cfg.imageUrl) {
        await applyWelcomeMediaToEmbed(embed, cfg.imageUrl, files, guild, 'image');
    }
    return { embed, files };
}

async function buildVerifyPanelPayload(guildId, cfg, guild) {
    const { embed, files } = await buildVerifyEmbedFromConfig(cfg, guild);
    const components = buildVerifyComponents(guildId, cfg);
    return { embed, files, components };
}

async function buildTicketPanelPayload(guildId, cfg, guild) {
    const embed = new EmbedBuilder()
        .setColor((cfg.color || '7c4dff').replace('#', ''))
        .setTitle(applyGuildEmbedText(cfg.title || 'Soporte', { guild }))
        .setDescription(applyGuildEmbedText(cfg.message || 'Presiona el boton para abrir un ticket y explica el motivo de tu solicitud.', { guild }));
    if (cfg.footer) embed.setFooter({ text: applyGuildEmbedText(cfg.footer, { guild }) });
    const files = [];
    const imageUrl = canonicalPanelMediaUrl(cfg.imageUrl || cfg.image_url || '');
    if (imageUrl) {
        await applyWelcomeMediaToEmbed(embed, imageUrl, files, guild, 'image');
    }
    const openTicketBtn = new ButtonBuilder()
        .setCustomId(ticketButtonCustomIdForGuild(guildId))
        .setStyle(ButtonStyle.Primary)
        .setLabel(applyGuildEmbedText(cfg.buttonLabel || 'Solicitar ticket', { guild }));
    const components = [new ActionRowBuilder().addComponents(openTicketBtn)];
    return { embed, files, components };
}

async function syncVerifyPanelReaction(message, cfg) {
    const emojiData = normalizeVerifyEmojiInput(cfg.emoji || '✅');
    const botId = message.client.user.id;
    const targetId = emojiData.reactValue;

    for (const reaction of message.reactions.cache.values()) {
        const users = await reaction.users.fetch().catch(() => null);
        if (!users || !users.has(botId)) continue;

        const isTarget =
            (reaction.emoji.id && reaction.emoji.id === targetId) ||
            (!reaction.emoji.id && reaction.emoji.name === targetId);

        if (!isTarget) {
            await reaction.users.remove(botId).catch(() => null);
        }
    }

    let targetReact = message.reactions.cache.find((r) => {
        if (r.emoji.id) return r.emoji.id === targetId;
        return r.emoji.name === targetId;
    });
    if (!targetReact) {
        await message.react(emojiData.reactValue).catch(() => null);
        return;
    }
    const targetUsers = await targetReact.users.fetch().catch(() => null);
    if (!targetUsers?.has(botId)) {
        await message.react(emojiData.reactValue).catch(() => null);
    }
}

async function refreshVerifyPanelMessage(guildId, updatedByUserId) {
    if (!getBotClient()) {
        const e = new Error('Bot no disponible');
        e.statusCode = 500;
        throw e;
    }
    const guild = getBotClient().guilds.cache.get(guildId) || await getBotClient().guilds.fetch(guildId).catch(() => null);
    if (!guild) {
        const e = new Error('Servidor no encontrado');
        e.statusCode = 404;
        throw e;
    }

    const cfg = await verifyStore.getVerifyConfig(guildId);
    if (!cfg?.messageId || !cfg?.channelId) {
        const e = new Error('No hay embed publicado para actualizar. Usa Â«Publicar embedÂ» primero.');
        e.statusCode = 400;
        throw e;
    }

    const channel = guild.channels.cache.get(cfg.channelId) || await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        const e = new Error('Canal de verificación no encontrado o no es de texto');
        e.statusCode = 404;
        throw e;
    }

    const message = await channel.messages.fetch(cfg.messageId).catch(() => null);
    if (!message) {
        const e = new Error('Mensaje no encontrado (pudo borrarse). Vuelve a publicar el embed.');
        e.statusCode = 404;
        throw e;
    }
    if (message.author.id !== getBotClient().user.id) {
        const e = new Error('Ese mensaje no fue enviado por el bot; no se puede editar desde el panel.');
        e.statusCode = 400;
        throw e;
    }

    const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
    if (!me) {
        const e = new Error('No pude obtener los permisos del bot en el servidor');
        e.statusCode = 500;
        throw e;
    }
    if (!channel.permissionsFor(me)?.has(['SendMessages', 'EmbedLinks', 'AddReactions'])) {
        const e = new Error('Faltan permisos: Enviar mensajes, Insertar enlaces o Añadir reacciones');
        e.statusCode = 403;
        throw e;
    }

    const { embed, files, components } = await buildVerifyPanelPayload(guildId, cfg, guild);
    await message.edit({
        embeds: [embed],
        files: files.length ? files : [],
        components: components.length ? components : []
    });

    if (usesReactionVerification(cfg)) {
        await syncVerifyPanelReaction(message, cfg);
    }

    const emojiData = normalizeVerifyEmojiInput(cfg.emoji || '✅');
    const updatedCfg = {
        ...cfg,
        emoji: emojiData.stored,
        emojiDisplay: emojiData.display,
        updatedAt: new Date().toISOString(),
        updatedBy: updatedByUserId || 'unknown'
    };
    await verifyStore.setVerifyConfig(guildId, updatedCfg);
    return { messageId: message.id, channelId: channel.id, config: updatedCfg };
}

async function refreshTicketPanelMessage(guildId, updatedByUserId) {
    if (!getBotClient()) {
        const e = new Error('Bot no disponible');
        e.statusCode = 500;
        throw e;
    }
    const guild = getBotClient().guilds.cache.get(guildId) || await getBotClient().guilds.fetch(guildId).catch(() => null);
    if (!guild) {
        const e = new Error('Servidor no encontrado');
        e.statusCode = 404;
        throw e;
    }

    const cfg = await ticketStore.getTicketConfig(guildId);
    if (!cfg?.messageId || !cfg?.panelChannelId) {
        const e = new Error('No hay panel publicado para actualizar. Usa «Publicar panel» primero.');
        e.statusCode = 400;
        throw e;
    }

    const channel = guild.channels.cache.get(cfg.panelChannelId) || await guild.channels.fetch(cfg.panelChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        const e = new Error('Canal del panel no encontrado o no es de texto');
        e.statusCode = 404;
        throw e;
    }

    const message = await channel.messages.fetch(cfg.messageId).catch(() => null);
    if (!message) {
        const e = new Error('Mensaje no encontrado (pudo borrarse). Vuelve a publicar el panel.');
        e.statusCode = 404;
        throw e;
    }
    if (message.author.id !== getBotClient().user.id) {
        const e = new Error('Ese mensaje no fue enviado por el bot; no se puede editar desde el panel.');
        e.statusCode = 400;
        throw e;
    }

    const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
    if (!me) {
        const e = new Error('No pude obtener los permisos del bot en el servidor');
        e.statusCode = 500;
        throw e;
    }
    if (!channel.permissionsFor(me)?.has(['SendMessages', 'EmbedLinks'])) {
        const e = new Error('Faltan permisos: Enviar mensajes o Insertar enlaces');
        e.statusCode = 403;
        throw e;
    }

    const { embed, files, components } = await buildTicketPanelPayload(guildId, cfg, guild);
    await message.edit({
        embeds: [embed],
        files: files.length ? files : [],
        components
    });

    const updatedCfg = {
        ...cfg,
        updatedAt: new Date().toISOString(),
        updatedBy: updatedByUserId || 'unknown'
    };
    await ticketStore.setTicketConfig(guildId, updatedCfg);
    return { messageId: message.id, channelId: channel.id, config: updatedCfg };
}

function sanitizeVerifyConfigForPanel(cfg = {}) {
    const next = { ...cfg };
    const imageUrl = canonicalPanelMediaUrl(cfg.imageUrl || cfg.image_url || '');
    next.imageUrl = imageUrl;
    next.image_url = imageUrl;
    return next;
}

app.get('/api/guild/:guildId/verify-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const cfg = await verifyStore.getVerifyConfig(guildId);
        if (!cfg) {
            return res.json({
                enabled: false,
                channelId: '',
                roleId: '',
                newMemberRoleId: '',
                emoji: '✅',
                title: 'Verify',
                message: '¡Reacciona a este mensaje para ver los demás canales!',
                color: '7c4dff',
                footer: '',
                imageUrl: '',
                removeRoleOnUnreact: false,
                reassignRoleOnUnreact: true,
                messageId: '',
                verificationMode: 'both',
                restrictedChannelIds: [],
                minAccountAgeDays: 0,
                requireNewMemberRole: true,
                lockdownUnverified: true,
                hideVerifyFromVerified: true,
                logChannelId: '',
                buttonLabel: 'Verificarme'
            });
        }

        const sanitized = sanitizeVerifyConfigForPanel(cfg);
        const previousImage = String(cfg.imageUrl || cfg.image_url || '').trim();
        if (sanitized.imageUrl !== previousImage) {
            await verifyStore.setVerifyConfig(guildId, { ...cfg, ...sanitized }).catch(() => null);
        }

        return res.json(sanitized);
    } catch (error) {
        console.error('Error obteniendo verify config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de verificación' });
    }
});

app.post('/api/guild/:guildId/verify-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        const existing = (await verifyStore.getVerifyConfig(guildId)) || {};
        const verificationModeRaw = String(body.verificationMode || existing.verificationMode || 'both').toLowerCase();
        const verificationMode = ['reaction', 'button', 'both'].includes(verificationModeRaw)
            ? verificationModeRaw
            : 'both';
        const restrictedChannelIds = Array.isArray(body.restrictedChannelIds)
            ? body.restrictedChannelIds.map((id) => String(id || '').trim()).filter(Boolean)
            : Array.isArray(existing.restrictedChannelIds)
                ? existing.restrictedChannelIds
                : [];
        const minAccountAgeDays = Math.max(
            0,
            Math.min(
                365,
                Number.parseInt(String(body.minAccountAgeDays ?? existing.minAccountAgeDays ?? 0), 10) || 0
            )
        );

        const config = {
            ...existing,
            enabled: body.enabled === true,
            channelId: String(body.channelId || existing.channelId || '').trim(),
            roleId: String(body.roleId || existing.roleId || '').trim(),
            newMemberRoleId: String(body.newMemberRoleId || existing.newMemberRoleId || '').trim(),
            emoji: String(body.emoji || existing.emoji || '✅').trim().slice(0, 80),
            title: String(body.title || existing.title || 'Verify').slice(0, 256),
            message: String(
                body.message
                || body.description
                || existing.message
                || '¡Reacciona a este mensaje para ver los demás canales!'
            ).slice(0, 2000),
            color: String(body.color || existing.color || '7c4dff').replace('#', '').slice(0, 6),
            footer: String(body.footer ?? existing.footer ?? '').slice(0, 300),
            imageUrl: canonicalPanelMediaUrl(body.imageUrl !== undefined || body.image_url !== undefined
                ? (body.imageUrl || body.image_url || '')
                : (existing.imageUrl || existing.image_url || '')),
            removeRoleOnUnreact: body.removeRoleOnUnreact === true,
            reassignRoleOnUnreact: body.reassignRoleOnUnreact !== false,
            messageId: String(body.messageId || existing.messageId || '').trim(),
            verificationMode,
            restrictedChannelIds,
            minAccountAgeDays,
            requireNewMemberRole: body.requireNewMemberRole !== false,
            lockdownUnverified: body.lockdownUnverified !== false,
            hideVerifyFromVerified: body.hideVerifyFromVerified !== false,
            logChannelId: String(body.logChannelId || existing.logChannelId || '').trim(),
            buttonLabel: String(body.buttonLabel || existing.buttonLabel || 'Verificarme').slice(0, 80),
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };

        await verifyStore.setVerifyConfig(guildId, config);
        res.json({ success: true, config: sanitizeVerifyConfigForPanel(config) });
    } catch (error) {
        console.error('Error guardando verify config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de verificación' });
    }
});

app.post('/api/guild/:guildId/verify-sync-permissions', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId) || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const cfg = await verifyStore.getVerifyConfig(guildId);
        if (!cfg?.newMemberRoleId) {
            return res.status(400).json({ error: 'Configura el rol inicial de nuevo miembro antes de sincronizar permisos.' });
        }

        const body = req.body || {};
        if (Array.isArray(body.restrictedChannelIds)) {
            cfg.restrictedChannelIds = body.restrictedChannelIds
                .map((id) => String(id || '').trim())
                .filter(Boolean);
        }
        if (body.lockdownUnverified !== undefined) {
            cfg.lockdownUnverified = body.lockdownUnverified !== false;
        }
        if (body.hideVerifyFromVerified !== undefined) {
            cfg.hideVerifyFromVerified = body.hideVerifyFromVerified !== false;
        }
        if (typeof body.channelId === 'string' && body.channelId.trim()) {
            cfg.channelId = body.channelId.trim();
        }

        const result = await syncRestrictedRolePermissions(guild, cfg);
        if (!result.ok) {
            return res.status(400).json({ error: result.error || 'No se pudieron sincronizar permisos.' });
        }

        const updatedCfg = {
            ...cfg,
            channelId: result.channelId || cfg.channelId,
            restrictedChannelIds: result.channelIds,
            lockdownUnverified: cfg.lockdownUnverified !== false,
            hideVerifyFromVerified: cfg.hideVerifyFromVerified !== false,
            permissionsSyncedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        await verifyStore.setVerifyConfig(guildId, updatedCfg);

        res.json({
            success: true,
            synced: result.synced,
            denied: result.denied || 0,
            createdChannelId: result.createdChannelId || null,
            lockdown: result.lockdown !== false,
            errors: result.errors,
            channelIds: result.channelIds,
            config: sanitizeVerifyConfigForPanel(updatedCfg)
        });
    } catch (error) {
        console.error('Error sincronizando permisos de verificación:', error);
        res.status(500).json({ error: 'Error al sincronizar permisos del rol sin verificar' });
    }
});

app.post('/api/guild/:guildId/verify-publish', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const cfg = await verifyStore.getVerifyConfig(guildId);
        if (!cfg?.channelId || !cfg?.roleId) {
            return res.status(400).json({ error: 'Configura canal y rol antes de publicar' });
        }

        const channel = guild.channels.cache.get(cfg.channelId) || await guild.channels.fetch(cfg.channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return res.status(404).json({ error: 'Canal de verificación no encontrado o no es de texto' });
        }

        const role = guild.roles.cache.get(cfg.roleId) || await guild.roles.fetch(cfg.roleId).catch(() => null);
        if (!role) return res.status(404).json({ error: 'Rol de verificación no encontrado' });
        const newMemberRoleId = String(cfg.newMemberRoleId || '').trim();
        const newMemberRole = newMemberRoleId && newMemberRoleId !== role.id
            ? guild.roles.cache.get(newMemberRoleId) || await guild.roles.fetch(newMemberRoleId).catch(() => null)
            : null;
        if (newMemberRoleId && newMemberRoleId !== role.id && !newMemberRole) {
            return res.status(404).json({ error: 'Rol inicial de nuevo miembro no encontrado' });
        }

        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me) return res.status(500).json({ error: 'No pude obtener los permisos del bot en el servidor' });

        if (!channel.permissionsFor(me)?.has(['SendMessages', 'EmbedLinks', 'AddReactions'])) {
            return res.status(403).json({ error: 'Faltan permisos: Enviar mensajes, Insertar enlaces o Añadir reacciones' });
        }

        if (!me.permissions.has('ManageRoles') || me.roles.highest.position <= role.position) {
            return res.status(403).json({ error: 'El bot no puede administrar ese rol (revisa jerarquía y permiso Gestionar roles)' });
        }
        if (newMemberRole && (!me.permissions.has('ManageRoles') || me.roles.highest.position <= newMemberRole.position)) {
            return res.status(403).json({ error: 'El bot no puede administrar el rol inicial de nuevo miembro (revisa jerarquía y permiso Gestionar roles)' });
        }

        const { embed, files, components } = await buildVerifyPanelPayload(guildId, cfg, guild);

        const posted = await channel.send({
            embeds: [embed],
            files,
            components: components.length ? components : []
        });

        const emojiData = normalizeVerifyEmojiInput(cfg.emoji || '✅');
        if (usesReactionVerification(cfg)) {
            await posted.react(emojiData.reactValue).catch(() => null);
        }

        const updatedCfg = {
            ...cfg,
            enabled: true,
            emoji: emojiData.stored,
            emojiDisplay: emojiData.display,
            messageId: posted.id,
            channelId: channel.id,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };

        await verifyStore.setVerifyConfig(guildId, updatedCfg);

        res.json({ success: true, config: updatedCfg, messageId: posted.id, channelId: channel.id });
    } catch (error) {
        console.error('Error publicando verify embed:', error);
        res.status(500).json({ error: 'Error al publicar el embed de verificación' });
    }
});

app.post('/api/guild/:guildId/verify-embed-update', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const result = await refreshVerifyPanelMessage(guildId, req.session.user?.id);
        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error actualizando verify embed:', error);
        const code = Number(error.statusCode);
        const status = code >= 400 && code < 600 ? code : 500;
        res.status(status).json({ error: error.message || 'Error al actualizar el embed de verificación' });
    }
});


app.get('/api/guild/:guildId/events-giveaways-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const config = await eventsGiveawaysStore.getConfig(guildId);
        res.json(config);
    } catch (error) {
        console.error('Error obteniendo events-giveaways config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de eventos y sorteos' });
    }
});

app.post('/api/guild/:guildId/events-giveaways-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const body = req.body || {};
        const config = await eventsGiveawaysStore.setConfig(guildId, {
            enabled: body.enabled !== false,
            defaultChannelId: String(body.defaultChannelId || '').trim(),
            color: String(body.color || 'a78bfa').replace('#', '').slice(0, 6),
            managerRoleIds: Array.isArray(body.managerRoleIds) ? body.managerRoleIds : [],
            reminderMinutesBefore: body.reminderMinutesBefore
        }, req.session.user?.id || 'panel');
        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando events-giveaways config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de eventos y sorteos' });
    }
});

app.get('/api/guild/:guildId/giveaways', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const status = String(req.query?.status || '').trim() || null;
        const giveaways = await eventsGiveawaysStore.listGiveaways(guildId, status || undefined);
        res.json({ giveaways });
    } catch (error) {
        console.error('Error listando sorteos:', error);
        res.status(500).json({ error: 'Error al listar sorteos' });
    }
});

app.post('/api/guild/:guildId/giveaways/create', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId) || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const body = req.body || {};
        const cfg = await eventsGiveawaysStore.getConfig(guildId);
        const giveaway = await giveawayService.createGiveaway(getBotClient(), guild, {
            title: String(body.title || 'Sorteo').slice(0, 256),
            prize: String(body.prize || 'Premio').slice(0, 500),
            description: String(body.description || '').slice(0, 2000),
            durationMinutes: body.durationMinutes,
            winnersCount: body.winnersCount,
            channelId: String(body.channelId || cfg.defaultChannelId || '').trim(),
            hostId: req.session.user?.id || 'panel',
            requiredRoleId: String(body.requiredRoleId || '').trim(),
            color: cfg.color
        });

        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error creando sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al crear sorteo' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/end', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const giveaway = await giveawayService.endGiveaway(getBotClient(), guildId, giveawayId, {
            hostId: req.session.user?.id || 'panel'
        });
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error finalizando sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al finalizar sorteo' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/reroll', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const giveaway = await giveawayService.endGiveaway(getBotClient(), guildId, giveawayId, {
            reroll: true,
            hostId: req.session.user?.id || 'panel'
        });
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error en reroll de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al reroll del sorteo' });
    }
});

function discordAvatarProxyPath(userId, avatarHash = '') {
    const id = String(userId || '').trim();
    if (!id) return '';
    const hash = String(avatarHash || '').trim();
    const qs = hash ? `?hash=${encodeURIComponent(hash)}` : '';
    return `/api/media/discord-avatar/${encodeURIComponent(id)}${qs}`;
}

async function buildGiveawayWheelPayload(guildId, giveaway) {
    const client = getBotClient();
    const guild = client?.guilds?.cache?.get(guildId)
        || (client ? await client.guilds.fetch(guildId).catch(() => null) : null);
    const entryIds = Array.isArray(giveaway?.entries) ? giveaway.entries.map(String) : [];
    const entries = [];
    for (const userId of entryIds) {
        const profile = guild
            ? await resolveGuildMemberProfile(guild, userId)
            : { id: userId, tag: userId, username: userId, avatar: null };
        // Misma origen: evita que Edge/Tracking Prevention bloquee cdn.discordapp.com en <image> SVG.
        const avatar = discordAvatarProxyPath(userId) || profile.avatar || null;
        entries.push({
            id: userId,
            name: profile.tag || profile.username || userId,
            username: profile.username || profile.tag || userId,
            avatar,
            avatarUrl: avatar
        });
    }
    return {
        total: entries.length,
        entries,
        roster: entries,
        winners: Array.isArray(giveaway?.winners) ? giveaway.winners.map(String) : [],
        requirements: {
            requiredRoleId: giveaway?.requiredRoleId || ''
        },
        imageUrl: giveaway?.imageUrl || ''
    };
}

app.get('/api/guild/:guildId/giveaways/:giveawayId/wheel', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        res.json(await buildGiveawayWheelPayload(guildId, giveaway));
    } catch (error) {
        console.error('Error obteniendo ruleta de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al obtener ruleta' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/wheel', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        if (getBotClient()) {
            await giveawayService.refreshGiveawayMessage(getBotClient(), giveaway).catch(() => null);
        }
        res.json({ success: true, wheel: await buildGiveawayWheelPayload(guildId, giveaway) });
    } catch (error) {
        console.error('Error publicando ruleta de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al publicar ruleta' });
    }
});

app.delete('/api/guild/:guildId/giveaways/:giveawayId/entries/:userId', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId, userId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        const uid = String(userId || '').trim();
        giveaway.entries = (giveaway.entries || []).filter((id) => String(id) !== uid);
        await eventsGiveawaysStore.saveGiveaway(guildId, giveaway);
        if (getBotClient()) {
            await giveawayService.refreshGiveawayMessage(getBotClient(), giveaway).catch(() => null);
        }
        res.json({
            success: true,
            wheel: await buildGiveawayWheelPayload(guildId, giveaway)
        });
    } catch (error) {
        console.error('Error eliminando participante de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al eliminar participante' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/announce', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });
        const giveaway = await giveawayService.endGiveaway(getBotClient(), guildId, giveawayId, {
            reroll: req.body?.reroll === true,
            hostId: req.session.user?.id || 'panel'
        });
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error anunciando sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al anunciar sorteo' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/test-spin', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        const winners = giveawayService.pickWinners(
            giveaway.entries || [],
            giveaway.winnersCount || 1
        );
        const wheel = await buildGiveawayWheelPayload(guildId, { ...giveaway, winners });
        res.json({ success: true, winners, wheel });
    } catch (error) {
        console.error('Error en test-spin de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al simular ruleta' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId/expire-claim', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        giveaway.claimExpiredAt = new Date().toISOString();
        giveaway.claimExpiredBy = req.session.user?.id || 'panel';
        if (req.body?.force === true || giveaway.status === 'ended') {
            giveaway.status = 'claim_expired';
        }
        await eventsGiveawaysStore.saveGiveaway(guildId, giveaway);
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error expirando claim de sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al expirar claim' });
    }
});

app.post('/api/guild/:guildId/giveaways/:giveawayId', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        const body = req.body || {};
        if (body.title != null) giveaway.title = String(body.title).slice(0, 256);
        if (body.prize != null) giveaway.prize = String(body.prize).slice(0, 500);
        if (body.description != null) giveaway.description = String(body.description).slice(0, 2000);
        if (body.requiredRoleId != null) giveaway.requiredRoleId = String(body.requiredRoleId || '').trim();
        if (body.winnersCount != null) {
            giveaway.winnersCount = Math.max(1, Math.min(20, Number.parseInt(body.winnersCount, 10) || 1));
        }
        if (body.imageUrl != null) giveaway.imageUrl = String(body.imageUrl || '').trim();
        giveaway.updatedAt = new Date().toISOString();
        await eventsGiveawaysStore.saveGiveaway(guildId, giveaway);
        if (getBotClient()) {
            await giveawayService.refreshGiveawayMessage(getBotClient(), giveaway).catch(() => null);
        }
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error actualizando sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al actualizar sorteo' });
    }
});

app.delete('/api/guild/:guildId/giveaways/:giveawayId', requireAuth, async (req, res) => {
    try {
        const { guildId, giveawayId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const giveaway = await eventsGiveawaysStore.getGiveaway(guildId, giveawayId);
        if (!giveaway) return res.status(404).json({ error: 'Sorteo no encontrado' });
        giveaway.status = 'cancelled';
        giveaway.cancelledAt = new Date().toISOString();
        await eventsGiveawaysStore.saveGiveaway(guildId, giveaway);

        if (!req.body?.keepMessage && getBotClient() && giveaway.channelId && giveaway.messageId) {
            const channel = await getBotClient().channels.fetch(giveaway.channelId).catch(() => null);
            const message = channel?.messages
                ? await channel.messages.fetch(giveaway.messageId).catch(() => null)
                : null;
            if (message) await message.delete().catch(() => null);
        }
        res.json({ success: true, giveaway });
    } catch (error) {
        console.error('Error eliminando sorteo:', error);
        res.status(500).json({ error: error.message || 'Error al eliminar sorteo' });
    }
});

app.post('/api/guild/:guildId/giveaways/image', requireAuth, upload.single('imageFile'), async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }
        const uploadsDir = path.join(__dirname, 'uploads', 'giveaways');
        fs.mkdirSync(uploadsDir, { recursive: true });
        const extension = extFromMimeOrName(file.mimetype, file.originalname);
        const fileName = `${guildId}_${Date.now()}_${sanitizeUploadName(path.parse(file.originalname || '').name)}${extension}`;
        fs.writeFileSync(path.join(uploadsDir, fileName), file.buffer);
        const mediaPath = `/uploads/giveaways/${fileName}`;
        const panelUrl = `${req.protocol}://${req.get('host')}${mediaPath}?t=${Date.now()}`;
        const publicUrl = buildPublicUploadUrl(req, mediaPath);
        res.json({ success: true, url: panelUrl, path: mediaPath, publicUrl, imageUrl: mediaPath });
    } catch (error) {
        console.error('Error subiendo imagen de sorteo:', error);
        res.status(500).json({ error: 'Error al subir imagen de sorteo' });
    }
});

app.delete('/api/guild/:guildId/giveaways/image', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const imageUrl = String(req.body?.imageUrl || '').trim();
        if (!imageUrl) return res.status(400).json({ error: 'Falta imageUrl' });
        const match = imageUrl.match(/\/uploads\/giveaways\/([^/?#]+)/i);
        if (match) {
            const filePath = path.join(__dirname, 'uploads', 'giveaways', match[1]);
            if (fs.existsSync(filePath) && match[1].startsWith(`${guildId}_`)) {
                fs.unlinkSync(filePath);
            }
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Error eliminando imagen de sorteo:', error);
        res.status(500).json({ error: 'Error al eliminar imagen de sorteo' });
    }
});

app.get('/api/guild/:guildId/server-events', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const events = await eventsGiveawaysStore.listServerEvents(guildId);
        res.json({ events });
    } catch (error) {
        console.error('Error listando eventos:', error);
        res.status(500).json({ error: 'Error al listar eventos' });
    }
});

app.post('/api/guild/:guildId/server-events/create', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId) || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const body = req.body || {};
        const cfg = await eventsGiveawaysStore.getConfig(guildId);
        const startAtRaw = String(body.startAt || '').trim();
        const startMs = Date.parse(startAtRaw);
        if (!startAtRaw || !Number.isFinite(startMs)) {
            return res.status(400).json({ error: 'Fecha de inicio inválida' });
        }

        let eventRow = await eventsGiveawaysStore.saveServerEvent(guildId, {
            title: String(body.title || 'Evento').slice(0, 256),
            description: String(body.description || '').slice(0, 2000),
            location: String(body.location || '').slice(0, 300),
            channelId: String(body.channelId || cfg.defaultChannelId || '').trim(),
            startAt: new Date(startMs).toISOString(),
            hostId: req.session.user?.id || 'panel',
            status: 'scheduled'
        });

        if (body.publish !== false) {
            eventRow = await giveawayService.publishServerEvent(getBotClient(), guild, eventRow);
        }

        res.json({ success: true, event: eventRow });
    } catch (error) {
        console.error('Error creando evento:', error);
        res.status(500).json({ error: error.message || 'Error al crear evento' });
    }
});

app.post('/api/guild/:guildId/server-events/:eventId/cancel', requireAuth, async (req, res) => {
    try {
        const { guildId, eventId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const eventRow = await eventsGiveawaysStore.getServerEvent(guildId, eventId);
        if (!eventRow) return res.status(404).json({ error: 'Evento no encontrado' });
        eventRow.status = 'cancelled';
        await eventsGiveawaysStore.saveServerEvent(guildId, eventRow);
        res.json({ success: true, event: eventRow });
    } catch (error) {
        console.error('Error cancelando evento:', error);
        res.status(500).json({ error: error.message || 'Error al cancelar evento' });
    }
});

app.get('/api/guild/:guildId/ticket-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const cfg = await ticketStore.getTicketConfig(guildId);
        if (!cfg) {
            return res.json({
                enabled: false,
                panelChannelId: '',
                requestChannelId: '',
                receiptHistoryChannelId: '',
                sendDmReceipt: true,
                sendDmPendingStatus: false,
                adminRoleIds: [],
                title: 'Soporte',
                message: 'Presiona el boton para abrir un ticket y explica el motivo de tu solicitud.',
                color: '7c4dff',
                footer: 'Sistema de Tickets',
                buttonLabel: 'Solicitar ticket',
                messageId: '',
                imageUrl: '',
                ticketCategories: [],
                commonProblems: [],
                supportAreas: [],
                minecraftServers: [],
                caseRoleMap: {},
                customFlow: require('../src/utils/ticket-flow').createDefaultTicketFlow()
            });
        }

        const { normalizeTicketFlow } = require('../src/utils/ticket-flow');
        res.json({
            ...cfg,
            receiptHistoryChannelId: String(cfg.receiptHistoryChannelId || '').trim(),
            sendDmReceipt: cfg.sendDmReceipt !== false,
            sendDmPendingStatus: cfg.sendDmPendingStatus === true,
            imageUrl: canonicalPanelMediaUrl(cfg.imageUrl || cfg.image_url || ''),
            ticketCategories: Array.isArray(cfg.ticketCategories) ? cfg.ticketCategories : [],
            commonProblems: Array.isArray(cfg.commonProblems) ? cfg.commonProblems : [],
            supportAreas: Array.isArray(cfg.supportAreas)
                ? cfg.supportAreas
                : (Array.isArray(cfg.minecraftServers) ? cfg.minecraftServers : []),
            minecraftServers: Array.isArray(cfg.supportAreas)
                ? cfg.supportAreas
                : (Array.isArray(cfg.minecraftServers) ? cfg.minecraftServers : []),
            caseRoleMap: cfg.caseRoleMap && typeof cfg.caseRoleMap === 'object' ? cfg.caseRoleMap : {},
            customFlow: normalizeTicketFlow(cfg.customFlow)
        });
    } catch (error) {
        console.error('Error obteniendo ticket config:', error);
        res.status(500).json({ error: 'Error al obtener configuracion de tickets' });
    }
});

app.post('/api/guild/:guildId/ticket-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        const currentCfg = await ticketStore.getTicketConfig(guildId);

        const toOptionValue = (text, fallback) => {
            const safe = String(text || '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/-+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 80);
            return safe || fallback;
        };

        const normalizeTicketOptions = (input, fallback, prefix, { allowEmpty = false } = {}) => {
            const fallbackList = Array.isArray(fallback) ? fallback : [];
            const source = Array.isArray(input)
                ? input
                : (fallbackList.length ? fallbackList : []);

            const used = new Set();
            const normalized = [];

            source.slice(0, 25).forEach((entry, index) => {
                const asObject = entry && typeof entry === 'object' && !Array.isArray(entry)
                    ? entry
                    : { label: String(entry || '').trim() };

                const label = String(asObject.label || asObject.name || '').trim().slice(0, 100);
                if (!label) return;

                let value = toOptionValue(asObject.value || label, `${prefix}-${index + 1}`).slice(0, 100);
                if (used.has(value)) value = `${value}-${index + 1}`.slice(0, 100);
                used.add(value);

                normalized.push({
                    value,
                    label,
                    description: String(asObject.description || '').trim().slice(0, 100)
                });
            });

            if (normalized.length) return normalized;
            return allowEmpty ? [] : fallbackList;
        };

        const normalizeTitleCategories = (input, fallback) => {
            const fallbackList = Array.isArray(fallback) ? fallback : [];
            const source = Array.isArray(input) ? input : (fallbackList.length ? fallbackList : []);
            const used = new Set();
            const normalized = [];

            source.slice(0, 25).forEach((entry, index) => {
                const asObject = entry && typeof entry === 'object' && !Array.isArray(entry)
                    ? entry
                    : { label: String(entry || '').trim() };

                const label = String(asObject.label || asObject.name || '').trim().slice(0, 100);
                if (!label) return;

                let value = toOptionValue(asObject.value || label, `cat-${index + 1}`).slice(0, 100);
                if (used.has(value)) value = `${value}-${index + 1}`.slice(0, 100);
                used.add(value);

                const problems = normalizeTicketOptions(
                    asObject.problems ?? asObject.items,
                    [],
                    'issue',
                    { allowEmpty: true }
                );

                normalized.push({
                    value,
                    label,
                    description: String(asObject.description || '').trim().slice(0, 100),
                    problems
                });
            });

            return normalized;
        };

        const adminRoleIds = Array.isArray(body.adminRoleIds)
            ? body.adminRoleIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 20)
            : [];

        const ticketCategories = normalizeTitleCategories(
            body.ticketCategories,
            Array.isArray(currentCfg?.ticketCategories) ? currentCfg.ticketCategories : []
        );

        const commonProblems = normalizeTicketOptions(
            body.commonProblems,
            Array.isArray(currentCfg?.commonProblems) ? currentCfg.commonProblems : [],
            'issue',
            { allowEmpty: true }
        );

        const supportAreas = normalizeTicketOptions(
            body.supportAreas ?? body.minecraftServers,
            Array.isArray(currentCfg?.supportAreas)
                ? currentCfg.supportAreas
                : (Array.isArray(currentCfg?.minecraftServers) ? currentCfg.minecraftServers : []),
            'area',
            { allowEmpty: true }
        );

        const normalizeRoleMap = (raw) => {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
            const out = {};
            Object.entries(raw).slice(0, 40).forEach(([key, value]) => {
                const safeKey = String(key || '').trim().slice(0, 80);
                if (!safeKey) return;

                const roleIds = (Array.isArray(value) ? value : String(value || '').split(','))
                    .map((id) => String(id || '').trim())
                    .filter((id) => /^\d{10,25}$/.test(id))
                    .slice(0, 20);

                if (!roleIds.length) return;
                out[safeKey] = roleIds;
            });
            return out;
        };

        const caseRoleMap = normalizeRoleMap(body.caseRoleMap || currentCfg?.caseRoleMap || {});

        const incomingMessageId = String(body.messageId || '').trim();
        const preservedMessageId = incomingMessageId || String(currentCfg?.messageId || '').trim();

        const { normalizeTicketFlow } = require('../src/utils/ticket-flow');
        const customFlow = normalizeTicketFlow(
            body.customFlow !== undefined ? body.customFlow : currentCfg?.customFlow
        );
        customFlow.updatedAt = new Date().toISOString();

        const config = {
            enabled: body.enabled === true,
            panelChannelId: String(body.panelChannelId || '').trim(),
            requestChannelId: String(body.requestChannelId || '').trim(),
            receiptHistoryChannelId: String(body.receiptHistoryChannelId || '').trim(),
            sendDmReceipt:
                typeof body.sendDmReceipt === 'boolean'
                    ? body.sendDmReceipt
                    : currentCfg?.sendDmReceipt !== false,
            sendDmPendingStatus:
                typeof body.sendDmPendingStatus === 'boolean'
                    ? body.sendDmPendingStatus
                    : currentCfg?.sendDmPendingStatus === true,
            adminRoleIds,
            title: String(body.title || 'Soporte').slice(0, 256),
            message: String(body.message || 'Presiona el boton para abrir un ticket y explica el motivo de tu solicitud.').slice(0, 2000),
            color: String(body.color || '7c4dff').replace('#', '').slice(0, 6),
            footer: String(body.footer || '').slice(0, 300),
            buttonLabel: String(body.buttonLabel || 'Solicitar ticket').slice(0, 80),
            imageUrl: canonicalPanelMediaUrl(
                body.imageUrl !== undefined || body.image_url !== undefined
                    ? (body.imageUrl || body.image_url || '')
                    : (currentCfg?.imageUrl || currentCfg?.image_url || '')
            ),
            ticketCategories,
            commonProblems,
            supportAreas,
            minecraftServers: supportAreas,
            caseRoleMap,
            customFlow,
            messageId: preservedMessageId,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        config.image_url = config.imageUrl;

        await ticketStore.setTicketConfig(guildId, config);
        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando ticket config:', error);
        res.status(500).json({ error: 'Error al guardar configuracion de tickets' });
    }
});

app.post('/api/guild/:guildId/ticket-publish', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const cfg = await ticketStore.getTicketConfig(guildId);
        if (!cfg?.panelChannelId) {
            return res.status(400).json({ error: 'Configura el canal de tickets antes de publicar' });
        }

        const channel = guild.channels.cache.get(cfg.panelChannelId) || await guild.channels.fetch(cfg.panelChannelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return res.status(404).json({ error: 'Canal de panel no encontrado o no es de texto' });
        }

        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me) return res.status(500).json({ error: 'No pude obtener los permisos del bot en el servidor' });

        if (!channel.permissionsFor(me)?.has(['SendMessages', 'EmbedLinks'])) {
            return res.status(403).json({ error: 'Faltan permisos: Enviar mensajes o Insertar enlaces' });
        }

        const { embed, files, components } = await buildTicketPanelPayload(guildId, cfg, guild);

        const posted = await channel.send({
            embeds: [embed],
            files: files.length ? files : [],
            components
        });

        const updatedCfg = {
            ...cfg,
            enabled: true,
            panelChannelId: channel.id,
            messageId: posted.id,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };

        await ticketStore.setTicketConfig(guildId, updatedCfg);
        res.json({ success: true, config: updatedCfg, messageId: posted.id, channelId: channel.id });
    } catch (error) {
        console.error('Error publicando ticket panel:', error);
        res.status(500).json({ error: 'Error al publicar panel de tickets' });
    }
});

app.post('/api/guild/:guildId/ticket-embed-update', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const result = await refreshTicketPanelMessage(guildId, req.session.user?.id);
        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error actualizando panel de tickets:', error);
        const code = Number(error.statusCode);
        const status = code >= 400 && code < 600 ? code : 500;
        res.status(status).json({ error: error.message || 'Error al actualizar el panel de tickets' });
    }
});

app.post('/api/guild/:guildId/ticket-image', requireAuth, requirePremium, upload.single('imageFile'), async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }

        const uploadsDir = ensureTicketUploadsDir();
        const currentCfg = (await ticketStore.getTicketConfig(guildId)) || {};
        const previousUrl = String(currentCfg.imageUrl || currentCfg.image_url || '').trim();
        deleteUploadDiskFile(previousUrl);

        const baseName = sanitizeUploadName(path.parse(file.originalname || '').name || `ticket-${guildId}`);
        const extension = extFromMimeOrName(file.mimetype, file.originalname);
        const fileName = `${guildId}_${Date.now()}_${baseName}${extension}`;
        const outputPath = path.join(uploadsDir, fileName);
        fs.writeFileSync(outputPath, file.buffer);

        const publicPath = `/uploads/tickets/${fileName}`;
        const nextCfg = {
            ...currentCfg,
            imageUrl: publicPath,
            image_url: publicPath,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        await ticketStore.setTicketConfig(guildId, nextCfg);

        res.json({
            success: true,
            url: buildPublicUploadUrl(req, publicPath),
            path: publicPath,
            config: nextCfg
        });
    } catch (error) {
        console.error('Error subiendo imagen de tickets:', error);
        res.status(500).json({ error: 'Error al subir imagen del panel de tickets' });
    }
});

app.delete('/api/guild/:guildId/ticket-image', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const currentCfg = (await ticketStore.getTicketConfig(guildId)) || {};
        const previousUrl = String(currentCfg.imageUrl || currentCfg.image_url || '').trim();
        deleteUploadDiskFile(previousUrl);

        const nextCfg = {
            ...currentCfg,
            imageUrl: '',
            image_url: '',
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        await ticketStore.setTicketConfig(guildId, nextCfg);
        res.json({ success: true, config: nextCfg });
    } catch (error) {
        console.error('Error eliminando imagen de tickets:', error);
        res.status(500).json({ error: 'Error al eliminar imagen del panel de tickets' });
    }
});

app.post('/api/guild/:guildId/panel-embeds-refresh', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const uid = req.session.user?.id || 'unknown';
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const wantVerify = body.verify !== false;
        const wantTicket = body.ticket !== false;

        const out = { verify: null, ticket: null };

        if (wantVerify) {
            try {
                out.verify = { ok: true, ...(await refreshVerifyPanelMessage(guildId, uid)) };
            } catch (e) {
                out.verify = { ok: false, error: e.message || String(e) };
            }
        } else {
            out.verify = { ok: false, skipped: true, error: 'omitido por solicitud' };
        }

        if (wantTicket) {
            try {
                out.ticket = { ok: true, ...(await refreshTicketPanelMessage(guildId, uid)) };
            } catch (e) {
                out.ticket = { ok: false, error: e.message || String(e) };
            }
        } else {
            out.ticket = { ok: false, skipped: true, error: 'omitido por solicitud' };
        }

        res.json({ success: true, results: out });
    } catch (error) {
        console.error('Error refrescando paneles:', error);
        res.status(500).json({ error: error.message || 'Error al refrescar paneles' });
    }
});

// ===== GESTION DE TICKETS (WEB) =====

function utcDayStartMs(ts) {
    const d = new Date(ts);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function utcMonthKeyFromIso(iso) {
    const t = new Date(iso || 0).getTime();
    if (!Number.isFinite(t) || t <= 0) return null;
    const d = new Date(t);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function enumerateUtcMonthKeys(startTs, endTs) {
    const keys = [];
    const start = new Date(Math.min(startTs, endTs));
    let y = start.getUTCFullYear();
    let m = start.getUTCMonth();
    const end = new Date(endTs);
    const ey = end.getUTCFullYear();
    const em = end.getUTCMonth();
    while (y < ey || (y === ey && m <= em)) {
        keys.push(`${y}-${String(m + 1).padStart(2, '0')}`);
        m++;
        if (m > 11) {
            m = 0;
            y++;
        }
    }
    return keys;
}

function buildTicketStats(activeList, pendingList, reportsList, guildCreatedTimestamp, closedTotalCount) {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const utcToday = utcDayStartMs(now);

    const days = Array.from({ length: 7 }, (_, i) => {
        const ts = utcToday - (6 - i) * oneDay;
        return { ts, opened: 0, closed: 0 };
    });

    const bucketIndexDay = (iso) => {
        const t = new Date(iso || 0).getTime();
        if (!Number.isFinite(t) || t <= 0) return -1;
        const dayStart = utcDayStartMs(t);
        for (let i = 0; i < days.length; i++) {
            if (dayStart === days[i].ts) return i;
        }
        return -1;
    };

    (pendingList || []).forEach((p) => {
        const idx = bucketIndexDay(p.createdAt);
        if (idx >= 0) days[idx].opened += 1;
    });

    (activeList || []).forEach((a) => {
        const idx = bucketIndexDay(a.createdAt);
        if (idx >= 0) days[idx].opened += 1;
    });

    (reportsList || []).forEach((r) => {
        const idx = bucketIndexDay(r.createdAt);
        if (idx >= 0) days[idx].closed += 1;
    });

    const last7 = days.map((d) => ({
        date: new Date(d.ts).toISOString().slice(0, 10),
        opened: d.opened,
        closed: d.closed
    }));

    const guildTs = Number(guildCreatedTimestamp || now);
    const safeGuildStart = Math.min(Math.max(guildTs, 0), now);
    const monthKeys = enumerateUtcMonthKeys(safeGuildStart, now);
    const monthBuckets = new Map(monthKeys.map((k) => [k, { opened: 0, closed: 0 }]));

    const bumpMonth = (iso, field) => {
        const k = utcMonthKeyFromIso(iso);
        if (!k || !monthBuckets.has(k)) return;
        monthBuckets.get(k)[field] += 1;
    };

    (activeList || []).forEach((a) => bumpMonth(a.createdAt, 'opened'));
    (reportsList || []).forEach((r) => {
        bumpMonth(r.channelCreatedAt || r.createdAt, 'opened');
        bumpMonth(r.createdAt, 'closed');
    });

    const activityByMonth = monthKeys.map((month) => {
        const b = monthBuckets.get(month) || { opened: 0, closed: 0 };
        return { month, opened: b.opened, closed: b.closed };
    });

    const closedReportsTotal =
        closedTotalCount != null && Number.isFinite(Number(closedTotalCount))
            ? Number(closedTotalCount)
            : (reportsList || []).length;

    const claimedCount = (activeList || []).filter((a) => a.claimedBy).length;

    return {
        active: (activeList || []).length,
        pending: (pendingList || []).length,
        closed: closedReportsTotal,
        total: (activeList || []).length + (pendingList || []).length + closedReportsTotal,
        claimed: claimedCount,
        unclaimed: Math.max(0, (activeList || []).length - claimedCount),
        last7Days: last7,
        activityByMonth
    };
}

async function enrichActiveTickets(guild, botClient, active) {
    if (!active?.length) return [];
    const out = [];
    for (const item of active) {
        const ownerUser = await getBotClient().users.fetch(item.ownerId).catch(() => null);
        const claimerUser = item.claimedBy ? await getBotClient().users.fetch(item.claimedBy).catch(() => null) : null;
        out.push({
            ...item,
            owner: ownerUser ? {
                id: ownerUser.id,
                username: ownerUser.username,
                tag: ownerUser.tag || ownerUser.username,
                avatar: ownerUser.displayAvatarURL({ size: 64 })
            } : { id: item.ownerId, username: 'Usuario desconocido', tag: '', avatar: null },
            claimer: claimerUser ? {
                id: claimerUser.id,
                username: claimerUser.username,
                tag: claimerUser.tag || claimerUser.username,
                avatar: claimerUser.displayAvatarURL({ size: 64 })
            } : null
        });
    }
    return out;
}

async function enrichPendingTickets(botClient, pending) {
    if (!pending?.length) return [];
    const out = [];
    for (const item of pending) {
        const user = await getBotClient().users.fetch(item.requesterId).catch(() => null);
        out.push({
            ...item,
            requester: user ? {
                id: user.id,
                username: user.username,
                tag: user.tag || user.username,
                avatar: user.displayAvatarURL({ size: 64 })
            } : { id: item.requesterId, username: item.requesterUsername || 'Usuario', tag: item.requesterTag || '', avatar: null }
        });
    }
    return out;
}

async function enrichReports(botClient, reports) {
    if (!reports?.length) return [];
    const out = [];
    for (const item of reports) {
        const owner = item.ownerId ? await getBotClient().users.fetch(item.ownerId).catch(() => null) : null;
        const closer = item.closedById ? await getBotClient().users.fetch(item.closedById).catch(() => null) : null;
        out.push({
            ...item,
            owner: owner ? {
                id: owner.id,
                username: owner.username,
                tag: owner.tag || owner.username,
                avatar: owner.displayAvatarURL({ size: 64 })
            } : { id: item.ownerId || '', username: 'Usuario desconocido', tag: '', avatar: null },
            closer: closer ? {
                id: closer.id,
                username: closer.username,
                tag: closer.tag || closer.username,
                avatar: closer.displayAvatarURL({ size: 64 })
            } : { id: item.closedById || '', username: item.closedByTag || 'Staff desconocido', tag: item.closedByTag || '', avatar: null }
        });
    }
    return out;
}

app.get('/api/guild/:guildId/tickets/overview', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const historyLimitRaw = Number.parseInt(req.query.historyLimit, 10);
        const historyLimit = Number.isFinite(historyLimitRaw) ? Math.max(10, Math.min(200, historyLimitRaw)) : 50;

        const rawActive = listActiveTicketChannels(guild);
        const rawPending = await listPendingRequests(guildId);
        const closedReportsTotal = await countTicketReports(guildId).catch(() => 0);

        const rawReports = await listTicketReportSummaries(guildId, historyLimit);

        const [active, pending, history] = await Promise.all([
            enrichActiveTickets(guild, getBotClient(), rawActive),
            enrichPendingTickets(getBotClient(), rawPending),
            enrichReports(getBotClient(), rawReports)
        ]);

        const stats = buildTicketStats(
            rawActive,
            rawPending,
            rawReports,
            guild.createdTimestamp,
            closedReportsTotal
        );

        res.json({
            success: true,
            stats,
            active,
            pending,
            history,
            guildCreatedAt: new Date(Number(guild.createdTimestamp || Date.now())).toISOString(),
            updatedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error obteniendo overview de tickets:', error);
        res.status(500).json({ error: 'Error al obtener tickets' });
    }
});

app.post('/api/guild/:guildId/tickets/pending/:requestId/accept', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, requestId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const result = await acceptPendingFromWeb(
            getBotClient(),
            guildId,
            requestId,
            req.session.user?.id || ''
        );

        if (!result?.ok) {
            const status = result?.code === 'PENDING_NOT_FOUND' ? 404
                : result?.code === 'ALREADY_OPEN' ? 409
                : result?.code === 'BOT_NO_PERMS' || result?.code === 'CONFIG_MISSING' ? 400
                : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo aceptar la solicitud', code: result?.code || 'UNKNOWN', ...result });
        }

        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error aceptando pendiente de ticket:', error);
        res.status(500).json({ error: 'Error al aceptar la solicitud' });
    }
});

app.post('/api/guild/:guildId/tickets/active/:channelId/claim', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, channelId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const claimerId = req.session.user?.id || '';
        if (!claimerId) return res.status(401).json({ error: 'Sesion invalida' });

        const result = await claimTicketFromWeb(getBotClient(), guildId, channelId, claimerId);

        if (!result?.ok) {
            const status = result?.code === 'CHANNEL_NOT_FOUND' ? 404
                : result?.code === 'NOT_A_TICKET' ? 400
                : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo reclamar el ticket', code: result?.code || 'UNKNOWN' });
        }

        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error reclamando ticket:', error);
        res.status(500).json({ error: 'Error al reclamar el ticket' });
    }
});

app.post('/api/guild/:guildId/tickets/active/:channelId/unclaim', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, channelId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const result = await claimTicketFromWeb(getBotClient(), guildId, channelId, '');

        if (!result?.ok) {
            const status = result?.code === 'CHANNEL_NOT_FOUND' ? 404
                : result?.code === 'NOT_A_TICKET' ? 400
                : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo liberar el ticket', code: result?.code || 'UNKNOWN' });
        }

        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error liberando ticket:', error);
        res.status(500).json({ error: 'Error al liberar el ticket' });
    }
});

app.post('/api/guild/:guildId/tickets/active/:channelId/close', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, channelId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const closerId = req.session.user?.id || '';
        if (!closerId) return res.status(401).json({ error: 'Sesion invalida' });

        const result = await closeTicketFromWeb(getBotClient(), guildId, channelId, closerId);

        if (!result?.ok) {
            const code = result?.code || 'UNKNOWN';
            const status =
                code === 'CHANNEL_NOT_FOUND' || code === 'GUILD_NOT_FOUND' ? 404
                    : code === 'NOT_A_TICKET' ? 400
                        : code === 'FORBIDDEN' || code === 'MEMBER_NOT_FOUND' ? 403
                            : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo cerrar el ticket', code });
        }

        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error cerrando ticket desde web:', error);
        res.status(500).json({ error: 'Error al cerrar el ticket' });
    }
});

app.delete('/api/guild/:guildId/tickets/reports/:reportId', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, reportId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const result = await deleteTicketReportFromGuild(guildId, reportId);
        if (!result?.ok) {
            const status =
                result?.code === 'NOT_FOUND' ? 404
                    : result?.code === 'INVALID' ? 400
                        : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo eliminar el informe', code: result?.code || 'UNKNOWN' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error eliminando informe de ticket:', error);
        res.status(500).json({ error: 'Error al eliminar el informe' });
    }
});

// Enriquecer report con datos de usuarios (owner, closer, participantes)
async function enrichReportDetail(client, report) {
    if (!report || typeof report !== 'object') return report;

    const safeFetch = async (id) => {
        if (!id || !client) return null;
        try {
            const u = await client.users.fetch(String(id)).catch(() => null);
            if (!u) return null;
            return {
                id: u.id,
                tag: u.tag || u.username,
                username: u.username,
                displayName: u.globalName || u.username,
                avatarURL: typeof u.displayAvatarURL === 'function' ? u.displayAvatarURL({ size: 128, extension: 'png' }) : null
            };
        } catch {
            return null;
        }
    };

    const [owner, closer] = await Promise.all([
        safeFetch(report.ownerId),
        safeFetch(report.closedById)
    ]);

    const participantIds = Array.isArray(report.participants) ? report.participants.slice(0, 30) : [];
    const participantsDetailed = await Promise.all(participantIds.map((id) => safeFetch(id)));

    // Enriquecer autores de cada entry con url de avatar (por si el cliente quiere mostrarlos)
    const authorMap = new Map();
    (participantsDetailed || []).forEach((p) => { if (p?.id) authorMap.set(p.id, p); });
    if (owner?.id) authorMap.set(owner.id, owner);
    if (closer?.id) authorMap.set(closer.id, closer);

    const entries = Array.isArray(report.transcriptEntries) ? report.transcriptEntries : [];
    const enrichedEntries = entries.map((e) => {
        const info = e.authorId && authorMap.get(e.authorId);
        return {
            ...e,
            authorAvatarURL: info?.avatarURL || null,
            authorDisplayName: info?.displayName || e.authorTag || 'Desconocido'
        };
    });

    return {
        ...report,
        owner,
        closer,
        participantsDetailed: (participantsDetailed || []).filter(Boolean),
        transcriptEntries: enrichedEntries
    };
}

app.get('/api/guild/:guildId/tickets/report/:reportId', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, reportId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const report = await getTicketReport(guildId, reportId);
        if (!report) return res.status(404).json({ error: 'Comprobante no encontrado' });

        const enriched = await enrichReportDetail(getBotClient(), report);
        res.json({ success: true, report: enriched });
    } catch (error) {
        console.error('Error obteniendo comprobante:', error);
        res.status(500).json({ error: 'No se pudo obtener el comprobante' });
    }
});

app.get('/api/guild/:guildId/tickets/report/:reportId/download', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, reportId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const report = await getTicketReport(guildId, reportId);
        if (!report) return res.status(404).json({ error: 'Comprobante no encontrado' });

        const transcript = typeof report.transcriptText === 'string' && report.transcriptText
            ? report.transcriptText
            : `Comprobante ${report.reportId}\nSin transcripción almacenada.`;

        const safeName = String(report.transcriptFileName || `comprobante-${report.reportId}.txt`)
            .replace(/[^a-zA-Z0-9._-]+/g, '_');

        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.send(transcript);
    } catch (error) {
        console.error('Error descargando comprobante:', error);
        res.status(500).json({ error: 'No se pudo descargar el comprobante' });
    }
});

// ============================================================
// Chat bidireccional ticket <-> web
// ============================================================

function buildSenderFromSession(reqUser) {
    if (!reqUser) return null;
    let avatarURL = null;
    if (reqUser.avatar) {
        avatarURL = `https://cdn.discordapp.com/avatars/${reqUser.id}/${reqUser.avatar}.${reqUser.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`;
    } else if (reqUser.id) {
        const idx = (Number(reqUser.discriminator || 0) % 5);
        avatarURL = `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
    }
    return {
        id: String(reqUser.id || ''),
        username: reqUser.username || 'usuario',
        discriminator: reqUser.discriminator || '0',
        tag: reqUser.discriminator && reqUser.discriminator !== '0'
            ? `${reqUser.username}#${reqUser.discriminator}`
            : reqUser.username || 'usuario',
        displayName: reqUser.global_name || reqUser.username || 'usuario',
        avatarURL
    };
}

app.get('/api/guild/:guildId/tickets/active/:channelId/messages', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, channelId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 60));
        const after = req.query.after ? String(req.query.after) : null;

        const result = await listTicketChannelMessages(getBotClient(), guildId, channelId, { limit, after });
        if (!result?.ok) {
            const status = result?.code === 'CHANNEL_NOT_FOUND' ? 404
                : result?.code === 'NOT_A_TICKET' ? 400
                : 500;
            return res.status(status).json({ error: result?.error || 'No se pudieron cargar los mensajes' });
        }

        res.json({
            success: true,
            channelId: result.channelId,
            channelName: result.channelName,
            ownerId: result.ownerId,
            category: result.category,
            commonIssue: result.commonIssue,
            claimedBy: result.claimedBy,
            messages: result.messages,
            fetchedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error listando mensajes del ticket:', error);
        res.status(500).json({ error: 'No se pudieron cargar los mensajes' });
    }
});

app.post('/api/guild/:guildId/tickets/active/:channelId/messages', requireAuth, requirePremium, express.json(), async (req, res) => {
    try {
        const { guildId, channelId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const content = String(req.body?.content || '').trim();
        if (!content) return res.status(400).json({ error: 'El mensaje no puede estar vacio' });
        if (content.length > 1800) return res.status(400).json({ error: 'El mensaje es demasiado largo (max 1800)' });

        const sender = buildSenderFromSession(req.session.user);
        if (!sender?.id) return res.status(401).json({ error: 'Sesion invalida' });

        const result = await sendWebMessageToTicket(getBotClient(), guildId, channelId, sender, content);
        if (!result?.ok) {
            const status = result?.code === 'CHANNEL_NOT_FOUND' ? 404
                : result?.code === 'NOT_A_TICKET' ? 400
                : result?.code === 'EMPTY_CONTENT' || result?.code === 'TOO_LONG' ? 400
                : 500;
            return res.status(status).json({ error: result?.error || 'No se pudo enviar el mensaje' });
        }

        res.json({
            success: true,
            via: result.via,
            message: result.message
        });
    } catch (error) {
        console.error('Error enviando mensaje a ticket desde web:', error);
        res.status(500).json({ error: 'No se pudo enviar el mensaje' });
    }
});

function normalizeLevelingConfigInput(body = {}, current = null, userId = 'unknown') {
    const base = current && typeof current === 'object' ? current : levelingStore.defaultConfig();

    const messageXpMin = Math.max(1, Math.min(300, Number.parseInt(body.messageXpMin ?? base.messageXpMin ?? 10, 10) || 10));
    const messageXpMax = Math.max(messageXpMin, Math.min(500, Number.parseInt(body.messageXpMax ?? base.messageXpMax ?? 16, 10) || 16));

    const roleRewards = Array.isArray(body.roleRewards)
        ? body.roleRewards
            .map((item) => ({
                level: Math.max(1, Number.parseInt(item?.level, 10) || 1),
                roleId: String(item?.roleId || '').trim()
            }))
            .filter((item) => item.roleId)
            .sort((a, b) => a.level - b.level)
            .slice(0, 50)
        : (Array.isArray(base.roleRewards) ? base.roleRewards : []);

    const levelUpAnnounceChannelId = String(body.levelUpAnnounceChannelId ?? base.levelUpAnnounceChannelId ?? '').trim();

    return {
        enabled: body.enabled === true,
        messageXpEnabled: body.messageXpEnabled !== false,
        voiceXpEnabled: body.voiceXpEnabled !== false,
        messageCooldownMs: Math.max(10000, Math.min(300000, Number.parseInt(body.messageCooldownMs ?? base.messageCooldownMs ?? 45000, 10) || 45000)),
        messageXpMin,
        messageXpMax,
        voiceXpPerMinute: Math.max(1, Math.min(100, Number.parseInt(body.voiceXpPerMinute ?? base.voiceXpPerMinute ?? 6, 10) || 6)),
        voiceRequirePeers: body.voiceRequirePeers !== false,
        xpMultiplier: sanitizeXpMultiplier(body.xpMultiplier ?? base.xpMultiplier ?? 1),
        difficulty: sanitizeDifficulty(body.difficulty || base.difficulty || {}),
        roleRewards,
        levelUpAnnounceChannelId: /^\d{10,25}$/.test(levelUpAnnounceChannelId) ? levelUpAnnounceChannelId : '',
        updatedAt: new Date().toISOString(),
        updatedBy: userId
    };
}

function normalizeTempVoiceConfigInput(body = {}, current = null, userId = 'unknown') {
    const base = current && typeof current === 'object' ? current : tempVoiceStore.defaultConfig();

    const template = String(body.channelNameTemplate ?? base.channelNameTemplate ?? 'Canal de {username}')
        .replace(/[\n\r\t]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 95);

    return {
        enabled: body.enabled === true,
        creatorChannelId: String(body.creatorChannelId ?? base.creatorChannelId ?? '').trim(),
        categoryId: String(body.categoryId ?? base.categoryId ?? '').trim(),
        channelNameTemplate: template || 'Canal de {username}',
        allowCustomNames: body.allowCustomNames !== false,
        sendManageEmbed: body.sendManageEmbed === true,
        userLimit: Math.max(0, Math.min(99, Number.parseInt(body.userLimit ?? base.userLimit ?? 0, 10) || 0)),
        updatedAt: new Date().toISOString(),
        updatedBy: userId
    };
}

function normalizeAntiRaidConfigInput(body = {}, current = null, userId = 'unknown') {
    const base = current && typeof current === 'object' ? current : antiRaidStore.defaultConfig();
    const trustedRoleIds = Array.isArray(body.trustedRoleIds)
        ? body.trustedRoleIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 50)
        : (Array.isArray(base.trustedRoleIds) ? base.trustedRoleIds : []);

    return {
        enabled: body.enabled !== false,
        antiSpamEnabled: body.antiSpamEnabled !== false,
        spamMessages: Math.max(3, Math.min(40, Number.parseInt(body.spamMessages ?? base.spamMessages ?? 7, 10) || 7)),
        spamWindowSec: Math.max(3, Math.min(120, Number.parseInt(body.spamWindowSec ?? base.spamWindowSec ?? 8, 10) || 8)),
        blockInvites: body.blockInvites !== false,
        blockLinks: body.blockLinks === true,
        maxMentions: Math.max(1, Math.min(50, Number.parseInt(body.maxMentions ?? base.maxMentions ?? 6, 10) || 6)),
        maxRoleMentions: Math.max(1, Math.min(25, Number.parseInt(body.maxRoleMentions ?? base.maxRoleMentions ?? 3, 10) || 3)),
        joinRateThreshold: Math.max(2, Math.min(60, Number.parseInt(body.joinRateThreshold ?? base.joinRateThreshold ?? 8, 10) || 8)),
        raidJoinHardThreshold: Math.max(4, Math.min(120, Number.parseInt(body.raidJoinHardThreshold ?? base.raidJoinHardThreshold ?? 15, 10) || 15)),
        accountAgeDays: Math.max(0, Math.min(365, Number.parseInt(body.accountAgeDays ?? base.accountAgeDays ?? 3, 10) || 3)),
        actionMode: ['timeout', 'kick', 'ban'].includes(String(body.actionMode || base.actionMode || 'timeout'))
            ? String(body.actionMode || base.actionMode || 'timeout')
            : 'timeout',
        timeoutMinutes: Math.max(1, Math.min(40320, Number.parseInt(body.timeoutMinutes ?? base.timeoutMinutes ?? 30, 10) || 30)),
        actionCooldownSec: Math.max(5, Math.min(600, Number.parseInt(body.actionCooldownSec ?? base.actionCooldownSec ?? 30, 10) || 30)),
        duplicateMessageThreshold: Math.max(2, Math.min(12, Number.parseInt(body.duplicateMessageThreshold ?? base.duplicateMessageThreshold ?? 3, 10) || 3)),
        duplicateWindowSec: Math.max(3, Math.min(120, Number.parseInt(body.duplicateWindowSec ?? base.duplicateWindowSec ?? 20, 10) || 20)),
        protectChannels: body.protectChannels !== false,
        protectRoles: body.protectRoles !== false,
        destructiveActionThreshold: Math.max(1, Math.min(30, Number.parseInt(body.destructiveActionThreshold ?? base.destructiveActionThreshold ?? 3, 10) || 3)),
        actionWindowSec: Math.max(10, Math.min(300, Number.parseInt(body.actionWindowSec ?? base.actionWindowSec ?? 60, 10) || 60)),
        trustedRoleIds,
        alertChannelId: String(body.alertChannelId ?? base.alertChannelId ?? '').trim(),
        botFilterEnabled: body.botFilterEnabled === true,
        botFilterMode: ['verified_only', 'allowlist_only', 'log_only'].includes(
            String(body.botFilterMode || base.botFilterMode || 'verified_only')
        )
            ? String(body.botFilterMode || base.botFilterMode || 'verified_only')
            : 'verified_only',
        botFilterAction: ['kick', 'ban', 'log'].includes(
            String(body.botFilterAction || base.botFilterAction || 'kick')
        )
            ? String(body.botFilterAction || base.botFilterAction || 'kick')
            : 'kick',
        botAllowlistIds: Array.isArray(body.botAllowlistIds)
            ? body.botAllowlistIds
                .map((id) => String(id || '').trim())
                .filter((id) => /^\d{10,25}$/.test(id))
                .slice(0, 100)
            : (Array.isArray(base.botAllowlistIds) ? base.botAllowlistIds : []),
        botRoleId: String(body.botRoleId ?? base.botRoleId ?? '').trim().slice(0, 25),
        updatedAt: new Date().toISOString(),
        updatedBy: userId
    };
}

function normalizeStreamAlertConfigInput(body = {}, current = null, userId = 'unknown') {
    const base = current && typeof current === 'object' ? current : streamAlertStore.defaultConfig();
    const rawSources = Array.isArray(body.sources)
        ? body.sources
        : (Array.isArray(base.sources) ? base.sources : []);

    const sources = rawSources
        .map((source, index) => {
            const fallbackId = String(source?.id || `src_${Date.now()}_${index}`);
            const platform = String(source?.platform || 'custom').toLowerCase();
            return {
                id: fallbackId.slice(0, 60),
                enabled: source?.enabled !== false,
                platform: ['twitch', 'youtube', 'kick', 'rumble', 'tiktok', 'custom'].includes(platform) ? platform : 'custom',
                name: String(source?.name || 'Fuente').slice(0, 80),
                url: String(source?.url || '').trim().slice(0, 600),
                feedUrl: String(source?.feedUrl || '').trim().slice(0, 800),
                imageUrl: String(source?.imageUrl || '').trim().slice(0, 800),
                lastItemId: String(source?.lastItemId || '').slice(0, 500),
                lastPostedAt: String(source?.lastPostedAt || '')
            };
        })
        .filter((source) => Boolean(source.id))
        .slice(0, 20);

    const embedLargeFromBody = body.embedLargePreview;
    const embedLargePreview = typeof embedLargeFromBody === 'boolean'
        ? embedLargeFromBody
        : (base.embedLargePreview === true);

    return {
        enabled: body.enabled === true,
        channelId: String(body.channelId ?? base.channelId ?? '').trim(),
        mentionText: String(body.mentionText ?? base.mentionText ?? '').slice(0, 300),
        titleTemplate: String(body.titleTemplate ?? base.titleTemplate ?? '🔴 {platform}: {name} en directo').slice(0, 200),
        descriptionTemplate: String(body.descriptionTemplate ?? base.descriptionTemplate ?? '{title}\n{url}').slice(0, 1500),
        color: String(body.color ?? base.color ?? '7c4dff').replace('#', '').slice(0, 6) || '7c4dff',
        footerText: String(body.footerText ?? base.footerText ?? 'EyedBot Stream Alerts').slice(0, 200),
        embedLargePreview,
        sources,
        updatedAt: new Date().toISOString(),
        updatedBy: userId
    };
}

function normalizeGachaConfigInput(body = {}, current = null, userId = 'unknown') {
    const base = current && typeof current === 'object' ? current : gachaStore.defaultConfig();
    return gachaStore.normalizeConfig({
        ...base,
        enabled: body.enabled === true,
        channelId: String(body.channelId ?? base.channelId ?? '').trim(),
        rollCooldownSec: Number.parseInt(body.rollCooldownSec ?? base.rollCooldownSec ?? 60, 10),
        claimCooldownSec: Number.parseInt(body.claimCooldownSec ?? base.claimCooldownSec ?? 30, 10),
        claimWindowSec: Number.parseInt(body.claimWindowSec ?? base.claimWindowSec ?? 120, 10),
        pityThreshold: Number.parseInt(body.pityThreshold ?? base.pityThreshold ?? 30, 10),
        coinsPerClaim: Number.parseInt(body.coinsPerClaim ?? base.coinsPerClaim ?? 10, 10),
        economyEnabled: body.economyEnabled === true,
        shopEnabled: body.shopEnabled !== false,
        coinsPerXp: Number.parseInt(body.coinsPerXp ?? base.coinsPerXp ?? 1, 10),
        coinsPerLevelUp: Number.parseInt(body.coinsPerLevelUp ?? base.coinsPerLevelUp ?? 75, 10),
        coinsPerVoiceMinute: Number.parseInt(body.coinsPerVoiceMinute ?? base.coinsPerVoiceMinute ?? 1, 10),
        shopPriceMultiplier: Number.parseFloat(body.shopPriceMultiplier ?? base.shopPriceMultiplier ?? 2),
        minigameCoinflipReward: Number.parseInt(body.minigameCoinflipReward ?? base.minigameCoinflipReward ?? 8, 10),
        minigameDiceReward: Number.parseInt(body.minigameDiceReward ?? base.minigameDiceReward ?? 6, 10),
        minigameTriviaReward: Number.parseInt(body.minigameTriviaReward ?? base.minigameTriviaReward ?? 18, 10),
        minigameCooldownSec: Number.parseInt(body.minigameCooldownSec ?? base.minigameCooldownSec ?? 45, 10),
        updatedAt: new Date().toISOString(),
        updatedBy: userId
    });
}

app.get('/api/guild/:guildId/anti-raid-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await antiRaidStore.getAntiRaidConfig(guildId);
        res.json(config || antiRaidStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo anti-raid config:', error);
        res.status(500).json({ error: 'Error al obtener configuración anti-raid' });
    }
});

app.post('/api/guild/:guildId/anti-raid-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await antiRaidStore.getAntiRaidConfig(guildId);
        const config = normalizeAntiRaidConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');
        await antiRaidStore.setAntiRaidConfig(guildId, config);

        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando anti-raid config:', error);
        res.status(500).json({ error: 'Error al guardar configuración anti-raid' });
    }
});

app.post('/api/guild/:guildId/anti-raid-lockdown', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const enable = req.body?.enable !== false;
        const guild = getBotClient().guilds.cache.get(guildId)
            || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const everyone = guild.roles.everyone;
        let changed = 0;
        const channels = [...guild.channels.cache.values()].filter((ch) =>
            ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)
        );
        for (const channel of channels.slice(0, 80)) {
            try {
                if (enable) {
                    await channel.permissionOverwrites.edit(everyone, {
                        SendMessages: false,
                        AddReactions: false,
                        CreatePublicThreads: false,
                        CreatePrivateThreads: false
                    }, { reason: 'EyedBot anti-raid lockdown' });
                } else {
                    await channel.permissionOverwrites.edit(everyone, {
                        SendMessages: null,
                        AddReactions: null,
                        CreatePublicThreads: null,
                        CreatePrivateThreads: null
                    }, { reason: 'EyedBot anti-raid lockdown off' });
                }
                changed += 1;
            } catch {
                // sin permisos en ese canal
            }
        }

        const current = await antiRaidStore.getAntiRaidConfig(guildId);
        const config = {
            ...(current || antiRaidStore.defaultConfig()),
            lockdownActive: enable,
            lockdownUpdatedAt: new Date().toISOString(),
            lockdownUpdatedBy: req.session.user?.id || 'panel'
        };
        await antiRaidStore.setAntiRaidConfig(guildId, config);
        res.json({ success: true, enable, channelsChanged: changed, config });
    } catch (error) {
        console.error('Error en anti-raid lockdown:', error);
        res.status(500).json({ error: error.message || 'Error al aplicar lockdown' });
    }
});

app.get('/api/guild/:guildId/anti-raid-check', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId)
            || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const config = await antiRaidStore.getAntiRaidConfig(guildId);
        const allow = new Set((config?.botAllowlistIds || []).map(String));
        await guild.members.fetch().catch(() => null);
        const bots = [...guild.members.cache.values()]
            .filter((m) => m.user?.bot)
            .map((m) => ({
                id: m.id,
                tag: m.user?.tag || m.user?.username || m.id,
                allowlisted: allow.has(m.id),
                joinedAt: m.joinedAt?.toISOString?.() || null
            }));
        const suspicious = bots.filter((b) => !b.allowlisted && b.id !== getBotClient().user?.id);
        res.json({
            success: true,
            totalBots: bots.length,
            suspiciousBots: suspicious,
            lockdownActive: config?.lockdownActive === true,
            configEnabled: config?.enabled === true
        });
    } catch (error) {
        console.error('Error en anti-raid check:', error);
        res.status(500).json({ error: error.message || 'Error al revisar bots' });
    }
});

app.get('/api/guild/:guildId/anti-raid-scan', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId)
            || await getBotClient().guilds.fetch(guildId).catch(() => null);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const config = await antiRaidStore.getAntiRaidConfig(guildId);
        const ageDays = Math.max(0, Number.parseInt(config?.accountAgeDays || 3, 10) || 3);
        const windowMs = 60 * 60 * 1000;
        const now = Date.now();
        await guild.members.fetch().catch(() => null);
        const recent = [...guild.members.cache.values()]
            .filter((m) => !m.user?.bot && m.joinedTimestamp && (now - m.joinedTimestamp) <= windowMs)
            .map((m) => {
                const created = m.user?.createdTimestamp || 0;
                const accountAgeDays = created ? (now - created) / 86400000 : 999;
                return {
                    id: m.id,
                    tag: m.user?.tag || m.user?.username || m.id,
                    joinedAt: m.joinedAt?.toISOString?.() || null,
                    accountAgeDays: Math.round(accountAgeDays * 10) / 10,
                    youngAccount: accountAgeDays < ageDays
                };
            });
        res.json({
            success: true,
            windowMinutes: 60,
            recentJoins: recent.length,
            youngAccounts: recent.filter((r) => r.youngAccount),
            members: recent
        });
    } catch (error) {
        console.error('Error en anti-raid scan:', error);
        res.status(500).json({ error: error.message || 'Error al escanear uniones' });
    }
});

app.get('/api/guild/:guildId/temp-voice-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await tempVoiceStore.getTempVoiceConfig(guildId);
        res.json(config || tempVoiceStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo temp voice config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de voz temporal' });
    }
});

app.post('/api/guild/:guildId/temp-voice-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await tempVoiceStore.getTempVoiceConfig(guildId);
        const config = normalizeTempVoiceConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');

        if (config.enabled && !config.creatorChannelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal creador de voz' });
        }

        await tempVoiceStore.setTempVoiceConfig(guildId, config);
        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando temp voice config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de voz temporal' });
    }
});

app.get('/api/guild/:guildId/twitch-live-preview', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        let login = String(req.query.login || '').trim().replace(/^@/, '').toLowerCase();
        if (!login) {
            login = extractTwitchLoginFromUrlOrName({
                url: String(req.query.url || ''),
                name: String(req.query.name || '')
            }).toLowerCase();
        }

        if (!login) {
            return res.status(400).json({ error: 'Indica el canal de Twitch (login o URL twitch.tv/…)' });
        }

        const staticFallback = `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg`;
        let live = null;
        try {
            live = await fetchTwitchLiveByLogin(login);
        } catch {
            live = null;
        }
        const rawPreview = live?.previewUrl || staticFallback;
        const previewUrl = cacheBustPreviewUrl(rawPreview);

        res.json({
            login,
            live: Boolean(live),
            previewUrl,
            title: live?.title || '',
            gameName: live?.gameName || '',
            viewerCount: Number(live?.viewerCount || 0),
            apiConfigured: Boolean(
                String(process.env.TWITCH_CLIENT_ID || '').trim()
                && String(process.env.TWITCH_CLIENT_SECRET || '').trim()
            )
        });
    } catch (error) {
        console.error('Error twitch-live-preview:', error);
        const login = String(req.query.login || '').trim().replace(/^@/, '').toLowerCase();
        if (login) {
            const staticFallback = `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg`;
            return res.json({
                login,
                live: false,
                previewUrl: cacheBustPreviewUrl(staticFallback),
                title: '',
                gameName: '',
                viewerCount: 0,
                apiConfigured: false
            });
        }
        res.status(500).json({ error: 'No se pudo obtener la vista previa' });
    }
});

app.get('/api/guild/:guildId/stream-alert-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await streamAlertStore.getStreamAlertConfig(guildId);
        res.json({
            ...(config || streamAlertStore.defaultConfig()),
            streamPush: buildStreamPushStatus(),
            twitchEventSub: buildStreamPushStatus().twitch
        });
    } catch (error) {
        console.error('Error obteniendo stream alert config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de stream alerts' });
    }
});

app.post('/api/guild/:guildId/stream-alert-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await streamAlertStore.getStreamAlertConfig(guildId);
        const config = normalizeStreamAlertConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');

        if (config.enabled && !config.channelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal de notificaciones' });
        }

        await streamAlertStore.setStreamAlertConfig(guildId, config);
        scheduleAllStreamPushSync();
        res.json({
            success: true,
            config,
            streamPush: buildStreamPushStatus(),
            twitchEventSub: buildStreamPushStatus().twitch
        });
    } catch (error) {
        console.error('Error guardando stream alert config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de stream alerts' });
    }
});

app.post('/api/guild/:guildId/stream-alert-test', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const current = await streamAlertStore.getStreamAlertConfig(guildId);
        const config = normalizeStreamAlertConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');

        const channel = guild.channels.cache.get(config.channelId)
            || await guild.channels.fetch(config.channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return res.status(400).json({ error: 'Canal de notificaciones no válido' });
        }

        const firstSource = Array.isArray(config.sources) && config.sources.length > 0
            ? config.sources[0]
            : {
                platform: 'custom',
                name: 'Fuente de prueba',
                url: 'https://example.com/stream',
                imageUrl: ''
            };

        let mockItem = {
            itemId: 'web-test-preview',
            title: 'Stream de prueba en vivo',
            description: 'Este es un mensaje de prueba desde el panel web.',
            url: firstSource.url || 'https://example.com/stream',
            imageUrl: String(firstSource.imageUrl || '').trim()
        };

        const plat = String(firstSource.platform || 'custom').toLowerCase();
        if (plat === 'twitch') {
            const login = extractTwitchLoginFromUrlOrName(firstSource);
            const live = login ? await fetchTwitchLiveByLogin(login) : null;
            const staticFallback = login
                ? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg`
                : '';
            const previewRaw = live?.previewUrl || staticFallback || mockItem.imageUrl;
            mockItem = {
                itemId: 'web-test-preview',
                title: live?.title || mockItem.title,
                description: live
                    ? `En vivo en Twitch (${live.gameName || 'Sin categoría'})${live.viewerCount ? ` · ~${live.viewerCount} espectadores` : ''}`
                    : mockItem.description,
                url: String(firstSource.url || (login ? `https://twitch.tv/${login}` : mockItem.url)),
                imageUrl: previewRaw ? cacheBustPreviewUrl(previewRaw) : mockItem.imageUrl
            };
        }

        const embed = buildRichStreamEmbed(config, firstSource, mockItem);
        const row = buildWatchButtonRow(firstSource, mockItem);

        await channel.send({
            content: String(config.mentionText || '').trim() || undefined,
            embeds: [embed],
            components: row ? [row] : []
        });

        res.json({ success: true });
    } catch (error) {
        console.error('Error enviando stream alert test:', error);
        res.status(500).json({ error: 'Error al enviar prueba de stream alert' });
    }
});

app.get('/api/guild/:guildId/weekly-summary-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await weeklySummaryStore.getConfig(guildId);
        res.json(config || weeklySummaryStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo weekly summary config:', error);
        res.status(500).json({ error: 'Error al obtener configuración del resumen semanal' });
    }
});

app.post('/api/guild/:guildId/weekly-summary-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        if (body.enabled && !body.channelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal para el resumen' });
        }

        const patch = {
            updatedBy: req.session.user?.id || 'panel'
        };
        for (const key of ['enabled', 'channelId', 'dayOfWeek', 'hour', 'minute', 'timezone', 'compare', 'mentionRoleId']) {
            if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
        }

        const config = await weeklySummaryStore.setConfig(guildId, patch);
        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando weekly summary config:', error);
        res.status(500).json({ error: 'Error al guardar configuración del resumen semanal' });
    }
});

app.post('/api/guild/:guildId/weekly-summary-send', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const result = await weeklySummaryService.sendWeeklySummary(getBotClient(), guildId, { rotate: false });
        if (!result.ok) {
            const reasons = {
                no_channel: 'No hay canal configurado.',
                channel_invalid: 'El canal configurado no es válido o el bot no tiene acceso.',
                guild_unavailable: 'El servidor no está disponible.'
            };
            return res.status(400).json({ error: reasons[result.reason] || 'No se pudo publicar el resumen.' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Error enviando weekly summary:', error);
        res.status(500).json({ error: 'Error al enviar el resumen semanal' });
    }
});

app.get('/api/guild/:guildId/payment-receipt-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await paymentReceiptStore.getConfig(guildId);
        res.json(paymentReceiptStore.publicConfig(config));
    } catch (error) {
        console.error('Error obteniendo payment receipt config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de pagos' });
    }
});

app.post('/api/guild/:guildId/payment-receipt-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        if (body.enabled && body.sendToChannel !== false && !String(body.channelId || '').trim()) {
            return res.status(400).json({ error: 'Selecciona un canal para las notificaciones de pago' });
        }

        const patch = {
            updatedBy: req.session.user?.id || 'panel'
        };
        for (const key of [
            'enabled',
            'channelId',
            'sendToChannel',
            'sendDm',
            'mentionRoleId',
            'color',
            'titleTemplate',
            'descriptionTemplate',
            'footerTemplate',
            'layout',
            'labelSteam',
            'labelName',
            'labelEmail',
            'labelOrder',
            'labelAmount',
            'labelServer',
            'labelRcon',
            'labelDiscord',
            'labelGateway',
            'labelAuth',
            'labelPaymentType',
            'labelCard',
            'webhookSecret',
            'fieldMap'
        ]) {
            if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
        }
        if (body.rotateWebhookSecret === true) {
            patch.webhookSecret = require('crypto').randomBytes(24).toString('hex');
        }

        const config = await paymentReceiptStore.setConfig(guildId, patch);
        res.json({ success: true, config: paymentReceiptStore.publicConfig(config) });
    } catch (error) {
        console.error('Error guardando payment receipt config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de pagos' });
    }
});

app.post('/api/guild/:guildId/payment-receipt-send', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const body = req.body || {};
        const result = await paymentReceiptService.sendPaymentNotification(getBotClient(), guildId, body, {
            force: true,
            source: 'panel',
            sendToChannel: body.sendToChannel,
            sendDm: body.sendDm,
            channelId: body.channelId,
            overrides: {
                orderId: body.orderId,
                amount: body.amount,
                currency: body.currency,
                product: body.product,
                status: body.status,
                buyerName: body.buyerName,
                buyerDiscordId: body.buyerDiscordId || body.discordId,
                date: body.date,
                extra: body.extra,
                steam: body.steam || body.steamId,
                email: body.email || body.correo,
                server: body.server || body.servidor,
                rcon: body.rcon || body.rcon_log
            }
        });

        if (!result.ok) {
            const reasons = {
                disabled: 'El módulo de pagos está desactivado.',
                empty_receipt: 'Faltan datos del pago (producto, monto u orden).',
                no_channel: 'No hay canal configurado.',
                channel_invalid: 'El canal no es válido o el bot no tiene acceso.',
                guild_unavailable: 'El servidor no está disponible.',
                dm_user_not_found: 'No se encontró el usuario de Discord para el DM.',
                dm_closed: 'No se pudo enviar el DM (MD cerrados).',
                dm_missing_discord_id: 'Falta el Discord ID para enviar DM.',
                send_failed: 'No se pudo enviar la notificación.'
            };
            return res.status(400).json({
                error: reasons[result.reason] || 'No se pudo enviar la notificación de pago.',
                details: result
            });
        }

        res.json({
            success: true,
            channelSent: result.channelSent,
            dmSent: result.dmSent,
            errors: result.errors || [],
            receipt: result.receipt
        });
    } catch (error) {
        console.error('Error enviando payment receipt:', error);
        res.status(500).json({ error: 'Error al enviar la notificación de pago' });
    }
});

app.get('/api/guild/:guildId/gacha-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await gachaStore.getConfig(guildId);
        res.json(config || gachaStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo gacha config:', error);
        res.status(500).json({ error: 'Error al obtener configuración gacha' });
    }
});

app.post('/api/guild/:guildId/gacha-config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!hasAdminOrManageGuildPermission(userGuild)) {
            return res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        }

        const current = await gachaStore.getConfig(guildId);
        const config = normalizeGachaConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');
        if (config.enabled && !config.channelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal para activar gacha' });
        }

        const saved = await gachaStore.setConfig(guildId, config);
        res.json({ success: true, config: saved });
    } catch (error) {
        console.error('Error guardando gacha config:', error);
        res.status(500).json({ error: 'Error al guardar configuración gacha' });
    }
});

app.get('/api/guild/:guildId/gacha-stats', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const guild = getBotClient()?.guilds?.cache?.get(guildId) || null;
        const config = await gachaStore.getConfig(guildId);
        const stats = await gachaStore.getGuildStats(guildId);
        const top = await Promise.all((stats.topClaimers || []).slice(0, 15).map(async (item) => {
            const member = guild?.members?.cache?.get(item.userId)
                || await guild?.members?.fetch?.(item.userId).catch(() => null);
            const user = member?.user || getBotClient()?.users?.cache?.get(item.userId) || null;
            return {
                userId: item.userId,
                username: user?.username || `ID ${item.userId}`,
                tag: user?.tag || `ID ${item.userId}`,
                avatar: user?.displayAvatarURL?.({ dynamic: true, size: 128 }) || null,
                totalClaims: item.totalClaims || 0,
                totalRolls: item.totalRolls || 0,
                collectionCount: item.collectionCount || 0,
                coins: item.coins || 0,
                bestRarity: item.bestRarity || 'N'
            };
        }));

        res.json({
            success: true,
            config,
            stats: {
                ...stats,
                topClaimers: top
            }
        });
    } catch (error) {
        console.error('Error obteniendo gacha stats:', error);
        res.status(500).json({ error: 'Error al obtener estadísticas gacha' });
    }
});

app.get('/api/guild/:guildId/gacha-inventory', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const userId = String(req.query.userId || req.session.user?.id || '').trim();
        if (!userId) return res.status(400).json({ error: 'userId requerido' });

        const rarity = String(req.query.rarity || '').trim();
        const series = String(req.query.series || '').trim();
        const q = String(req.query.q || '').trim();
        const limit = Math.max(1, Math.min(500, Number.parseInt(`${req.query.limit || 100}`, 10) || 100));
        const inv = await gachaStore.listInventory(guildId, userId, { rarity, series, q, limit });
        res.json({ success: true, ...inv });
    } catch (error) {
        console.error('Error obteniendo inventario gacha:', error);
        res.status(500).json({ error: 'Error al obtener inventario gacha' });
    }
});

app.get('/api/guild/:guildId/gacha-market', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        await gachaStore.ensureGuildEconomyContent(guildId);
        const market = await gachaStore.getGuildMarket(guildId);
        res.json({ success: true, listings: market });
    } catch (error) {
        console.error('Error obteniendo mercado gacha:', error);
        res.status(500).json({ error: 'Error al obtener mercado gacha' });
    }
});

app.get('/api/guild/:guildId/gacha-shop', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        await gachaStore.ensureGuildEconomyContent(guildId);
        const config = await gachaStore.getConfig(guildId);
        const includeRemoved = String(req.query.includeRemoved || '') === '1'
            || String(req.query.includeRemoved || '') === 'true';
        const imageIds = await gachaStore.listGuildCatalogShopImageIds(guildId);
        const items = (await gachaStore.listShopCatalogForAdmin(guildId, config, { includeRemoved }))
            .slice(0, 250)
            .map((row) => ({
                ...row,
                catalogDbImage: imageIds.has(row.id)
            }));
        const visibleShop = await gachaStore.getShopCatalog(guildId, config);
        const bannedIds = await gachaStore.getGuildCatalogBannedIds(guildId);
        res.json({
            success: true,
            items,
            visibleShopCount: visibleShop.length,
            totalItems: items.length,
            removedFromCatalogCount: bannedIds.length,
            config
        });
    } catch (error) {
        console.error('Error obteniendo tienda gacha:', error);
        res.status(500).json({ error: 'Error al obtener catálogo de tienda' });
    }
});

function requireGuildShopManager(req, res) {
    const userGuild = req.session.guilds?.find((guild) => guild.id === req.params.guildId);
    if (!userGuild) {
        res.status(403).json({ error: 'No tienes acceso a este servidor' });
        return null;
    }
    if (!hasAdminOrManageGuildPermission(userGuild)) {
        res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        return null;
    }
    return userGuild;
}

function validateManagedShopRole(guildId, body = {}) {
    if (String(body.type || '') !== 'role' && body.roleId === undefined) return;
    const roleId = String(body.roleId || '').trim();
    const guild = getBotClient()?.guilds.cache.get(String(guildId));
    const role = guild?.roles.cache.get(roleId);
    if (!role) throw new CommunityShopError('INVALID_ROLE', 'El rol no existe en el servidor');
    if (!role.editable) throw new CommunityShopError('ROLE_NOT_MANAGEABLE', 'EyedBot no puede administrar ese rol');
}

app.get('/api/guild/:guildId/community-shop-products', requireAuth, requirePremium, async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        const products = await communityShop.listAdmin(req.params.guildId);
        return res.json({ success: true, products });
    } catch (error) {
        console.error('Error obteniendo productos comunitarios:', error);
        return res.status(500).json({ error: 'No se pudieron cargar los productos' });
    }
});

app.post('/api/guild/:guildId/community-shop-products', requireAuth, requirePremium, async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        validateManagedShopRole(req.params.guildId, req.body);
        const product = await communityShop.create(
            req.params.guildId,
            req.body,
            req.session.user?.id || 'web'
        );
        communityEventBus.appendAsync({
            guildId: req.params.guildId,
            type: 'shop.products_changed',
            scope: 'guild_public',
            payload: { productId: product.id }
        }, 'shop.products_changed');
        return res.status(201).json({ success: true, product });
    } catch (error) {
        if (error instanceof CommunityShopError) {
            return res.status(error.status).json({ error: error.message, code: error.code });
        }
        console.error('Error creando producto comunitario:', error);
        return res.status(500).json({ error: 'No se pudo crear el producto' });
    }
});

app.patch('/api/guild/:guildId/community-shop-products/:productId', requireAuth, requirePremium, async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        validateManagedShopRole(req.params.guildId, req.body);
        const product = await communityShop.update(
            req.params.guildId,
            req.params.productId,
            req.body,
            req.session.user?.id || 'web'
        );
        communityEventBus.appendAsync({
            guildId: req.params.guildId,
            type: 'shop.products_changed',
            scope: 'guild_public',
            payload: { productId: product.id }
        }, 'shop.products_changed');
        return res.json({ success: true, product });
    } catch (error) {
        if (error instanceof CommunityShopError) {
            return res.status(error.status).json({ error: error.message, code: error.code });
        }
        console.error('Error actualizando producto comunitario:', error);
        return res.status(500).json({ error: 'No se pudo actualizar el producto' });
    }
});

app.post('/api/guild/:guildId/community-shop-products/bulk-delete', requireAuth, requirePremium, async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        const rows = Array.isArray(req.body?.products) ? req.body.products : [];
        const products = rows
            .map((entry) => ({
                id: String(entry?.id || '').trim(),
                expectedVersion: entry?.expectedVersion
            }))
            .filter((entry) => entry.id)
            .slice(0, 100);
        if (!products.length) return res.status(400).json({ error: 'Selecciona al menos un producto' });

        const results = [];
        for (const product of products) {
            try {
                const removed = await communityShop.remove(
                    req.params.guildId,
                    product.id,
                    product.expectedVersion
                );
                deleteCommunityShopUploadIfOwned(removed.imageUrl);
                results.push({ id: product.id, ok: true });
            } catch (error) {
                results.push({
                    id: product.id,
                    ok: false,
                    error: error instanceof CommunityShopError ? error.message : 'No se pudo eliminar'
                });
            }
        }
        if (results.some((item) => item.ok)) {
            communityEventBus.appendAsync({
                guildId: req.params.guildId,
                type: 'shop.products_changed',
                scope: 'guild_public',
                payload: { bulkDeleted: results.filter((item) => item.ok).map((item) => item.id) }
            }, 'shop.products_changed');
        }
        return res.json({
            success: true,
            deleted: results.filter((item) => item.ok).length,
            failed: results.filter((item) => !item.ok).length,
            results
        });
    } catch (error) {
        console.error('Error en bulk-delete de tienda comunitaria:', error);
        return res.status(500).json({ error: 'No se pudieron eliminar los productos' });
    }
});

app.delete('/api/guild/:guildId/community-shop-products/:productId', requireAuth, requirePremium, async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        const hard = req.body?.hard === true || req.query.hard === '1' || req.query.hard === 'true';
        const expectedVersion = req.body?.expectedVersion;
        if (hard) {
            const result = await communityShop.remove(
                req.params.guildId,
                req.params.productId,
                expectedVersion
            );
            deleteCommunityShopUploadIfOwned(result.imageUrl);
            communityEventBus.appendAsync({
                guildId: req.params.guildId,
                type: 'shop.products_changed',
                scope: 'guild_public',
                payload: { productId: req.params.productId, deleted: true }
            }, 'shop.products_changed');
            return res.json({ success: true, deleted: true });
        }
        const result = await communityShop.archive(
            req.params.guildId,
            req.params.productId,
            expectedVersion,
            req.session.user?.id || 'web'
        );
        communityEventBus.appendAsync({
            guildId: req.params.guildId,
            type: 'shop.products_changed',
            scope: 'guild_public',
            payload: { productId: req.params.productId }
        }, 'shop.products_changed');
        return res.json({ success: true, ...result });
    } catch (error) {
        if (error instanceof CommunityShopError) {
            return res.status(error.status).json({ error: error.message, code: error.code });
        }
        console.error('Error eliminando producto comunitario:', error);
        return res.status(500).json({ error: 'No se pudo eliminar el producto' });
    }
});

app.post('/api/guild/:guildId/community-shop-upload', requireAuth, requirePremium, upload.single('imageFile'), async (req, res) => {
    try {
        if (!requireGuildShopManager(req, res)) return;
        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }
        if (file.buffer.length > 8 * 1024 * 1024) {
            return res.status(400).json({ error: 'La imagen no puede superar 8 MB' });
        }

        const previousUrl = String(req.body?.previousUrl || '').trim();
        const { uploadsDir, safeGuildId } = ensureCommunityShopUploadsDir(req.params.guildId);
        const baseName = sanitizeUploadName(path.parse(file.originalname || '').name || 'shop-item');
        const extension = extFromMimeOrName(file.mimetype, file.originalname);
        const fileName = `${Date.now()}_${baseName}${extension}`;
        const outputPath = path.join(uploadsDir, fileName);
        fs.writeFileSync(outputPath, file.buffer);
        const publicPath = `/uploads/community-shop/${safeGuildId}/${fileName}`;
        // Ruta relativa para panel + Discord (adjunto); publicUrl solo como hint.
        const imageUrl = publicPath;
        const publicUrl = buildPublicUploadUrl(req, publicPath);
        if (previousUrl && previousUrl !== imageUrl && previousUrl !== publicUrl) {
            deleteCommunityShopUploadIfOwned(previousUrl);
        }
        return res.json({ success: true, imageUrl, path: publicPath, publicUrl });
    } catch (error) {
        console.error('Error subiendo imagen de tienda comunitaria:', error);
        return res.status(500).json({ error: 'No se pudo subir la imagen' });
    }
});

app.post('/api/guild/:guildId/gacha-catalog/bulk-ban', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!hasAdminOrManageGuildPermission(userGuild)) {
            return res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        }
        const ids = Array.isArray(req.body?.characterIds)
            ? [...new Set(req.body.characterIds.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 200)
            : [];
        if (!ids.length) return res.status(400).json({ error: 'Selecciona al menos un objeto' });

        const results = [];
        for (const characterId of ids) {
            const result = await gachaStore.banGuildCatalogItem(guildId, characterId, req.session.user?.id || 'web');
            results.push({ characterId, ok: result.ok === true, reason: result.reason || null });
        }
        await gachaStore.ensureGuildEconomyContent(guildId);
        return res.json({
            success: true,
            banned: results.filter((item) => item.ok).length,
            failed: results.filter((item) => !item.ok).length,
            results
        });
    } catch (error) {
        console.error('Error en bulk-ban de catálogo gacha:', error);
        return res.status(500).json({ error: 'No se pudieron eliminar los objetos' });
    }
});

app.post('/api/guild/:guildId/gacha-catalog/:characterId', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, characterId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!hasAdminOrManageGuildPermission(userGuild)) {
            return res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        }

        const result = await gachaStore.setGuildCatalogItem(
            guildId,
            characterId,
            req.body || {},
            req.session.user?.id || 'web'
        );
        if (!result.ok) return res.status(400).json({ error: result.reason || 'No se pudo guardar el objeto' });

        await gachaStore.ensureGuildEconomyContent(guildId);
        res.json({ success: true, item: result.item });
    } catch (error) {
        console.error('Error guardando objeto del catálogo gacha:', error);
        res.status(500).json({ error: 'Error al guardar objeto del catálogo' });
    }
});

app.get('/api/guild/:guildId/gacha-catalog/:characterId/image', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, characterId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).end();

        const row = await gachaStore.resolveGuildCatalogShopImage(guildId, characterId);
        if (!row?.data?.length) return res.status(404).end();

        const mime = String(row.mime || 'image/png').split(';')[0].trim();
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Length', String(row.data.length));
        res.setHeader('Cache-Control', 'private, no-cache');
        return res.send(row.data);
    } catch (error) {
        console.error('Error sirviendo imagen de catálogo gacha:', error);
        return res.status(500).end();
    }
});

app.delete('/api/guild/:guildId/gacha-catalog/:characterId', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId, characterId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!hasAdminOrManageGuildPermission(userGuild)) {
            return res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        }

        const banFromShop = req.body?.ban === true
            || req.query.ban === '1'
            || req.query.ban === 'true'
            || req.query.mode === 'ban';

        const result = banFromShop
            ? await gachaStore.banGuildCatalogItem(guildId, characterId, req.session.user?.id || 'web')
            : await gachaStore.deleteGuildCatalogItem(guildId, characterId, req.session.user?.id || 'web');

        if (!result.ok) {
            const msg = result.reason === 'no_override'
                ? 'Este personaje no tiene personalización guardada en la base de datos.'
                : result.reason === 'item_not_found'
                    ? 'Personaje no encontrado en el catálogo global.'
                    : (result.reason || 'No se pudo eliminar');
            return res.status(400).json({ error: msg });
        }

        await gachaStore.ensureGuildEconomyContent(guildId);
        res.json({
            success: true,
            banned: banFromShop,
            item: result.item
        });
    } catch (error) {
        console.error('Error eliminando personalización del catálogo:', error);
        res.status(500).json({ error: 'Error al eliminar objeto del catálogo' });
    }
});

app.get('/api/guild/:guildId/gacha-leaderboard', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        const config = await gachaStore.getConfig(guildId);
        const profiles = await gachaStore.listGuildProfiles(guildId);
        const sorted = profiles.slice().sort((left, right) => {
            const coinsDelta = (right.coins || 0) - (left.coins || 0);
            if (coinsDelta !== 0) return coinsDelta;
            const claimsDelta = (right.totalClaims || 0) - (left.totalClaims || 0);
            if (claimsDelta !== 0) return claimsDelta;
            return (right.collectionCount || 0) - (left.collectionCount || 0);
        });
        const topCoins = Math.max(1, sorted[0]?.coins || 0);

        const leaderboard = await Promise.all(sorted.slice(0, 25).map(async (entry) => {
            const profile = await resolveGuildMemberProfile(guild, entry.userId);
            const coins = Number(entry.coins || 0);
            return {
                userId: entry.userId,
                username: profile.username || profile.tag || 'Usuario',
                tag: profile.tag || profile.username || `···${String(entry.userId).slice(-4)}`,
                avatar: profile.avatar,
                coins,
                totalClaims: Number(entry.totalClaims || 0),
                totalRolls: Number(entry.totalRolls || 0),
                collectionCount: Number(entry.collectionCount || 0),
                bestRarity: String(entry.bestRarity || 'N').toUpperCase(),
                progressPercent: Math.max(0, Math.min(100, Math.round((coins / topCoins) * 100)))
            };
        }));

        res.json({
            success: true,
            enabled: config?.economyEnabled === true || config?.enabled === true,
            totalTrackedUsers: profiles.length,
            leaderboard
        });
    } catch (error) {
        console.error('Error obteniendo leaderboard gacha:', error);
        res.status(500).json({ error: 'Error al obtener leaderboard gacha' });
    }
});

app.post('/api/guild/:guildId/gacha-market/list', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const userId = req.session.user?.id;
        if (!userId) return res.status(401).json({ error: 'No autenticado' });

        const itemUid = String(req.body?.itemUid || '').trim();
        const price = Number.parseInt(`${req.body?.price || 0}`, 10);
        const result = await gachaStore.createMarketListing(guildId, userId, itemUid, price);
        if (!result.ok) return res.status(400).json({ error: result.reason || 'No se pudo publicar' });
        res.json({ success: true, listing: result.listing });
    } catch (error) {
        console.error('Error creando listing gacha:', error);
        res.status(500).json({ error: 'Error al publicar listing' });
    }
});

app.post('/api/guild/:guildId/gacha-market/buy', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        const userId = req.session.user?.id;
        if (!userId) return res.status(401).json({ error: 'No autenticado' });

        const listingId = String(req.body?.listingId || '').trim();
        const result = await gachaStore.buyMarketListing(guildId, userId, listingId);
        if (!result.ok) return res.status(400).json({ error: result.reason || 'No se pudo comprar' });
        res.json({ success: true, purchased: result.listing });
    } catch (error) {
        console.error('Error comprando listing gacha:', error);
        res.status(500).json({ error: 'Error al comprar listing' });
    }
});

// ============================================================
// FREE GAMES (Epic Games / Steam)
// ============================================================

app.get('/api/guild/:guildId/free-games/config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await freeGamesStore.getFreeGamesConfig(guildId);
        res.json(config || freeGamesStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo free-games config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de juegos gratis' });
    }
});

app.post('/api/guild/:guildId/free-games/config', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await freeGamesStore.getFreeGamesConfig(guildId);
        const body = req.body || {};
        const config = freeGamesStore.normalizeConfig({
            ...current,
            enabled: body.enabled === true,
            channelId: String(body.channelId || '').trim(),
            mentionText: String(body.mentionText || '').slice(0, 300),
            sources: {
                epic: body?.sources?.epic !== false,
                steam: body?.sources?.steam !== false
            },
            minDiscount: body.minDiscount ?? current?.minDiscount,
            color: String(body.color || current.color || '4ccb81').replace('#', '').slice(0, 6),
            footerText: String(body.footerText || current.footerText || 'EyedBot · Juegos gratis').slice(0, 200),
            notifiedIds: current.notifiedIds || [],
            embedMessages: current.embedMessages || [],
            updatedBy: req.session.user?.id || 'unknown'
        });

        if (config.enabled && !config.channelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal de notificaciones' });
        }

        const saved = await freeGamesStore.setFreeGamesConfig(guildId, config);
        res.json({ success: true, config: saved });
    } catch (error) {
        console.error('Error guardando free-games config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de juegos gratis' });
    }
});

app.get('/api/guild/:guildId/free-games/preview', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const includeEpic = req.query.epic !== '0';
        const includeSteam = req.query.steam !== '0';
        const force = req.query.force === '1';
        const minDiscount = Math.max(0, Math.min(100, Number.parseInt(req.query.minDiscount, 10) || 100));

        const games = await freeGamesService.fetchAllFreeGames({ includeEpic, includeSteam, force, minDiscount });
        const audit = freeGamesService.getLastFreeGamesAudit();
        res.json({
            success: true,
            count: games.length,
            fetchedAt: audit?.fetchedAt || new Date().toISOString(),
            games,
            audit
        });
    } catch (error) {
        console.error('Error en free-games preview:', error);
        res.status(500).json({ error: 'No se pudieron cargar los juegos gratis' });
    }
});

app.post('/api/guild/:guildId/free-games/test', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const current = await freeGamesStore.getFreeGamesConfig(guildId);
        const body = req.body || {};
        const config = freeGamesStore.normalizeConfig({
            ...current,
            enabled: true,
            channelId: String(body.channelId || current.channelId || '').trim(),
            mentionText: String(body.mentionText || current.mentionText || '').slice(0, 300),
            sources: body.sources && typeof body.sources === 'object' ? body.sources : current.sources,
            color: String(body.color || current.color || '4ccb81').replace('#', '').slice(0, 6),
            footerText: String(body.footerText || current.footerText || 'EyedBot · Juegos gratis').slice(0, 200),
            notifiedIds: current.notifiedIds || [],
            updatedBy: req.session.user?.id || 'unknown'
        });

        if (!config.channelId) {
            return res.status(400).json({ error: 'Selecciona un canal antes de enviar la prueba' });
        }

        const channel = guild.channels.cache.get(config.channelId)
            || await guild.channels.fetch(config.channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return res.status(400).json({ error: 'Canal inválido' });
        }

        // Elegir un juego real si hay, si no armar uno demo
        const games = await freeGamesService.fetchAllFreeGames({
            includeEpic: config.sources.epic !== false,
            includeSteam: config.sources.steam !== false,
            minDiscount: config.minDiscount
        });
        const demo = games[0] || {
            id: 'demo_0',
            source: 'epic',
            sourceLabel: 'Epic Games',
            title: 'Juego de prueba',
            description: 'Este es un mensaje de prueba enviado desde el panel web. Un juego real aparecerá aquí cuando se detecte una promoción.',
            imageUrl: 'https://cdn2.unrealengine.com/egs-homepagepromoblade-tallpromomay2023-1920x1080-1920x1080-7e79fcf0b3a0.jpg',
            thumbnailUrl: '',
            originalPriceMinor: 2999,
            currency: 'EUR',
            originalPrice: '29,99 €',
            discountPercent: 100,
            endsAt: new Date(Date.now() + 5 * 86400000).toISOString(),
            isUpcoming: false,
            storeUrl: 'https://store.epicgames.com/es-ES/free-games',
            tags: ['Acción', 'Aventura'],
            publisher: 'EyedBot Studios'
        };

        const embed = freeGamesService.buildFreeGameEmbed(demo, config);

        await channel.send({
            content: `🧪 **Prueba de notificación**${config.mentionText ? `\n${config.mentionText}` : ''}`,
            embeds: [embed],
            allowedMentions: { parse: ['users', 'roles', 'everyone'] }
        });

        res.json({ success: true, sample: demo });
    } catch (error) {
        console.error('Error enviando free-games test:', error);
        res.status(500).json({ error: 'Error al enviar prueba' });
    }
});

app.post('/api/guild/:guildId/free-games/refresh-embeds', requireAuth, requirePremium, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const current = await freeGamesStore.getFreeGamesConfig(guildId);
        const body = req.body || {};
        const config = freeGamesStore.normalizeConfig({
            ...current,
            channelId: String(body.channelId || current.channelId || '').trim(),
            mentionText: String(body.mentionText ?? current.mentionText ?? '').slice(0, 300),
            sources: body.sources && typeof body.sources === 'object' ? body.sources : current.sources,
            color: String(body.color || current.color || '4ccb81').replace('#', '').slice(0, 6),
            footerText: String(body.footerText || current.footerText || 'EyedBot · Juegos gratis').slice(0, 200),
            notifiedIds: current.notifiedIds || [],
            embedMessages: current.embedMessages || [],
            updatedBy: req.session.user?.id || 'unknown'
        });

        if (!config.channelId) {
            return res.status(400).json({ error: 'Selecciona un canal de notificaciones' });
        }

        const channel = guild.channels.cache.get(config.channelId)
            || await guild.channels.fetch(config.channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return res.status(400).json({ error: 'Canal inválido' });
        }

        const perms = channel.permissionsFor(guild.members.me);
        if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'])) {
            return res.status(403).json({ error: 'El bot no tiene permisos para leer y editar mensajes en ese canal' });
        }

        const result = await freeGamesService.refreshFreeGameEmbedsInChannel(
            channel,
            config,
            getBotClient().user.id,
            { scanLimit: 100 }
        );

        const saved = await freeGamesStore.setFreeGamesConfig(guildId, {
            ...config,
            embedMessages: config.embedMessages || [],
            updatedAt: new Date().toISOString()
        });

        res.json({
            success: true,
            ...result,
            config: saved
        });
    } catch (error) {
        console.error('Error actualizando embeds free-games:', error);
        res.status(500).json({ error: error.message || 'No se pudieron actualizar los embeds' });
    }
});

// ============================================================
// CRUNCHYROLL ALERTS
// ============================================================

app.get('/api/guild/:guildId/crunchyroll/config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await crunchyrollStore.getCrunchyrollConfig(guildId);
        res.json(config || crunchyrollStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo crunchyroll config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de Crunchyroll' });
    }
});

app.post('/api/guild/:guildId/crunchyroll/config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await crunchyrollStore.getCrunchyrollConfig(guildId);
        const body = req.body || {};
        const prevBySeriesId = new Map((current.series || []).map((item) => [item.seriesId, item]));
        const incomingSeries = Array.isArray(body.series) ? body.series : current.series || [];
        const series = incomingSeries.map((item) => {
            const prev = prevBySeriesId.get(String(item?.seriesId || '').trim());
            return crunchyrollStore.defaultSeries({
                ...item,
                lastEpisodeId: item?.lastEpisodeId || prev?.lastEpisodeId || '',
                lastEpisodeNumber: item?.lastEpisodeNumber || prev?.lastEpisodeNumber || 0,
                lastPostedAt: item?.lastPostedAt || prev?.lastPostedAt || ''
            });
        });

        const config = crunchyrollStore.normalizeConfig({
            ...current,
            enabled: body.enabled === true,
            channelId: String(body.channelId || '').trim(),
            mentionText: String(body.mentionText || '').slice(0, 300),
            titleTemplate: String(body.titleTemplate || current.titleTemplate || '').slice(0, 200),
            descriptionTemplate: String(body.descriptionTemplate || current.descriptionTemplate || '').slice(0, 1500),
            color: String(body.color || current.color || 'f47521').replace('#', '').slice(0, 6),
            footerText: String(body.footerText || current.footerText || 'EyedBot · Crunchyroll').slice(0, 200),
            embedLargePreview: body.embedLargePreview !== false,
            notifyAllAnime: body.notifyAllAnime !== false,
            seenEpisodeIds: Array.isArray(current?.seenEpisodeIds) ? current.seenEpisodeIds : [],
            series,
            updatedBy: req.session.user?.id || 'unknown'
        });

        if (config.enabled && !config.channelId) {
            return res.status(400).json({ error: 'Debes seleccionar un canal de notificaciones' });
        }

        const activeSeries = (config.series || []).filter((item) => item.enabled !== false && item.seriesId);
        if (config.enabled && config.notifyAllAnime === false && !activeSeries.length) {
            return res.status(400).json({
                error: 'Activa "Todos los estrenos" o añade al menos una serie a seguir'
            });
        }

        const saved = await crunchyrollStore.setCrunchyrollConfig(guildId, config);
        res.json({ success: true, config: saved });
    } catch (error) {
        console.error('Error guardando crunchyroll config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de Crunchyroll' });
    }
});

app.get('/api/guild/:guildId/crunchyroll/search', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const q = String(req.query.q || '').trim();
        if (!q) return res.status(400).json({ error: 'Escribe un nombre o URL de serie' });

        const results = await crunchyrollService.searchSeries(q, 12);
        res.json({ success: true, results });
    } catch (error) {
        console.error('Error buscando en Crunchyroll:', error);
        res.status(500).json({ error: error.message || 'No se pudo buscar en Crunchyroll' });
    }
});

app.get('/api/guild/:guildId/crunchyroll/preview', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await crunchyrollStore.getCrunchyrollConfig(guildId);
        const upcoming = await crunchyrollService.fetchUpcomingEpisodes(12);
        res.json({
            success: true,
            config,
            upcoming,
            fetchedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error en crunchyroll preview:', error);
        res.status(500).json({ error: error.message || 'No se pudo cargar la vista previa de Crunchyroll' });
    }
});

app.post('/api/guild/:guildId/crunchyroll/test', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const current = await crunchyrollStore.getCrunchyrollConfig(guildId);
        const body = req.body || {};
        const config = crunchyrollStore.normalizeConfig({
            ...current,
            enabled: true,
            channelId: String(body.channelId || current.channelId || '').trim(),
            mentionText: String(body.mentionText || current.mentionText || '').slice(0, 300),
            titleTemplate: String(body.titleTemplate || current.titleTemplate || '').slice(0, 200),
            descriptionTemplate: String(body.descriptionTemplate || current.descriptionTemplate || '').slice(0, 1500),
            color: String(body.color || current.color || 'f47521').replace('#', '').slice(0, 6),
            footerText: String(body.footerText || current.footerText || 'EyedBot · Crunchyroll').slice(0, 200),
            embedLargePreview: body.embedLargePreview !== false,
            series: Array.isArray(body.series) ? body.series : current.series || [],
            updatedBy: req.session.user?.id || 'unknown'
        });

        if (!config.channelId) {
            return res.status(400).json({ error: 'Selecciona un canal antes de enviar la prueba' });
        }

        const tracked = (config.series || []).find((item) => item.enabled !== false && item.seriesId)
            || (config.series || [])[0];
        let series = tracked || {
            seriesId: 'DEMO',
            title: 'Solo Leveling',
            url: 'https://www.crunchyroll.com',
            imageUrl: ''
        };
        let episode = {
            episodeId: 'demo_ep',
            episodeNumber: 12,
            title: 'Episodio de prueba',
            seriesTitle: series.title,
            url: series.url || 'https://www.crunchyroll.com',
            imageUrl: series.imageUrl || '',
            seasonNumber: 2
        };

        if (tracked?.seriesId) {
            try {
                const latest = await crunchyrollService.getLatestEpisodeForSeries(tracked.seriesId);
                if (latest?.episodeId) {
                    episode = latest;
                    series = { ...tracked, title: latest.seriesTitle || tracked.title };
                }
            } catch {
                // demo fallback
            }
        }

        const posted = await crunchyrollService.postEpisodeAlert(getBotClient(), guildId, config, series, episode);
        if (!posted) {
            return res.status(400).json({ error: 'No se pudo publicar en el canal seleccionado' });
        }

        res.json({ success: true, sample: { series, episode } });
    } catch (error) {
        console.error('Error enviando crunchyroll test:', error);
        res.status(500).json({ error: error.message || 'Error al enviar prueba' });
    }
});

// ============================================================
// GENERADOR DE CANALES (plantillas)
// ============================================================

app.get('/api/guild/:guildId/channel-setup', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!canManageServerChannels(userGuild)) {
            return res.status(403).json({ error: 'Necesitas administrador, gestionar servidor o gestionar canales en Discord' });
        }
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'El bot no está en este servidor' });

        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me?.permissions?.has('ManageChannels')) {
            return res.status(403).json({ error: 'El bot necesita el permiso Â«Gestionar canalesÂ»' });
        }

        const templates = channelSetupTemplates.listTemplateSummaries();
        const conflictsByTemplate = {};
        for (const t of templates) {
            const payload = channelSetupTemplates.listConflicts(guild, t.id);
            if (payload.error) {
                conflictsByTemplate[t.id] = { error: payload.error };
            } else {
                conflictsByTemplate[t.id] = {
                    conflicts: payload.conflicts,
                    preview: payload.preview
                };
            }
        }

        res.json({ templates, conflictsByTemplate });
    } catch (error) {
        console.error('Error channel-setup GET:', error);
        res.status(500).json({ error: 'Error al cargar el generador de canales' });
    }
});

app.post('/api/guild/:guildId/channel-setup/apply', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!canManageServerChannels(userGuild)) {
            return res.status(403).json({ error: 'Necesitas administrador, gestionar servidor o gestionar canales en Discord' });
        }
        if (!getBotClient()) return res.status(503).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'El bot no está en este servidor' });

        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me?.permissions?.has('ManageChannels')) {
            return res.status(403).json({ error: 'El bot necesita el permiso Â«Gestionar canalesÂ»' });
        }

        const templateId = String(req.body?.templateId || 'standard');
        const skipExisting = req.body?.skipExisting !== false;

        if (!channelSetupTemplates.TEMPLATES[templateId]) {
            return res.status(400).json({
                success: false,
                error: 'Plantilla no válida',
                created: [],
                skipped: [],
                errors: []
            });
        }

        const result = await channelSetupTemplates.applyTemplate(guild, templateId, { skipExisting });

        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error channel-setup apply:', error);
        res.status(500).json({ error: error.message || 'Error al crear canales' });
    }
});

app.get('/api/guild/:guildId/leveling-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await levelingStore.getLevelingConfig(guildId);
        res.json(config || levelingStore.defaultConfig());
    } catch (error) {
        console.error('Error obteniendo leveling config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de niveles' });
    }
});

app.post('/api/guild/:guildId/leveling-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const current = await levelingStore.getLevelingConfig(guildId);
        const config = normalizeLevelingConfigInput(req.body || {}, current, req.session.user?.id || 'unknown');
        await levelingStore.setLevelingConfig(guildId, config);

        res.json({ success: true, config });
    } catch (error) {
        console.error('Error guardando leveling config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de niveles' });
    }
});

app.post('/api/guild/:guildId/leveling-boost', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const action = String(req.body?.action || 'start').trim().toLowerCase();
        const current = (await levelingStore.getLevelingConfig(guildId)) || levelingStore.defaultConfig();
        let config = { ...current };

        if (action === 'stop') {
            config.boostMultiplier = null;
            config.boostEndsAt = null;
            config.boostStartedAt = null;
            config.boostChannelId = '';
            config.boostMessage = '';
            config.updatedAt = new Date().toISOString();
            config.updatedBy = req.session.user?.id || 'panel';
            await levelingStore.setLevelingConfig(guildId, config);
            return res.json({ success: true, action: 'stop', config });
        }

        const multiplier = Math.max(1, Math.min(10, Number(req.body?.multiplier) || 2));
        const durationHours = Math.max(0.25, Math.min(168, Number(req.body?.durationHours) || 1));
        const endsAt = new Date(Date.now() + durationHours * 3600_000).toISOString();
        config.boostMultiplier = multiplier;
        config.boostEndsAt = endsAt;
        config.boostStartedAt = new Date().toISOString();
        config.boostChannelId = String(req.body?.channelId || '').trim();
        config.boostMessage = String(req.body?.message || '').slice(0, 500);
        config.updatedAt = new Date().toISOString();
        config.updatedBy = req.session.user?.id || 'panel';
        await levelingStore.setLevelingConfig(guildId, config);

        const channelId = config.boostChannelId;
        if (channelId && getBotClient()) {
            const channel = await getBotClient().channels.fetch(channelId).catch(() => null);
            if (channel?.isTextBased?.()) {
                const text = config.boostMessage
                    || `⚡ Boost de XP ×${multiplier} activo durante ${durationHours} h.`;
                await channel.send({ content: text }).catch(() => null);
            }
        }

        return res.json({
            success: true,
            action: 'start',
            boost: { multiplier, endsAt, durationHours },
            config
        });
    } catch (error) {
        console.error('Error en leveling-boost:', error);
        res.status(500).json({ error: error.message || 'Error al gestionar boost de XP' });
    }
});

app.get('/api/guild/:guildId/leveling-leaderboard', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const config = await levelingStore.getLevelingConfig(guildId);
        const users = await levelingStore.listGuildUsersMerged(guildId);

        const sortedUsers = users
            .sort((a, b) => (b.xp || 0) - (a.xp || 0))
            .slice(0, 25);

        const top = await Promise.all(sortedUsers.map(async (entry) => {
            const profile = await resolveGuildMemberProfile(guild, entry.userId);
            const progress = getProgress(entry.xp || 0, config?.difficulty || {});
            return {
                userId: entry.userId,
                username: profile.username || profile.tag || 'Usuario',
                tag: profile.tag || profile.username || `···${String(entry.userId).slice(-4)}`,
                avatar: profile.avatar,
                xp: entry.xp || 0,
                level: progress.level,
                messageCount: entry.messageCount || 0,
                voiceMinutes: entry.voiceMinutes || 0,
                progressPercent: progress.percent
            };
        }));

        res.json({
            enabled: config?.enabled === true,
            totalTrackedUsers: users.length,
            leaderboard: top
        });
    } catch (error) {
        console.error('Error obteniendo leaderboard de niveles:', error);
        res.status(500).json({ error: 'Error al obtener leaderboard de niveles' });
    }
});

app.get('/api/guild/:guildId/welcome-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await welcomeStore.getWelcomeConfig(guildId);
        const fallbackChannel = await welcomeStore.getWelcomeChannelId(guildId);

        if (!config) return res.json(buildDefaultGreetingConfig('welcome', fallbackChannel));

        if (!config.channelId && fallbackChannel) config.channelId = fallbackChannel;
        res.json(coerceWelcomeStyleForPanel(config));
    } catch (error) {
        console.error('Error obteniendo welcome config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de bienvenida' });
    }
});

app.post('/api/guild/:guildId/verify-image', requireAuth, upload.single('imageFile'), async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }

        const uploadsDir = ensureVerifyUploadsDir();
        const currentCfg = (await verifyStore.getVerifyConfig(guildId)) || {};
        const previousUrl = String(currentCfg.imageUrl || currentCfg.image_url || '').trim();
        deleteUploadDiskFile(previousUrl);

        const baseName = sanitizeUploadName(path.parse(file.originalname || '').name || `verify-${guildId}`);
        const extension = extFromMimeOrName(file.mimetype, file.originalname);
        const fileName = `${guildId}_${Date.now()}_${baseName}${extension}`;
        const outputPath = path.join(uploadsDir, fileName);

        fs.writeFileSync(outputPath, file.buffer);

        const publicPath = `/uploads/verify/${fileName}`;
        const nextCfg = {
            ...currentCfg,
            imageUrl: publicPath,
            image_url: publicPath,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        await verifyStore.setVerifyConfig(guildId, nextCfg);

        res.json({
            success: true,
            url: buildPublicUploadUrl(req, publicPath),
            path: publicPath,
            config: sanitizeVerifyConfigForPanel(nextCfg)
        });
    } catch (error) {
        console.error('Error subiendo imagen de verify:', error);
        res.status(500).json({ error: 'Error al subir imagen de verify' });
    }
});

app.get('/api/guild/:guildId/greeting-image/:slot', requireAuth, async (req, res) => {
    try {
        const rawGuildParam = String(req.params.guildId || '').trim();
        const guildId = greetingImageStore.rawDiscordGuildId(rawGuildParam) || rawGuildParam;
        const slot = greetingImageStore.normalizeSlot(req.params.slot);
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        let image = await greetingImageStore.getImage(guildId, slot);
        if (!image?.data?.length) {
            // Fallback: archivo en disco subido junto al API path
            const uploadsDir = ensureWelcomeUploadsDir();
            const prefix = `${guildId}_${slot}_`;
            try {
                const match = fs.readdirSync(uploadsDir)
                    .filter((name) => name.startsWith(prefix))
                    .sort()
                    .reverse()[0];
                if (match) {
                    const abs = path.join(uploadsDir, match);
                    const data = fs.readFileSync(abs);
                    const ext = path.extname(match).toLowerCase();
                    const mime = ext === '.png' ? 'image/png'
                        : ext === '.webp' ? 'image/webp'
                        : ext === '.gif' ? 'image/gif'
                        : 'image/jpeg';
                    image = { data, mime };
                }
            } catch {
                // noop
            }
        }
        if (!image?.data?.length) {
            return res.status(404).json({ error: 'Imagen no encontrada' });
        }

        res.setHeader('Content-Type', image.mime);
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.send(image.data);
    } catch (error) {
        console.error('Error sirviendo imagen greeting:', error);
        res.status(500).json({ error: 'Error al cargar la imagen' });
    }
});

app.post('/api/guild/:guildId/welcome-image', requireAuth, upload.single('imageFile'), async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }

        const slot = greetingImageStore.normalizeSlot(req.body?.slot || 'welcome');
        deleteWelcomeDiskImagesForSlot(guildId, slot);
        const storedDb = await greetingImageStore.setImage(guildId, slot, file.buffer, file.mimetype);

        const uploadsDir = ensureWelcomeUploadsDir();
        const baseName = sanitizeUploadName(path.parse(file.originalname || '').name || `welcome-${guildId}`);
        const extension = extFromMimeOrName(file.mimetype, file.originalname);
        const fileName = `${guildId}_${slot}_${Date.now()}_${baseName}${extension}`;
        const outputPath = path.join(uploadsDir, fileName);
        fs.writeFileSync(outputPath, file.buffer);

        const apiPath = greetingImageStore.buildApiPath(guildId, slot);
        const diskPublicPath = `/uploads/welcome/${fileName}`;
        // Si MySQL falla, el panel/Discord pueden usar el archivo en disco vía /uploads.
        const mediaPath = storedDb ? apiPath : diskPublicPath;
        const panelUrl = `${req.protocol}://${req.get('host')}${mediaPath}?t=${Date.now()}`;
        const publicUrl = buildPublicUploadUrl(req, mediaPath);

        const isGoodbye = slot === 'goodbye' || slot === 'goodbye_thumb';
        const getCfg = isGoodbye ? welcomeStore.getGoodbyeConfig : welcomeStore.getWelcomeConfig;
        const setCfg = isGoodbye ? welcomeStore.setGoodbyeConfig : welcomeStore.setWelcomeConfig;
        const currentCfg = (await getCfg(guildId)) || {};
        const nextCfg = {
            ...currentCfg,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        if (slot.endsWith('_thumb')) {
            nextCfg.thumbnailUrl = mediaPath;
            nextCfg.thumbnailMode = 'url';
        } else {
            nextCfg.imageUrl = mediaPath;
        }
        await setCfg(guildId, nextCfg);
        welcomeStore.invalidateConfigCache(guildId);

        if (!storedDb) {
            return res.status(200).json({
                success: true,
                warning: 'La imagen quedó en disco (/uploads) porque MySQL no la guardó. Revisa la DB cuando puedas.',
                path: mediaPath,
                url: panelUrl,
                publicUrl,
                storedInDb: false,
                storedOnDisk: true,
                config: nextCfg
            });
        }

        res.json({
            success: true,
            url: panelUrl,
            path: mediaPath,
            publicUrl,
            storedInDb: true,
            storedOnDisk: true,
            config: nextCfg
        });
    } catch (error) {
        console.error('Error subiendo imagen de bienvenida:', error);
        res.status(500).json({ error: 'Error al subir imagen de bienvenida' });
    }
});

app.delete('/api/guild/:guildId/welcome-image', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const slot = greetingImageStore.normalizeSlot(req.body?.slot || req.query?.slot || 'welcome');
        const isGoodbye = slot === 'goodbye' || slot === 'goodbye_thumb';
        const getCfg = isGoodbye ? welcomeStore.getGoodbyeConfig : welcomeStore.getWelcomeConfig;
        const setCfg = isGoodbye ? welcomeStore.setGoodbyeConfig : welcomeStore.setWelcomeConfig;

        await greetingImageStore.deleteImage(guildId, slot);
        deleteWelcomeDiskImagesForSlot(guildId, slot);

        const currentCfg = (await getCfg(guildId)) || {};
        const nextCfg = {
            ...currentCfg,
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };

        if (slot.endsWith('_thumb')) {
            nextCfg.thumbnailUrl = '';
        } else {
            nextCfg.imageUrl = '';
            nextCfg.image_url = '';
        }

        await setCfg(guildId, nextCfg);
        welcomeStore.invalidateConfigCache(guildId);

        res.json({ success: true, config: nextCfg });
    } catch (error) {
        console.error('Error eliminando imagen de bienvenida:', error);
        res.status(500).json({ error: 'Error al eliminar imagen de bienvenida' });
    }
});

app.delete('/api/guild/:guildId/verify-image', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const currentCfg = (await verifyStore.getVerifyConfig(guildId)) || {};
        const previousUrl = String(currentCfg.imageUrl || currentCfg.image_url || '').trim();
        const uploadPath = extractUploadPath(previousUrl) || (previousUrl.startsWith('/uploads/') ? previousUrl.split('?')[0] : '');

        if (uploadPath) {
            deleteUploadDiskFile(uploadPath);
        }

        const nextCfg = {
            ...currentCfg,
            imageUrl: '',
            image_url: '',
            updatedAt: new Date().toISOString(),
            updatedBy: req.session.user?.id || 'unknown'
        };
        await verifyStore.setVerifyConfig(guildId, nextCfg);

        res.json({ success: true, config: sanitizeVerifyConfigForPanel(nextCfg) });
    } catch (error) {
        console.error('Error eliminando imagen de verify:', error);
        res.status(500).json({ error: 'Error al eliminar imagen de verificación' });
    }
});

app.post('/api/guild/:guildId/gacha-catalog-upload', requireAuth, requirePremium, upload.single('imageFile'), async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!hasAdminOrManageGuildPermission(userGuild)) {
            return res.status(403).json({ error: 'Necesitas permisos de gestión en este servidor' });
        }

        const file = req.file;
        if (!file?.buffer) return res.status(400).json({ error: 'No se recibió ninguna imagen' });
        if (!String(file.mimetype || '').startsWith('image/')) {
            return res.status(400).json({ error: 'El archivo debe ser una imagen' });
        }

        const characterId = String(req.body?.characterId || '').trim();
        if (!characterId) {
            return res.status(400).json({ error: 'Selecciona la fila del catálogo antes de subir (falta characterId).' });
        }

        const existsInGlobal = gachaStore.getCharacterPool().some((c) => c.id === characterId);
        if (!existsInGlobal) {
            return res.status(400).json({ error: 'Personaje no encontrado en el catálogo global del bot.' });
        }

        const stored = await gachaStore.setGuildCatalogShopImageBlob(guildId, characterId, file.buffer, file.mimetype);
        const diskPath = gachaStore.writeGuildCatalogShopDiskImage(guildId, characterId, file.buffer, file.mimetype);
        if (!stored && !diskPath) {
            return res.status(500).json({ error: 'No se pudo guardar la imagen (Â¿MySQL conectada?).' });
        }

        const panelImagePath = `/api/guild/${guildId}/gacha-catalog/${encodeURIComponent(characterId)}/image?t=${Date.now()}`;

        let catalogSaved = false;
        let catalogSaveReason = '';
        let catalogSaveError = '';
        let result = { ok: true, item: null };
        if (stored) {
            result = await gachaStore.setGuildCatalogItem(
                guildId,
                characterId,
                { imageUrl: '' },
                req.session.user?.id || 'web'
            );
        }
        if (!result.ok) {
            if (stored) await gachaStore.deleteGuildCatalogShopImageBlob(guildId, characterId).catch(() => null);
            if (diskPath) gachaStore.deleteGuildCatalogShopDiskImage(guildId, characterId);
            catalogSaveReason = String(result.reason || 'save_failed');
            const reasons = {
                item_not_found: 'personaje_no_en_catalogo_global',
                empty_patch: 'sin_cambios',
                invalid_id: 'id_invalido'
            };
            catalogSaveError = reasons[catalogSaveReason] || catalogSaveReason;
            return res.status(400).json({
                success: false,
                error: catalogSaveError || catalogSaveReason,
                catalogSaveReason,
                catalogSaveError
            });
        }

        catalogSaved = result.ok && (!!stored || !!diskPath);
        await gachaStore.ensureGuildEconomyContent(guildId);

        const publicDiskUrl = diskPath ? buildPublicUploadUrl(req, diskPath) : '';

        res.json({
            success: true,
            storedInDb: !!stored,
            storedOnDisk: !!diskPath,
            url: panelImagePath,
            publicDiskUrl,
            catalogSaved,
            discordEmbedUnreachable: false
        });
    } catch (error) {
        console.error('Error subiendo imagen de catálogo gacha:', error);
        res.status(500).json({ error: 'Error al subir imagen del catálogo' });
    }
});

app.post('/api/guild/:guildId/welcome-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        if (!body.channelId) return res.status(400).json({ error: 'Debes seleccionar un canal de bienvenida' });

        const existing = await welcomeStore.getWelcomeConfig(guildId);
        const config = normalizeGreetingConfigInput(body, 'welcome', req.session.user?.id, existing);

        await welcomeStore.setWelcomeConfig(guildId, config);
        await welcomeStore.setWelcomeChannelId(guildId, config.channelId);
        welcomeStore.invalidateConfigCache(guildId);

        res.json({ success: true, config, storedInDb: true });
    } catch (error) {
        console.error('Error guardando welcome config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de bienvenida' });
    }
});

app.post('/api/guild/:guildId/welcome-test', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const cfg = await welcomeStore.getWelcomeConfig(guildId);
        const channelId = cfg?.channelId || await welcomeStore.getWelcomeChannelId(guildId);
        const channel = channelId ? guild.channels.cache.get(channelId) : null;
        if (!channel) return res.status(404).json({ error: 'Canal de bienvenida no encontrado' });

        const member = guild.members.cache.get(req.session.user?.id) || await guild.members.fetch(req.session.user?.id).catch(() => null);
        if (!member) return res.status(404).json({ error: 'No pude obtener tu usuario en este servidor' });

        const content = cfg?.mentionUser ? `<@${member.id}>` : undefined;
        const allowedMentions = cfg?.mentionUser ? { parse: ['users'] } : undefined;

        if (WELCOME_CARD_STYLE_ENABLED && cfg?.welcomeStyle === 'card') {
            const bg = await resolveWelcomeCardBackground(cfg.imageUrl, guildId);
            const buffer = await getWelcomeCardUtils().renderWelcomeCardPng({
                avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 256 }),
                backgroundUrl: bg.backgroundUrl || null,
                backgroundFilePath: bg.backgroundFilePath || null,
                backgroundBuffer: bg.backgroundBuffer || null,
                headline: applyWelcomeTemplate(cfg.title || 'Â¡Bienvenido!', member),
                displayName: applyWelcomeTemplate(cfg.cardNameTemplate || '{username}', member),
                subtitle: applyWelcomeTemplate(cfg.message || 'Â¡Hola {user}!', member),
                overlayText: applyWelcomeTemplate(cfg.cardOverlayText || '', member),
                overlayHex: cfg.cardOverlayColor || 'ffffff',
                fontKey: cfg.cardFontKey || 'system',
                plainUsername: member.user.username,
                cardLayout: getWelcomeCardUtils().mergeCardLayout(cfg.cardLayout),
                accentHex: cfg.cardAccentColor || '4ade80',
                titleHex: cfg.cardTitleColor || 'ffffff',
                nameHex: cfg.cardNameColor || 'f8fafc',
                subtitleHex: cfg.cardSubtitleColor || 'e2e8f0'
            });
            const file = new AttachmentBuilder(buffer, { name: 'bienvenida-preview.png' });
            await channel.send({ content, files: [file], allowedMentions });
            return res.json({ success: true, message: 'Prueba de bienvenida enviada' });
        }

        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
            .setColor(cfg?.color || '7c4dff')
            .setTitle(applyWelcomeTemplate(cfg?.title || 'Â¡Bienvenido!', member))
            .setDescription(applyWelcomeTemplate(cfg?.message || 'Â¡Hola {user}!', member));

        if (cfg?.footer) embed.setFooter({ text: applyWelcomeTemplate(cfg.footer, member) });
        const files = [];
        if (cfg?.imageUrl) await applyWelcomeMediaToEmbed(embed, cfg.imageUrl, files, guild, 'image');
        if (cfg?.thumbnailMode === 'avatar') embed.setThumbnail(member.user.displayAvatarURL({ dynamic: true }));
        else if (cfg?.thumbnailMode === 'url' && cfg?.thumbnailUrl) {
            await applyWelcomeMediaToEmbed(embed, cfg.thumbnailUrl, files, guild, 'thumbnail');
        }

        await channel.send({ content, embeds: [embed], files, allowedMentions });

        res.json({ success: true, message: 'Prueba de bienvenida enviada' });
    } catch (error) {
        console.error('Error enviando welcome test:', error);
        res.status(500).json({ error: 'Error al enviar prueba de bienvenida' });
    }
});

app.post('/api/guild/:guildId/welcome-card-preview', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const body = req.body || {};
        const member = guild.members.cache.get(req.session.user?.id) || await guild.members.fetch(req.session.user?.id).catch(() => null);
        const stub = previewWelcomeMemberStub(guild, req.session.user);

        const tplMember = member || stub;
        const avatarUrl = member
            ? member.user.displayAvatarURL({ extension: 'png', size: 256 })
            : sessionUserAvatarUrl(req.session.user);
        const plainUser = member ? member.user.username : (req.session.user?.username || 'Usuario');
        const nameTpl = String(body.cardNameTemplate != null ? body.cardNameTemplate : '{username}').trim() || '{username}';

        const bg = await resolveWelcomeCardBackground(body.imageUrl, guildId);
        const titleRaw = String(body.title != null ? body.title : '').trim();
        const messageRaw = String(body.message != null ? body.message : '').trim();
        const subtitleTpl =
            messageRaw || 'Â¡Hola {user}! Bienvenido a **{server}**. Eres el miembro #{memberCount}.';

        const hasResolvedHeadline = body.previewHeadline != null && String(body.previewHeadline).trim() !== '';
        const hasResolvedName = body.previewDisplayName != null && String(body.previewDisplayName).trim() !== '';
        const hasResolvedSub = body.previewSubtitle != null && String(body.previewSubtitle).trim() !== '';
        const hasResolvedOverlay = body.previewOverlay != null && String(body.previewOverlay).trim() !== '';

        const headline = hasResolvedHeadline
            ? String(body.previewHeadline)
            : applyWelcomeTemplate(titleRaw || 'Â¡Bienvenido!', tplMember);
        const displayName = hasResolvedName
            ? String(body.previewDisplayName)
            : applyWelcomeTemplate(nameTpl, tplMember);
        const subtitle = hasResolvedSub
            ? String(body.previewSubtitle)
            : applyWelcomeTemplate(subtitleTpl, tplMember);
        const overlayText = hasResolvedOverlay
            ? String(body.previewOverlay)
            : applyWelcomeTemplate(String(body.cardOverlayText || ''), tplMember);

        const buffer = await getWelcomeCardUtils().renderWelcomeCardPng({
            avatarUrl,
            backgroundUrl: bg.backgroundUrl || null,
            backgroundFilePath: bg.backgroundFilePath || null,
            backgroundBuffer: bg.backgroundBuffer || null,
            headline,
            displayName,
            subtitle,
            overlayText,
            overlayHex: sanitizeHexColor6(body.cardOverlayColor, 'ffffff'),
            fontKey: ['system', 'serif', 'mono', 'rounded', 'elegant', 'impact', 'trebuchet'].includes(String(body.cardFontKey || '').toLowerCase())
                ? String(body.cardFontKey).toLowerCase()
                : 'system',
            plainUsername: plainUser,
            cardLayout: getWelcomeCardUtils().mergeCardLayout(body.cardLayout),
            accentHex: sanitizeHexColor6(body.cardAccentColor, '4ade80'),
            titleHex: sanitizeHexColor6(body.cardTitleColor, 'ffffff'),
            nameHex: sanitizeHexColor6(body.cardNameColor, 'f8fafc'),
            subtitleHex: sanitizeHexColor6(body.cardSubtitleColor, 'e2e8f0'),
            omitText: body.omitText === true || body.omitText === 'true' || body.previewMode === 'layout',
            omitBackground: body.omitBackground === true || body.omitBackground === 'true' || body.previewMode === 'layout'
        });

        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(buffer);
    } catch (error) {
        console.error('Error generando vista previa de tarjeta de bienvenida:', error);
        res.status(500).json({ error: 'Error al generar la vista previa' });
    }
});

app.get('/api/guild/:guildId/goodbye-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const config = await welcomeStore.getGoodbyeConfig(guildId);
        const fallbackChannel = await welcomeStore.getGoodbyeChannelId(guildId);

        if (!config) return res.json(buildDefaultGreetingConfig('goodbye', fallbackChannel));

        if (!config.channelId && fallbackChannel) config.channelId = fallbackChannel;
        res.json(config);
    } catch (error) {
        console.error('Error obteniendo goodbye config:', error);
        res.status(500).json({ error: 'Error al obtener configuración de despedida' });
    }
});

app.post('/api/guild/:guildId/goodbye-config', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const body = req.body || {};
        if (!body.channelId) return res.status(400).json({ error: 'Debes seleccionar un canal de despedida' });

        const existing = await welcomeStore.getGoodbyeConfig(guildId);
        const config = normalizeGreetingConfigInput(body, 'goodbye', req.session.user?.id, existing);

        await welcomeStore.setGoodbyeConfig(guildId, config);
        await welcomeStore.setGoodbyeChannelId(guildId, config.channelId);
        welcomeStore.invalidateConfigCache(guildId);

        res.json({ success: true, config, storedInDb: true });
    } catch (error) {
        console.error('Error guardando goodbye config:', error);
        res.status(500).json({ error: 'Error al guardar configuración de despedida' });
    }
});

app.post('/api/guild/:guildId/goodbye-test', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const cfg = await welcomeStore.getGoodbyeConfig(guildId);
        const channelId = cfg?.channelId || await welcomeStore.getGoodbyeChannelId(guildId);
        const channel = channelId ? guild.channels.cache.get(channelId) : null;
        if (!channel) return res.status(404).json({ error: 'Canal de despedida no encontrado' });

        const member = guild.members.cache.get(req.session.user?.id) || await guild.members.fetch(req.session.user?.id).catch(() => null);
        if (!member) return res.status(404).json({ error: 'No pude obtener tu usuario en este servidor' });

        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
            .setColor(cfg?.color || 'ff5f9e')
            .setTitle(applyWelcomeTemplate(cfg?.title || 'Hasta pronto', member))
            .setDescription(applyWelcomeTemplate(cfg?.message || '{username} ha salido de {server}.', member));

        if (cfg?.footer) embed.setFooter({ text: applyWelcomeTemplate(cfg.footer, member) });
        const files = [];
        if (cfg?.imageUrl) await applyWelcomeMediaToEmbed(embed, cfg.imageUrl, files, guild, 'image');
        if (cfg?.thumbnailMode === 'avatar') embed.setThumbnail(member.user.displayAvatarURL({ dynamic: true }));
        else if (cfg?.thumbnailMode === 'url' && cfg?.thumbnailUrl) {
            await applyWelcomeMediaToEmbed(embed, cfg.thumbnailUrl, files, guild, 'thumbnail');
        }

        const content = cfg?.mentionUser ? `<@${member.id}>` : null;
        const allowedMentions = cfg?.mentionUser ? { parse: ['users'] } : undefined;
        await channel.send({ content, embeds: [embed], files, allowedMentions });

        res.json({ success: true, message: 'Prueba de despedida enviada' });
    } catch (error) {
        console.error('Error enviando goodbye test:', error);
        res.status(500).json({ error: 'Error al enviar prueba de despedida' });
    }
});

// Ruta para enviar embeds (o editar uno existente del bot si llega messageId)
app.post('/api/send-embed', requireAuth, upload.fields([{ name: 'imageFile', maxCount: 1 }, { name: 'thumbnailFile', maxCount: 1 }]), async (req, res) => {
    try {
        const { guildId, channelId } = req.body;
        const rawMessageId = String(req.body?.messageId || req.body?.targetMessageId || '').trim();
        const embedRaw = req.body?.embed;
        const embed = typeof embedRaw === 'string' ? JSON.parse(embedRaw) : embedRaw;

        if (!embed || typeof embed !== 'object') {
            return res.status(400).json({ error: 'Payload de embed inválido' });
        }

        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const safeGuildId = String(guildId || '').trim();
        const guilds = await syncSessionGuilds(req, { force: true });
        if (!isOwnerUser(req.session?.user) && !sessionGuildAllowsManagement(guilds, safeGuildId)) {
            return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
        }

        const guild = getBotClient().guilds.cache.get(safeGuildId) || await getBotClient().guilds.fetch(safeGuildId).catch(() => null);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        const channel =
            guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
        if (!channel || !channel.isTextBased()) {
            return res.status(404).json({ error: 'Canal no encontrado o no admite mensajes' });
        }

        // Crear embed usando discord.js
        const { EmbedBuilder } = require('discord.js');
        const discordEmbed = new EmbedBuilder();
        const tpl = (value) => applyGuildEmbedText(value, { guild });

        if (embed.title) discordEmbed.setTitle(tpl(embed.title));
        if (embed.description) discordEmbed.setDescription(tpl(embed.description));
        if (embed.color) discordEmbed.setColor(embed.color);
        if (embed.footer) discordEmbed.setFooter({ text: tpl(embed.footer) });
        if (embed.timestamp) discordEmbed.setTimestamp();
        if (embed.author) {
            discordEmbed.setAuthor({
                name: tpl(embed.author.name || ''),
                iconURL: embed.author.iconURL,
                url: embed.author.url
            });
        }
        if (embed.fields && Array.isArray(embed.fields)) {
            embed.fields.forEach(field => {
                if (field.name && field.value) {
                    discordEmbed.addFields({
                        name: tpl(field.name),
                        value: tpl(field.value),
                        inline: field.inline || false
                    });
                }
            });
        }

        const files = [];
        const imageUpload = req.files?.imageFile?.[0];
        const thumbnailUpload = req.files?.thumbnailFile?.[0];
        const stamp = Date.now();

        // Nombres seguros: EmbedBuilder exige que attachment:// sea una URL válida (sin espacios/comas).
        const embedAttachmentName = (file, fallbackBase) => {
            const ext = extFromMimeOrName(file?.mimetype, file?.originalname);
            const base = sanitizeUploadName(
                path.basename(String(file?.originalname || fallbackBase), path.extname(String(file?.originalname || '')))
            ) || fallbackBase;
            return `${base}${ext}`;
        };

        // Preferir archivo subido: Discord lo sirve como adjunto (no depende del host del panel).
        if (imageUpload?.buffer) {
            const imageName = embedAttachmentName(imageUpload, `embed_image_${stamp}`);
            files.push({ attachment: imageUpload.buffer, name: imageName });
            discordEmbed.setImage(`attachment://${imageName}`);
        } else if (embed.image) {
            const resolved = await resolveEmbedImageForDiscord(embed.image, `embed_image_${stamp}`);
            if (resolved?.mode === 'attachment') {
                files.push({ attachment: resolved.data, name: resolved.name });
                discordEmbed.setImage(`attachment://${resolved.name}`);
            } else if (resolved?.mode === 'url') {
                discordEmbed.setImage(resolved.url);
            }
        }

        if (thumbnailUpload?.buffer) {
            const thumbName = embedAttachmentName(thumbnailUpload, `embed_thumb_${stamp}`);
            files.push({ attachment: thumbnailUpload.buffer, name: thumbName });
            discordEmbed.setThumbnail(`attachment://${thumbName}`);
        } else if (embed.thumbnail) {
            const resolved = await resolveEmbedImageForDiscord(embed.thumbnail, `embed_thumb_${stamp}`);
            if (resolved?.mode === 'attachment') {
                files.push({ attachment: resolved.data, name: resolved.name });
                discordEmbed.setThumbnail(`attachment://${resolved.name}`);
            } else if (resolved?.mode === 'url') {
                discordEmbed.setThumbnail(resolved.url);
            }
        }

        const hasFiles = files.length > 0;
        const requiredPerms = hasFiles ? ['SendMessages', 'EmbedLinks', 'AttachFiles'] : ['SendMessages', 'EmbedLinks'];
        if (!channel.permissionsFor(guild.members.me)?.has(requiredPerms)) {
            return res.status(403).json({ error: 'El bot no tiene permisos en este canal' });
        }

        if (rawMessageId) {
            if (!/^\d{10,25}$/.test(rawMessageId)) {
                return res.status(400).json({ error: 'ID de mensaje inválido' });
            }

            const message = await channel.messages.fetch(rawMessageId).catch(() => null);
            if (!message) {
                return res.status(404).json({ error: 'No se encontró el mensaje en ese canal (revisa el ID y el canal)' });
            }
            if (message.author.id !== getBotClient().user.id) {
                return res.status(400).json({ error: 'Solo se pueden editar mensajes enviados por el bot' });
            }

            await message.edit({
                embeds: [discordEmbed],
                files: hasFiles ? files : []
            });

            console.log(`[Embed] ${req.session.user.username} editó mensaje ${rawMessageId} en ${guild.name}/${channel.name}`);

            return res.json({
                success: true,
                updated: true,
                messageId: message.id,
                message: 'Mensaje actualizado correctamente'
            });
        }

        await channel.send({ embeds: [discordEmbed], files });

        console.log(`[Embed] ${req.session.user.username} envió un embed en ${guild.name}/${channel.name}`);

        res.json({ success: true, updated: false, message: 'Embed enviado correctamente' });
    } catch (error) {
        console.error('Error enviando embed:', error);
        res.status(500).json({ error: error.message || 'Error al enviar embed' });
    }
});

app.post('/api/guild/:guildId/nuke', requireOwner, async (req, res) => {
    try {
        const guildId = String(req.params.guildId || '').trim();
        if (!guildId) {
            return res.status(400).json({ error: 'Falta el servidor objetivo' });
        }
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        let guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            try {
                guild = await getBotClient().guilds.fetch(guildId);
            } catch {
                return res.status(404).json({ error: 'Servidor no encontrado' });
            }
        }

        const actorTag = req.session.user?.username
            ? `${req.session.user.username} (panel web)`
            : 'owner (panel web)';
        const result = await executeGuildNuke(guild, getBotClient(), actorTag);

        console.log(`[Nuke] ${actorTag} ejecutó nuke en ${guild.name} (${guild.id})`);
        return res.json({
            success: true,
            message: 'Nuke completado.',
            ...result
        });
    } catch (error) {
        const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
        console.error('Error ejecutando nuke desde el panel web:', error);
        return res.status(statusCode).json({ error: error.message || 'Error al ejecutar nuke' });
    }
});

app.post('/api/send-owner-attachment', requireOwner, handleOwnerAttachmentUpload, async (req, res) => {
    const uploadedPath = req.file?.path || '';
    try {
        const { guildId, channelId } = req.body || {};
        if (!guildId || !channelId) {
            return res.status(400).json({ error: 'Faltan servidor o canal' });
        }
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }
        if (!req.file) {
            return res.status(400).json({ error: 'No se recibió ningún archivo' });
        }

        let guild = getBotClient().guilds.cache.get(String(guildId));
        if (!guild) {
            try {
                guild = await getBotClient().guilds.fetch(String(guildId));
            } catch {
                return res.status(404).json({ error: 'Servidor no encontrado' });
            }
        }

        let channel = guild.channels.cache.get(String(channelId));
        if (!channel) {
            try {
                channel = await guild.channels.fetch(String(channelId));
            } catch {
                return res.status(404).json({ error: 'Canal no encontrado' });
            }
        }

        if (!channel.isTextBased()) {
            return res.status(400).json({ error: 'El canal no admite mensajes de texto' });
        }

        const requiredPerms = ['ViewChannel', 'SendMessages', 'AttachFiles'];
        if (!channel.permissionsFor(guild.members.me)?.has(requiredPerms)) {
            return res.status(403).json({ error: 'El bot no tiene permisos para adjuntar archivos en este canal' });
        }

        const displayName = req.file.originalname || path.basename(uploadedPath);
        const attachment = new AttachmentBuilder(uploadedPath, { name: displayName });
        await channel.send({ files: [attachment] });

        console.log(`[OwnerAttachment] ${req.session.user?.username || 'owner'} envió archivo en ${guild.name}/${channel.name}`);
        return res.json({ success: true, message: 'Archivo enviado correctamente' });
    } catch (error) {
        console.error('Error enviando adjunto owner:', error);
        return res.status(500).json({ error: error.message || 'Error al enviar archivo' });
    } finally {
        if (uploadedPath) {
            fs.promises.unlink(uploadedPath).catch(() => {});
        }
    }
});

app.get('/api/embed-templates/:guildId', requireAuth, (req, res) => {
    try {
        const { guildId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const store = readTemplateStore();
        const list = Array.isArray(store.guilds[guildId]) ? store.guilds[guildId] : [];
        res.json(list);
    } catch (error) {
        console.error('Error listando plantillas de embed:', error);
        res.status(500).json({ error: 'Error al listar plantillas' });
    }
});

app.post('/api/embed-templates', requireAuth, upload.fields([
    { name: 'imageFile', maxCount: 1 },
    { name: 'thumbnailFile', maxCount: 1 }
]), (req, res) => {
    try {
        const guildId = String(req.body?.guildId || '').trim();
        const name = req.body?.name;
        const embedRaw = req.body?.embed;
        const embed = typeof embedRaw === 'string' ? JSON.parse(embedRaw) : embedRaw;
        if (!guildId || !name || !embed || typeof embed !== 'object') {
            return res.status(400).json({ error: 'Datos incompletos para guardar plantilla' });
        }

        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const cleanName = String(name).trim().slice(0, 80);
        if (!cleanName) return res.status(400).json({ error: 'Nombre de plantilla inválido' });

        const imageUpload = req.files?.imageFile?.[0];
        const thumbnailUpload = req.files?.thumbnailFile?.[0];
        if (imageUpload?.buffer) {
            if (!String(imageUpload.mimetype || '').startsWith('image/')) {
                return res.status(400).json({ error: 'La imagen principal debe ser un archivo de imagen' });
            }
            embed.image = persistEmbedTemplateAsset(req, guildId, imageUpload, 'image');
        }
        if (thumbnailUpload?.buffer) {
            if (!String(thumbnailUpload.mimetype || '').startsWith('image/')) {
                return res.status(400).json({ error: 'La miniatura debe ser un archivo de imagen' });
            }
            embed.thumbnail = persistEmbedTemplateAsset(req, guildId, thumbnailUpload, 'thumb');
        }

        const store = readTemplateStore();
        if (!Array.isArray(store.guilds[guildId])) store.guilds[guildId] = [];

        const existingIndex = store.guilds[guildId].findIndex((t) => String(t.name).toLowerCase() === cleanName.toLowerCase());
        const previousEmbed = existingIndex >= 0 ? store.guilds[guildId][existingIndex].embed : null;
        const template = {
            id: existingIndex >= 0 ? store.guilds[guildId][existingIndex].id : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: cleanName,
            guildId,
            createdBy: req.session.user?.id || 'unknown',
            updatedAt: new Date().toISOString(),
            embed
        };

        if (existingIndex >= 0) {
            store.guilds[guildId][existingIndex] = template;
        } else {
            store.guilds[guildId].push(template);
        }

        if (previousEmbed) {
            const previousAssets = collectEmbedTemplateAssetUrls(previousEmbed);
            const nextAssets = collectEmbedTemplateAssetUrls(embed);
            const orphaned = previousAssets.filter((asset) => !nextAssets.includes(asset));
            deleteEmbedTemplateAssets(orphaned);
        }

        writeTemplateStore(store);
        res.json({ success: true, template });
    } catch (error) {
        console.error('Error guardando plantilla de embed:', error);
        res.status(500).json({ error: 'Error al guardar plantilla' });
    }
});

app.delete('/api/embed-templates/:guildId/:templateId', requireAuth, (req, res) => {
    try {
        const { guildId, templateId } = req.params;
        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const store = readTemplateStore();
        const list = Array.isArray(store.guilds[guildId]) ? store.guilds[guildId] : [];
        const removed = list.find((t) => t.id === templateId);
        const next = list.filter((t) => t.id !== templateId);
        store.guilds[guildId] = next;
        writeTemplateStore(store);
        if (removed?.embed) deleteEmbedTemplateAssets(collectEmbedTemplateAssetUrls(removed.embed));
        res.json({ success: true });
    } catch (error) {
        console.error('Error eliminando plantilla de embed:', error);
        res.status(500).json({ error: 'Error al eliminar plantilla' });
    }
});

// Ruta para obtener estadísticas del bot
app.get('/api/stats', requireAuth, (req, res) => {
    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Estadisticas disponibles solo para el creador' });
    }

    if (!getBotClient()) {
        return res.status(500).json({ error: 'Bot no disponible' });
    }

    const rawPing = Number(getBotClient().ws?.ping);
    const normalizedPing = Number.isFinite(rawPing) && rawPing >= 0 ? Math.round(rawPing) : null;

    const stats = {
        guilds: Array.from(getBotClient().guilds.cache.values())
            .filter((guild) => !mainBotGuildControl.isHiddenFromPanel(String(guild.id)))
            .length,
        users: getBotClient().users.cache.size,
        channels: getBotClient().channels.cache.size,
        uptime: getBotClient().uptime,
        ping: normalizedPing,
        commands: getBotClient().commands?.size || 0,
        memory: process.memoryUsage(),
        nodeVersion: process.version,
        platform: process.platform
    };

    res.json(stats);
});

// Almacenar logs recientes
const recentLogs = [];
const MAX_LOGS = 500;

// Interceptar console.log para capturar logs
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

function addLog(level, message) {
    const logEntry = {
        timestamp: new Date().toISOString(),
        level,
        message: typeof message === 'string' ? message : JSON.stringify(message)
    };
    recentLogs.push(logEntry);
    if (recentLogs.length > MAX_LOGS) {
        recentLogs.shift();
    }
}

console.log = function(...args) {
    originalLog.apply(console, args);
    addLog('info', args.join(' '));
};

console.error = function(...args) {
    originalError.apply(console, args);
    addLog('error', args.join(' '));
};

console.warn = function(...args) {
    originalWarn.apply(console, args);
    addLog('warn', args.join(' '));
};

// Ruta para obtener logs
app.get('/api/logs', requireAuth, (req, res) => {
    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Logs disponibles solo para el creador' });
    }

    const limit = parseInt(req.query.limit) || 100;
    const level = req.query.level;
    
    let logs = recentLogs.slice(-limit);
    if (level) {
        logs = logs.filter(log => log.level === level);
    }
    
    res.json(logs.reverse());
});

// Server-Sent Events para logs en tiempo real
app.get('/api/logs/stream', requireAuth, (req, res) => {
    if (!isOwnerUser(req.session.user)) {
        return res.status(403).json({ error: 'Logs en tiempo real disponibles solo para el creador' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    
    const sendLog = (log) => {
        res.write(`data: ${JSON.stringify(log)}\n\n`);
    };
    
    // Enviar logs recientes
    recentLogs.slice(-50).reverse().forEach(sendLog);
    
    // Interceptar nuevos logs
    const logListener = (log) => {
        sendLog(log);
    };
    
    // Agregar listener temporal
    const originalAddLog = addLog;
    const originalAddLogRef = addLog;
    
    req.on('close', () => {
        // Limpiar cuando el cliente se desconecta
    });
});

// Ruta para obtener lista de comandos
app.get('/api/commands', (req, res) => {
    if (!getBotClient() || !getBotClient().commands) {
        return res.status(500).json({ error: 'Bot no disponible' });
    }

    const fs = require('fs');
    const path = require('path');
    const commandsPath = path.join(__dirname, '..', 'src', 'commands');
    
    const commands = Array.from(getBotClient().commands.values()).map(cmd => {
        // Intentar obtener la categoría de la ruta del archivo
        let category = 'other';
        
        // Buscar el archivo del comando en las carpetas
        try {
            const categories = ['config', 'fun', 'moderation', 'music', 'utility'];
            for (const cat of categories) {
                const catPath = path.join(commandsPath, cat);
                if (fs.existsSync(catPath)) {
                    const files = fs.readdirSync(catPath);
                    if (files.includes(`${cmd.data.name}.js`)) {
                        category = cat;
                        break;
                    }
                }
            }
        } catch (e) {
            // Si no se puede determinar, usar 'other'
            console.error('Error determinando categoría:', e);
        }
        
        return {
            name: cmd.data.name,
            description: cmd.data.description || 'Sin descripción',
            category: category,
            options: (cmd.data.options || []).map(opt => ({
                name: opt.name,
                description: opt.description || 'Sin descripción',
                type: opt.type,
                required: opt.required || false
            }))
        };
    });

    res.json(commands);
});

// Ruta para obtener información detallada del servidor
app.get('/api/guild/:guildId/info', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        if (!sessionGuildAllowsManagement(req.session.guilds, guildId)) {
            return res.status(403).json({ error: 'No tienes acceso a este servidor' });
        }

        const owner = await resolveGuildOwnerProfile(guild);

        const guildAgeDays = Math.max(1, Math.ceil((Date.now() - guild.createdTimestamp) / 86400000));
        const trackedUsers = await levelingStore.listGuildUsersMerged(guildId);
        const activeTrackedUsers = trackedUsers.filter((entry) => Number.parseInt(entry.messageCount || 0, 10) > 0 || Number.parseInt(entry.voiceMinutes || 0, 10) > 0);

        const totalTrackedMessages = activeTrackedUsers.reduce((sum, entry) => sum + (Number.parseInt(entry.messageCount || 0, 10) || 0), 0);
        const totalTrackedVoiceMinutes = activeTrackedUsers.reduce((sum, entry) => sum + (Number.parseInt(entry.voiceMinutes || 0, 10) || 0), 0);

        const topMessageEntry = activeTrackedUsers.reduce((best, entry) => {
            const value = Number.parseInt(entry.messageCount || 0, 10) || 0;
            if (!best || value > best.value) {
                return { userId: entry.userId, value };
            }
            return best;
        }, null);

        const topVoiceEntry = activeTrackedUsers.reduce((best, entry) => {
            const value = Number.parseInt(entry.voiceMinutes || 0, 10) || 0;
            if (!best || value > best.value) {
                return { userId: entry.userId, value };
            }
            return best;
        }, null);

        const rankedEntries = activeTrackedUsers
            .map((entry) => {
                const messageCount = Number.parseInt(entry.messageCount || 0, 10) || 0;
                const voiceMinutes = Number.parseInt(entry.voiceMinutes || 0, 10) || 0;
                return {
                    id: entry.userId,
                    messageCount,
                    voiceMinutes,
                    score: messageCount + voiceMinutes
                };
            })
            .sort((a, b) => {
                if (b.score !== a.score) return b.score - a.score;
                if (b.messageCount !== a.messageCount) return b.messageCount - a.messageCount;
                return b.voiceMinutes - a.voiceMinutes;
            });

        const leaderboardUserIds = new Set(
            rankedEntries.slice(0, 12).map((entry) => String(entry.id))
        );
        if (topMessageEntry?.userId) leaderboardUserIds.add(String(topMessageEntry.userId));
        if (topVoiceEntry?.userId) leaderboardUserIds.add(String(topVoiceEntry.userId));
        const memberProfiles = await resolveGuildMemberProfilesMap(guild, [...leaderboardUserIds]);

        const topActiveUsers = rankedEntries.slice(0, 8).map((entry) => {
            const profile = memberProfiles.get(String(entry.id));
            return {
                id: entry.id,
                tag: profile?.tag || resolveGuildUserTag(guild, entry.id),
                username: profile?.username || profile?.tag || resolveGuildUserTag(guild, entry.id),
                avatar: profile?.avatar || resolveGuildUserAvatar(guild, entry.id),
                messageCount: entry.messageCount,
                voiceMinutes: entry.voiceMinutes,
                score: entry.score
            };
        });

        const guildActivity = await guildActivityStore.getGuildActivity(guildId);
        const activityDaily = guildActivity?.daily || {};
        const last7Days = buildLast7DaysTimeline(activityDaily);
        const weeklyTimeline = buildWeeklyTimeline(guild.createdAt, activityDaily);

        const peakJoinsDay = summarizePeakDay(activityDaily, 'joins');
        const peakLeavesDay = summarizePeakDay(activityDaily, 'leaves');

        const voiceChannels = guild.channels.cache.filter((c) => c.type === 2);
        let liveVoiceUsers = 0;
        let topVoiceChannel = null;

        voiceChannels.forEach((channel) => {
            const users = channel.members.filter((m) => !m.user?.bot).size;
            liveVoiceUsers += users;
            if (!topVoiceChannel || users > topVoiceChannel.users) {
                topVoiceChannel = {
                    id: channel.id,
                    name: channel.name,
                    users
                };
            }
        });

        const textChannelSnapshots = guild.channels.cache
            .filter((c) => c.type === 0 || c.type === 5)
            .map((channel) => sanitizeChannelSnapshot(channel))
            .sort((a, b) => a.position - b.position)
            .slice(0, 12);

        const voiceChannelSnapshots = guild.channels.cache
            .filter((c) => c.type === 2 || c.type === 13)
            .map((channel) => sanitizeChannelSnapshot(channel))
            .sort((a, b) => {
                if (b.userCount !== a.userCount) return b.userCount - a.userCount;
                return a.position - b.position;
            })
            .slice(0, 12);

        const categorySnapshots = guild.channels.cache
            .filter((c) => c.type === 4)
            .map((channel) => sanitizeChannelSnapshot(channel))
            .sort((a, b) => a.position - b.position)
            .slice(0, 12);

        const rolesDetailed = guild.roles.cache.map(role => ({
            id: role.id,
            name: role.name,
            color: role.hexColor,
            position: role.position,
            members: role.members.size,
            users: role.members
                .map((member) => ({
                    id: member.id,
                    tag: member.user?.tag || member.displayName || `Usuario ${String(member.id).slice(-4)}`,
                    avatar: typeof member.displayAvatarURL === 'function'
                        ? member.displayAvatarURL({ dynamic: true, size: 128 })
                        : (typeof member.user?.displayAvatarURL === 'function'
                            ? member.user.displayAvatarURL({ dynamic: true, size: 128 })
                            : null)
                }))
                .sort((a, b) => a.tag.localeCompare(b.tag, 'es'))
                .slice(0, 30)
        })).sort((a, b) => b.position - a.position);

        const textLeaders = [...topActiveUsers]
            .sort((a, b) => {
                if (b.messageCount !== a.messageCount) return b.messageCount - a.messageCount;
                return b.voiceMinutes - a.voiceMinutes;
            })
            .slice(0, 6);

        const voiceLeaders = [...topActiveUsers]
            .sort((a, b) => {
                if (b.voiceMinutes !== a.voiceMinutes) return b.voiceMinutes - a.voiceMinutes;
                return b.messageCount - a.messageCount;
            })
            .slice(0, 6);

        const nonBotMembers = guild.members.cache.filter((member) => !member.user?.bot).size;
        const botMembers = guild.members.cache.filter((member) => member.user?.bot).size;

        const info = {
            id: guild.id,
            name: guild.name,
            icon: guild.iconURL({ dynamic: true, size: 256 }),
            owner: {
                id: owner.id || guild.ownerId,
                tag: owner.tag,
                avatar: owner.avatar
                    ? owner.avatar.replace('size=128', 'size=256')
                    : null
            },
            memberCount: guild.memberCount,
            channelCount: guild.channels.cache.size,
            roleCount: guild.roles.cache.size,
            createdAt: guild.createdAt.toISOString(),
            features: guild.features,
            verificationLevel: guild.verificationLevel,
            premiumTier: guild.premiumTier,
            premiumSubscriptionCount: guild.premiumSubscriptionCount || 0,
            members: {
                humans: nonBotMembers,
                bots: botMembers
            },
            channels: {
                text: guild.channels.cache.filter(c => c.type === 0).size,
                voice: guild.channels.cache.filter(c => c.type === 2).size,
                category: guild.channels.cache.filter(c => c.type === 4).size,
                items: {
                    text: textChannelSnapshots,
                    voice: voiceChannelSnapshots,
                    category: categorySnapshots
                }
            },
            roles: rolesDetailed,
            emojis: guild.emojis.cache.size,
            stickers: guild.stickers?.cache?.size || 0,
            activity: {
                ageDays: guildAgeDays,
                trackedUsers: activeTrackedUsers.length,
                trackingStartedAt: guildActivity?.trackingStartedAt || null,
                messages: {
                    totalTracked: totalTrackedMessages,
                    avgPerDay: Number((totalTrackedMessages / guildAgeDays).toFixed(2)),
                    topUser: {
                        id: topMessageEntry?.userId || null,
                        tag: topMessageEntry?.userId
                            ? (memberProfiles.get(String(topMessageEntry.userId))?.tag
                                || resolveGuildUserTag(guild, topMessageEntry.userId))
                            : 'N/A',
                        count: topMessageEntry?.value || 0
                    },
                    leaders: textLeaders
                },
                voice: {
                    totalMinutes: totalTrackedVoiceMinutes,
                    avgMinutesPerDay: Number((totalTrackedVoiceMinutes / guildAgeDays).toFixed(2)),
                    avgHoursPerDay: Number(((totalTrackedVoiceMinutes / guildAgeDays) / 60).toFixed(2)),
                    topUser: {
                        id: topVoiceEntry?.userId || null,
                        tag: topVoiceEntry?.userId
                            ? (memberProfiles.get(String(topVoiceEntry.userId))?.tag
                                || resolveGuildUserTag(guild, topVoiceEntry.userId))
                            : 'N/A',
                        minutes: topVoiceEntry?.value || 0
                    },
                    live: {
                        currentUsers: liveVoiceUsers,
                        topChannel: topVoiceChannel,
                        channels: voiceChannelSnapshots.filter((channel) => channel.userCount > 0).slice(0, 8)
                    },
                    leaders: voiceLeaders
                },
                memberFlow: {
                    totalJoins: Number.parseInt(guildActivity?.totals?.joins || 0, 10) || 0,
                    totalLeaves: Number.parseInt(guildActivity?.totals?.leaves || 0, 10) || 0,
                    net: (Number.parseInt(guildActivity?.totals?.joins || 0, 10) || 0) - (Number.parseInt(guildActivity?.totals?.leaves || 0, 10) || 0),
                    peakJoinsDay,
                    peakLeavesDay,
                    last7Days
                },
                timeline: {
                    daily: last7Days,
                    weekly: weeklyTimeline
                },
                topUsers: topActiveUsers
            }
        };

        res.json(info);
    } catch (error) {
        console.error('Error obteniendo información del servidor:', error);
        res.status(500).json({ error: 'Error al obtener información del servidor' });
    }
});

// Ruta para ejecutar comandos de moderación
app.post('/api/moderate', requireAuth, async (req, res) => {
    try {
        const { guildId, action, userId, reason } = req.body;
        const safeGuildId = String(guildId || '').trim();
        const safeUserId = String(userId || '').trim();
        if (!safeGuildId || !safeUserId || !action) {
            return res.status(400).json({ error: 'Faltan parámetros obligatorios' });
        }

        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guilds = await syncSessionGuilds(req, { force: true });
        if (!isOwnerUser(req.session?.user) && !sessionGuildAllowsManagement(guilds, safeGuildId)) {
            return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
        }

        const guild = getBotClient().guilds.cache.get(safeGuildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me) {
            return res.status(500).json({ error: 'No se pudo validar permisos del bot' });
        }

        const member = await guild.members.fetch(safeUserId).catch(() => null);
        if (!member) {
            return res.status(404).json({ error: 'Usuario no encontrado' });
        }
        if (member.id === guild.ownerId) {
            return res.status(403).json({ error: 'No se puede moderar al dueño del servidor' });
        }

        const moderator = req.session.user.username;
        const actionReason = reason || `Moderado por ${moderator} desde el panel web`;
        const durationMs = Math.max(0, Number.parseInt(req.body.duration, 10) || 0);
        const maxTimeoutMs = 28 * 24 * 60 * 60 * 1000;

        let result;
        switch (action) {
            case 'kick':
                if (!me.permissions.has('KickMembers') || !member.kickable) {
                    return res.status(403).json({ error: 'El bot no puede expulsar a este usuario' });
                }
                await member.kick(actionReason);
                result = { success: true, message: `Usuario ${member.user.tag} expulsado` };
                break;
            case 'ban':
                if (durationMs > 0 && durationMs <= maxTimeoutMs) {
                    if (!me.permissions.has('ModerateMembers') || !member.moderatable) {
                        return res.status(403).json({ error: 'El bot no puede aplicar timeout a este usuario' });
                    }
                    await member.timeout(durationMs, actionReason);
                    result = { success: true, message: `Usuario ${member.user.tag} restringido temporalmente` };
                } else {
                    if (!me.permissions.has('BanMembers') || !member.bannable) {
                        return res.status(403).json({ error: 'El bot no puede banear a este usuario' });
                    }
                    await member.ban({ reason: actionReason });
                    result = { success: true, message: `Usuario ${member.user.tag} baneado` };
                }
                break;
            case 'timeout':
                if (!me.permissions.has('ModerateMembers') || !member.moderatable) {
                    return res.status(403).json({ error: 'El bot no puede aplicar timeout a este usuario' });
                }
                await member.timeout(durationMs > 0 ? durationMs : 600000, actionReason);
                result = { success: true, message: `Usuario ${member.user.tag} silenciado` };
                break;
            case 'removeTimeout':
                if (!me.permissions.has('ModerateMembers') || !member.moderatable) {
                    return res.status(403).json({ error: 'El bot no puede remover timeout a este usuario' });
                }
                await member.timeout(null);
                result = { success: true, message: `Timeout removido de ${member.user.tag}` };
                break;
            default:
                return res.status(400).json({ error: 'Acción no válida' });
        }

        console.log(`[Moderación] ${moderator} ejecutó ${action} en ${member.user.tag} en ${guild.name}`);
        res.json(result);
    } catch (error) {
        console.error('Error en moderación:', error);
        res.status(500).json({ error: 'Error al ejecutar acción de moderación' });
    }
});

// Ruta para obtener información de música
app.get('/api/guild/:guildId/music', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        // Intentar obtener información del sistema de música
        const musicSystem = getBotClient().musicSystem;
        if (!musicSystem) {
            return res.json({ 
                playing: false, 
                message: 'Sistema de música no disponible' 
            });
        }

        const queue = musicSystem.getQueue(guildId);
        if (!queue || !queue.current) {
            return res.json({ 
                playing: false,
                queue: [],
                current: null
            });
        }

        res.json({
            playing: true,
            current: {
                title: queue.current.title,
                url: queue.current.url,
                thumbnail: queue.current.thumbnail,
                duration: queue.current.duration,
                requestedBy: queue.current.requestedBy
            },
            queue: queue.songs.slice(1).map(song => ({
                title: song.title,
                url: song.url,
                duration: song.duration,
                requestedBy: song.requestedBy
            })),
            queueLength: queue.songs.length
        });
    } catch (error) {
        console.error('Error obteniendo información de música:', error);
        res.status(500).json({ error: 'Error al obtener información de música' });
    }
});

// Ruta para controlar música
app.post('/api/guild/:guildId/music/control', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { action } = req.body;
        
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        const musicSystem = getBotClient().musicSystem;
        if (!musicSystem) {
            return res.status(500).json({ error: 'Sistema de música no disponible' });
        }

        // Simular interacción para el sistema de música
        const fakeInteraction = {
            guild: guild,
            member: guild.members.cache.get(req.session.user.id),
            reply: async (options) => {
                return { success: true };
            },
            deferReply: async () => {},
            editReply: async () => {}
        };

        let result;
        switch (action) {
            case 'pause':
                await musicSystem.handleMusicControl(fakeInteraction, 'pause');
                result = { success: true, message: 'Reproducción pausada' };
                break;
            case 'resume':
                await musicSystem.handleMusicControl(fakeInteraction, 'resume');
                result = { success: true, message: 'Reproducción reanudada' };
                break;
            case 'skip':
                await musicSystem.handleMusicControl(fakeInteraction, 'skip');
                result = { success: true, message: 'Canción saltada' };
                break;
            case 'stop':
                await musicSystem.handleMusicControl(fakeInteraction, 'stop');
                result = { success: true, message: 'Reproducción detenida' };
                break;
            case 'shuffle':
                await musicSystem.handleMusicControl(fakeInteraction, 'shuffle');
                result = { success: true, message: 'Cola mezclada' };
                break;
            default:
                return res.status(400).json({ error: 'Acción no válida' });
        }

        res.json(result);
    } catch (error) {
        console.error('Error controlando música:', error);
        res.status(500).json({ error: error.message || 'Error al controlar música' });
    }
});

// Ruta para buscar miembros
app.get('/api/guild/:guildId/members', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const query = req.query.q || '';
        
        if (!getBotClient()) {
            return res.status(500).json({ error: 'Bot no disponible' });
        }

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).json({ error: 'Servidor no encontrado' });
        }

        try {
            // Evita que la UI se quede cargando si Discord/API tarda demasiado.
            const fetchPromise = guild.members.fetch().catch(() => null);
            await Promise.race([
                fetchPromise,
                timeoutAfter(7000, 'guild.members.fetch timeout')
            ]);
        } catch (error) {
            console.warn(`⚠️ members fetch fallback (${guildId}):`, error.message);
        }
        
        let members = Array.from(guild.members.cache.values())
            .filter(m => !m.user.bot)
            .map(m => ({
                id: m.user.id,
                username: m.user.username,
                discriminator: m.user.discriminator,
                tag: m.user.tag,
                avatar: m.user.displayAvatarURL({ dynamic: true }),
                joinedAt: m.joinedAt?.toISOString(),
                roles: m.roles.cache.map(r => ({ id: r.id, name: r.name, color: r.hexColor }))
            }));

        if (query) {
            const lowerQuery = query.toLowerCase();
            members = members.filter(m => 
                m.username.toLowerCase().includes(lowerQuery) ||
                m.tag.toLowerCase().includes(lowerQuery)
            );
        }

        res.json(members.slice(0, 50));
    } catch (error) {
        console.error('Error obteniendo miembros:', error);
        res.status(500).json({ error: 'Error al obtener miembros' });
    }
});

app.get('/api/guild/:guildId/bans', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const userGuild = req.session.guilds?.find((g) => g.id === guildId);
        if (!userGuild) return res.status(403).json({ error: 'No tienes acceso a este servidor' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });

        const bans = await guild.bans.fetch().catch(() => null);
        if (!bans) return res.status(500).json({ error: 'No se pudo obtener la lista de baneos' });

        const rows = Array.from(bans.values()).slice(0, 200).map((ban) => ({
            userId: ban.user?.id || '',
            username: ban.user?.username || '',
            tag: ban.user?.tag || '',
            reason: ban.reason || ''
        }));

        res.json(rows);
    } catch (error) {
        console.error('Error obteniendo baneados:', error);
        res.status(500).json({ error: 'Error al obtener baneados' });
    }
});

app.post('/api/guild/:guildId/unban', requireAuth, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { userId, reason } = req.body || {};
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });
        if (!userId) return res.status(400).json({ error: 'Falta userId' });

        const guild = getBotClient().guilds.cache.get(guildId);
        if (!guild) return res.status(404).json({ error: 'Servidor no encontrado' });
        const me = guild.members.me || await guild.members.fetch(getBotClient().user.id).catch(() => null);
        if (!me || !me.permissions.has('BanMembers')) {
            return res.status(403).json({ error: 'El bot no tiene permisos para desbanear en este servidor' });
        }

        const moderator = req.session.user?.username || 'staff-web';
        const unbanReason = String(reason || `Desbaneado por ${moderator} desde panel web`).slice(0, 500);
        await guild.members.unban(String(userId), unbanReason);

        res.json({ success: true, message: 'Usuario desbaneado correctamente' });
    } catch (error) {
        console.error('Error desbaneando usuario:', error);
        res.status(500).json({ error: 'Error al desbanear usuario' });
    }
});

const tempRolesService = require('../src/utils/temp-roles-service');

app.get('/api/guild/:guildId/temp-roles', requireAuth, async (req, res) => {
    try {
        const guildId = String(req.params.guildId || '').trim();
        if (!guildId) return res.status(400).json({ error: 'Falta guildId' });
        const guilds = await syncSessionGuilds(req, { force: false });
        if (!isOwnerUser(req.session?.user) && !sessionGuildAllowsManagement(guilds, guildId)) {
            return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
        }
        const assignments = tempRolesService.listAssignments(guildId);
        res.json({ assignments });
    } catch (error) {
        console.error('Error listando roles temporales:', error);
        res.status(500).json({ error: 'Error al listar roles temporales' });
    }
});

app.post('/api/guild/:guildId/temp-roles', requireAuth, async (req, res) => {
    try {
        const guildId = String(req.params.guildId || '').trim();
        const body = req.body || {};
        const userId = String(body.userId || '').trim();
        const roleId = String(body.roleId || '').trim();
        const days = body.days;
        const reason = String(body.reason || '').trim();
        if (!guildId || !userId || !roleId) {
            return res.status(400).json({ error: 'Faltan userId o roleId' });
        }
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guilds = await syncSessionGuilds(req, { force: true });
        if (!isOwnerUser(req.session?.user) && !sessionGuildAllowsManagement(guilds, guildId)) {
            return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
        }

        const assignment = await tempRolesService.assignTempRole(getBotClient(), {
            guildId,
            userId,
            roleId,
            days,
            reason,
            createdBy: req.session?.user?.username || 'panel'
        });
        res.json({ ok: true, assignment });
    } catch (error) {
        console.error('Error asignando rol temporal:', error);
        res.status(400).json({ error: error.message || 'No se pudo asignar el rol temporal' });
    }
});

app.delete('/api/guild/:guildId/temp-roles/:assignmentId', requireAuth, async (req, res) => {
    try {
        const guildId = String(req.params.guildId || '').trim();
        const assignmentId = String(req.params.assignmentId || '').trim();
        if (!guildId || !assignmentId) return res.status(400).json({ error: 'Faltan parametros' });
        if (!getBotClient()) return res.status(500).json({ error: 'Bot no disponible' });

        const guilds = await syncSessionGuilds(req, { force: true });
        if (!isOwnerUser(req.session?.user) && !sessionGuildAllowsManagement(guilds, guildId)) {
            return res.status(403).json({ error: 'No tienes permisos para gestionar este servidor' });
        }

        const current = tempRolesService.listAssignments(guildId).find((item) => item.id === assignmentId);
        if (!current) return res.status(404).json({ error: 'Asignacion no encontrada' });

        const assignment = await tempRolesService.revokeTempRole(getBotClient(), assignmentId, {
            reason: `Revocado por ${req.session?.user?.username || 'panel'} desde el panel`
        });
        res.json({ ok: true, assignment });
    } catch (error) {
        console.error('Error revocando rol temporal:', error);
        res.status(400).json({ error: error.message || 'No se pudo quitar el rol temporal' });
    }
});

const COMMUNITY_GUILD_ID = String(process.env.DISCORD_GUILD_ID || process.env.GUILD_ID || '').trim();
const communityMemberSnapshots = new Map();
const communityMemberSnapshotLoads = new Map();
const COMMUNITY_MEMBER_SNAPSHOT_TTL_MS = 60_000;

function invalidateCommunityMemberSnapshot(guildId) {
    if (guildId) communityMemberSnapshots.delete(String(guildId));
}

async function communityHumanMembers(guild) {
    const guildId = String(guild.id);
    const cached = communityMemberSnapshots.get(guildId);
    if (cached && cached.expiresAt > Date.now()) return cached.members;
    const cachedMembers = Array.from(guild.members.cache.values()).filter((member) => !member.user?.bot);
    if (cachedMembers.length) {
        communityMemberSnapshots.set(guildId, {
            members: cachedMembers,
            expiresAt: Date.now() + COMMUNITY_MEMBER_SNAPSHOT_TTL_MS
        });
        return cachedMembers;
    }
    if (communityMemberSnapshotLoads.has(guildId)) return communityMemberSnapshotLoads.get(guildId);
    const load = guild.members.fetch()
        .then((members) => Array.from(members.values()).filter((member) => !member.user?.bot))
        .then((members) => {
            communityMemberSnapshots.set(guildId, {
                members,
                expiresAt: Date.now() + COMMUNITY_MEMBER_SNAPSHOT_TTL_MS
            });
            return members;
        })
        .finally(() => communityMemberSnapshotLoads.delete(guildId));
    communityMemberSnapshotLoads.set(guildId, load);
    return load;
}

const communityWrapped = createWrappedService({ memberView: communityMemberView });
const communityWrappedScheduler = createWrappedScheduler({
    guildId: COMMUNITY_GUILD_ID,
    wrapped: communityWrapped
});

function communityError(res, status, code, message) {
    return res.status(status).json({
        error: { code, message },
        requestId: res.locals.communityRequestId
    });
}

app.use('/api/community', (req, res, next) => {
    res.locals.communityRequestId = String(req.headers['x-request-id'] || crypto.randomUUID());
    res.set('X-Request-Id', res.locals.communityRequestId);
    res.set('Cache-Control', 'no-store');
    const originalJson = res.json.bind(res);
    res.json = (payload) => {
        if (res.statusCode >= 400 && typeof payload?.error === 'string') {
            return originalJson({
                error: { code: 'COMMUNITY_REQUEST_FAILED', message: payload.error },
                requestId: res.locals.communityRequestId
            });
        }
        return originalJson(payload);
    };
    next();
});

async function requireCommunityService(req, res, next) {
    if (req.communityIdentity) return next();
    const expected = String(process.env.COMMUNITY_API_KEY || '').trim();
    const signingSecret = String(process.env.COMMUNITY_SIGNING_SECRET || '').trim();
    if (!expected) {
        return communityError(res, 503, 'SERVICE_NOT_CONFIGURED', 'API comunitaria no configurada');
    }
    if (!signingSecret) {
        return communityError(res, 503, 'SIGNING_NOT_CONFIGURED', 'Firma comunitaria no configurada');
    }
    const provided = bearerToken(req.headers.authorization);
    if (!safeSecretEqual(provided, expected)) {
        return communityError(res, 401, 'INVALID_SERVICE_CREDENTIALS', 'Credenciales de servicio inválidas');
    }
    const signedRequest = {
        method: req.method,
        path: req.originalUrl,
        body: req.rawJsonBody || '',
        userId: req.headers['x-community-user-id'],
        timestamp: req.headers['x-community-timestamp'],
        nonce: req.headers['x-community-nonce'],
        signature: req.headers['x-community-signature']
    };
    const verification = verifyCommunitySignature(signedRequest, signingSecret);
    if (!verification.ok) {
        return communityError(res, 401, verification.reason.toUpperCase(), 'Identidad comunitaria inválida');
    }
    try {
        const freshNonce = await consumeCommunityNonce(
            verification.userId, signedRequest.nonce, signedRequest.timestamp
        );
        if (!freshNonce) {
            return communityError(res, 409, 'NONCE_REPLAYED', 'La solicitud ya fue utilizada');
        }
        const access = await requireCommunityMember(verification.userId);
        if (access.error) {
            return communityError(res, access.status, 'MEMBERSHIP_REQUIRED', access.error);
        }
        req.communityIdentity = { userId: verification.userId, ...access };
        return next();
    } catch (error) {
        console.error('Error validando acceso comunitario:', error?.message || error);
        return communityError(res, 503, 'ACCESS_VALIDATION_FAILED', 'No se pudo validar el acceso comunitario');
    }
}

function communityLimiterKey(req) {
    return communityRateLimitKey(
        req.communityIdentity?.userId,
        bearerToken(req.headers.authorization)
    );
}

const communityRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Math.max(10, Number.parseInt(process.env.COMMUNITY_RATE_LIMIT_PER_MINUTE || '120', 10) || 120),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: communityLimiterKey,
    handler: (req, res) => communityError(res, 429, 'RATE_LIMITED', 'Demasiadas solicitudes comunitarias')
});

const communityMutationRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Math.max(5, Number.parseInt(process.env.COMMUNITY_MUTATION_RATE_LIMIT_PER_MINUTE || '30', 10) || 30),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: communityLimiterKey,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    handler: (req, res) => communityError(res, 429, 'MUTATION_RATE_LIMITED', 'Demasiadas modificaciones comunitarias')
});

app.use('/api/community', requireCommunityService, communityRateLimiter, communityMutationRateLimiter);

function requireSignedTarget(req, res, rawTarget) {
    const target = communityUserId(rawTarget);
    if (!target) {
        communityError(res, 400, 'INVALID_USER', 'Usuario inválido');
        return '';
    }
    if (!signedTargetMatches(req.communityIdentity?.userId, target)) {
        communityError(res, 403, 'SAME_USER_REQUIRED', 'Solo puedes consultar tus propios datos');
        return '';
    }
    return target;
}

const communityMembershipCache = new Map();
const COMMUNITY_MEMBERSHIP_TTL_MS = Math.max(
    30_000,
    Number.parseInt(process.env.COMMUNITY_MEMBERSHIP_TTL_MS || '120000', 10) || 120_000
);

async function requireCommunityMember(userId) {
    if (!getBotClient() || !COMMUNITY_GUILD_ID) return { error: 'Bot comunitario no disponible', status: 503 };
    const guild = getBotClient().guilds.cache.get(COMMUNITY_GUILD_ID);
    if (!guild) return { error: 'Servidor comunitario no disponible', status: 503 };
    const cacheKey = String(userId);
    const cached = communityMembershipCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.member) {
        // Reusar member del cache de Discord si sigue vivo; si no, el objeto cacheado.
        const live = guild.members.cache.get(cacheKey) || cached.member;
        return { guild, member: live };
    }
    const member = guild.members.cache.get(userId)
        || await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user?.bot) return { error: 'Debes pertenecer a EyedComun', status: 403 };
    communityMembershipCache.set(cacheKey, {
        member,
        expiresAt: Date.now() + COMMUNITY_MEMBERSHIP_TTL_MS
    });
    if (communityMembershipCache.size > 2_000) {
        const oldest = communityMembershipCache.keys().next().value;
        if (oldest) communityMembershipCache.delete(oldest);
    }
    return { guild, member };
}

const communityEventConnections = new Map();
const COMMUNITY_EVENT_MAX_CONNECTIONS = Math.max(
    1,
    Math.min(10, Number.parseInt(process.env.COMMUNITY_EVENTS_MAX_CONNECTIONS_PER_USER || '3', 10) || 3)
);
const COMMUNITY_EVENT_MEMBERSHIP_RECHECK_MS = Math.max(
    30_000,
    Number.parseInt(process.env.COMMUNITY_EVENTS_MEMBERSHIP_RECHECK_MS || '120000', 10) || 120_000
);

app.get('/api/community/events', requireCommunityService, async (req, res) => {
    const headerId = req.headers['last-event-id'];
    const queryId = req.query.lastEventId;
    if (headerId !== undefined && queryId !== undefined && String(headerId) !== String(queryId)) {
        return communityError(res, 400, 'LAST_EVENT_ID_CONFLICT', 'Last-Event-ID no coincide');
    }
    const lastEventId = headerId ?? queryId ?? '0';
    const parsedLastId = parseEventId(lastEventId);
    if (parsedLastId === null) {
        return communityError(res, 400, 'INVALID_LAST_EVENT_ID', 'Last-Event-ID inválido');
    }

    const userId = req.communityIdentity.userId;
    const active = communityEventConnections.get(userId) || new Set();
    if (active.size >= COMMUNITY_EVENT_MAX_CONNECTIONS) {
        return communityError(res, 429, 'EVENT_CONNECTION_LIMIT', 'Demasiadas conexiones de eventos');
    }

    let planViewer;
    try {
        planViewer = await communityPlanViewer(req);
    } catch (error) {
        console.error('[community-events] No se pudo resolver rol staff:', error?.message || error);
        return communityError(res, 503, 'EVENT_ACCESS_FAILED', 'No se pudo autorizar el stream');
    }
    const viewer = {
        guildId: req.communityIdentity.guild.id,
        userId,
        isStaff: planViewer.isManager === true
    };
    let lastSentId = parsedLastId;
    let replaying = true;
    const pendingLive = [];
    let heartbeat = null;
    let subscription = null;
    let closed = false;
    let membershipCheckRunning = false;
    let lastMembershipCheckAt = Date.now();

    function sendEvent(event) {
        const eventId = parseEventId(event.id);
        if (eventId === null || eventId <= lastSentId) return true;
        const writable = res.write(formatSseEvent(event));
        lastSentId = eventId;
        return writable;
    }

    function cleanup() {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        subscription?.close();
        active.delete(res);
        if (!active.size) communityEventConnections.delete(userId);
    }

    res.status(200);
    res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    res.flushHeaders?.();
    res.write(`retry: ${RETRY_MS}\n\n`);

    active.add(res);
    communityEventConnections.set(userId, active);
    subscription = communityEventBus.subscribe(viewer, {
        send(event) {
            if (replaying) {
                if (pendingLive.length >= REPLAY_LIMIT) {
                    cleanup();
                    res.end();
                    return false;
                }
                pendingLive.push(event);
                return true;
            }
            return sendEvent(event);
        },
        close() {
            if (!closed) res.end();
        }
    });
    res.on('drain', () => subscription?.resume());
    req.on('close', cleanup);
    res.on('close', cleanup);

    try {
        const replay = await communityEventBus.replay(viewer, parsedLastId.toString(), REPLAY_LIMIT);
        for (const event of replay) {
            if (!sendEvent(event)) break;
        }
        replaying = false;
        pendingLive.sort((left, right) => (
            parseEventId(left.id) < parseEventId(right.id) ? -1 : 1
        ));
        for (const event of pendingLive.splice(0)) {
            if (!sendEvent(event)) break;
        }
        heartbeat = setInterval(async () => {
            if (closed) return;
            const now = Date.now();
            if (
                !membershipCheckRunning
                && now - lastMembershipCheckAt >= COMMUNITY_EVENT_MEMBERSHIP_RECHECK_MS
            ) {
                membershipCheckRunning = true;
                lastMembershipCheckAt = now;
                try {
                    const access = await requireCommunityMember(userId);
                    if (access.error) {
                        cleanup();
                        res.end();
                        return;
                    }
                } catch {
                    // Un fallo transitorio no expulsa al usuario; se reintentará después.
                } finally {
                    membershipCheckRunning = false;
                }
            }
            if (!closed && !res.write(heartbeatFrame())) {
                // Los eventos quedan en cola hasta que el socket vuelva a drenar.
            }
        }, HEARTBEAT_MS);
        heartbeat.unref?.();
    } catch (error) {
        console.error('[community-events] Falló replay SSE:', error?.message || error);
        cleanup();
        res.end();
    }
});

function communityMemberView(member) {
    return {
        id: member.user.id,
        username: member.user.username,
        displayName: member.displayName || member.user.globalName || member.user.username,
        avatarUrl: member.displayAvatarURL?.({ size: 256 }) || null,
        joinedAt: member.joinedAt?.toISOString?.() || null
    };
}

const communityRankingCache = new Map();
const COMMUNITY_RANKING_TTL_MS = Math.max(
    15_000,
    Number.parseInt(process.env.COMMUNITY_RANKING_TTL_MS || '45000', 10) || 45_000
);

async function communityRanking(guildId) {
    const key = String(guildId);
    const cached = communityRankingCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const users = await levelingStore.listGuildUsersMerged(guildId);
    const value = [...users].sort((a, b) => (
        (Number(b.xp) || 0) - (Number(a.xp) || 0)
        || (Number(b.messageCount) || 0) - (Number(a.messageCount) || 0)
    ));
    communityRankingCache.set(key, { value, expiresAt: Date.now() + COMMUNITY_RANKING_TTL_MS });
    return value;
}

app.get('/api/community/membership/:userId', requireCommunityService, async (req, res) => {
    const userId = requireSignedTarget(req, res, req.params.userId);
    if (!userId) return;
    const access = await requireCommunityMember(userId);
    if (access.error) return communityError(res, access.status, 'MEMBERSHIP_REQUIRED', access.error);
    return res.json({ member: true, user: communityMemberView(access.member) });
});

app.get('/api/community/settings', requireCommunityService, async (req, res) => {
    try {
        const settings = await getCommunityAdminSettings(req.communityIdentity.guild.id);
        return res.json({
            settings,
            isAdmin: isCommunityAdmin(req.communityIdentity.userId),
            requestId: res.locals.communityRequestId
        });
    } catch (error) {
        console.error('Error cargando configuración comunitaria:', error);
        return communityError(res, 500, 'SETTINGS_FAILED', 'No se pudo cargar la configuración');
    }
});

app.patch('/api/community/admin/settings', requireCommunityService, async (req, res) => {
    try {
        if (!isCommunityAdmin(req.communityIdentity.userId)) {
            return communityError(res, 403, 'ADMIN_REQUIRED', 'Se requiere acceso administrativo');
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const patch = {};
        if (body.maintenance !== undefined) {
            if (typeof body.maintenance !== 'boolean') {
                return communityError(res, 400, 'INVALID_SETTINGS', 'maintenance debe ser booleano');
            }
            patch.maintenance = body.maintenance;
        }
        if (body.achievementNotifications !== undefined) {
            if (typeof body.achievementNotifications !== 'boolean') {
                return communityError(res, 400, 'INVALID_SETTINGS', 'achievementNotifications debe ser booleano');
            }
            patch.achievementNotifications = body.achievementNotifications;
        }
        if (body.wrappedSeasonMode !== undefined) {
            if (!['auto', 'open', 'closed'].includes(String(body.wrappedSeasonMode))) {
                return communityError(res, 400, 'INVALID_SETTINGS', 'wrappedSeasonMode debe ser auto, open o closed');
            }
            patch.wrappedSeasonMode = body.wrappedSeasonMode;
        }
        if (body.features !== undefined) {
            if (!body.features || typeof body.features !== 'object' || Array.isArray(body.features)) {
                return communityError(res, 400, 'INVALID_SETTINGS', 'features debe ser un objeto');
            }
            patch.features = {};
            for (const [key, value] of Object.entries(body.features)) {
                if (!COMMUNITY_FEATURE_KEYS.includes(key) || typeof value !== 'boolean') {
                    return communityError(res, 400, 'INVALID_SETTINGS', `Feature inválida: ${key}`);
                }
                patch.features[key] = value;
            }
        }
        const settings = await updateCommunityAdminSettings(
            req.communityIdentity.guild.id,
            patch,
            req.communityIdentity.userId
        );
        communityEventBus.appendAsync({
            guildId: req.communityIdentity.guild.id,
            type: 'community.settings_changed',
            scope: 'guild_public',
            payload: { features: settings.features, maintenance: settings.maintenance }
        }, 'community.settings_changed');
        return res.json({ settings, requestId: res.locals.communityRequestId });
    } catch (error) {
        console.error('Error actualizando configuración comunitaria:', error);
        return communityError(res, 500, 'SETTINGS_UPDATE_FAILED', 'No se pudo guardar la configuración');
    }
});

async function requireCommunityShopEnabled(req, res) {
    const guildId = req.communityIdentity.guild.id;
    const [settings, config] = await Promise.all([
        getCommunityAdminSettings(guildId),
        gachaStore.getConfig(guildId)
    ]);
    if (settings.features.shop === false) {
        communityError(res, 404, 'FEATURE_DISABLED', 'La tienda está desactivada');
        return false;
    }
    if (!config.economyEnabled || !config.shopEnabled) {
        communityError(res, 503, 'SHOP_DISABLED', 'La economía o la tienda están desactivadas en EyedBot');
        return false;
    }
    return true;
}

app.get('/api/community/shop', requireCommunityService, async (req, res) => {
    try {
        if (!await requireCommunityShopEnabled(req, res)) return;
        const catalog = await communityShop.list(
            req.communityIdentity.guild.id,
            req.communityIdentity.userId
        );
        return res.json({ ...catalog, requestId: res.locals.communityRequestId });
    } catch (error) {
        if (error instanceof CommunityShopError) {
            return communityError(res, error.status, error.code, error.message);
        }
        console.error('Error cargando tienda comunitaria:', error);
        return communityError(res, 500, 'SHOP_LIST_FAILED', 'No se pudo cargar la tienda');
    }
});

app.get('/api/community/gacha-catalog-image/:characterId', requireCommunityService, async (req, res) => {
    try {
        const characterId = String(req.params.characterId || '').trim().slice(0, 128);
        if (!characterId || !/^[a-zA-Z0-9_-]{1,128}$/.test(characterId)) {
            return communityError(res, 400, 'INVALID_CHARACTER', 'Personaje inválido');
        }
        const guildId = req.communityIdentity.guild.id;
        const image = await gachaStore.resolveGuildCatalogShopImage(guildId, characterId);
        if (!image?.data?.length) return res.status(404).json({ error: 'Imagen no encontrada' });
        res.setHeader('Content-Type', image.mime || 'image/png');
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.send(Buffer.from(image.data));
    } catch (error) {
        console.error('Error sirviendo imagen de catálogo gacha:', error);
        return communityError(res, 500, 'CATALOG_IMAGE_FAILED', 'No se pudo cargar la imagen');
    }
});

app.post('/api/community/shop/purchases', requireCommunityService, async (req, res) => {
    try {
        if (!await requireCommunityShopEnabled(req, res)) return;
        const guild = req.communityIdentity.guild;
        const member = req.communityIdentity.member;
        let selectedRole = null;
        const result = await communityShop.purchase(
            guild.id,
            req.communityIdentity.userId,
            req.body || {},
            {
                validate: async (roleId) => {
                    selectedRole = guild.roles.cache.get(roleId)
                        || await guild.roles.fetch(roleId).catch(() => null);
                    if (!selectedRole) {
                        throw new CommunityShopError('ROLE_NOT_FOUND', 'El rol ya no existe', 410);
                    }
                    if (!selectedRole.editable) {
                        throw new CommunityShopError('ROLE_NOT_MANAGEABLE', 'EyedBot no puede entregar este rol', 409);
                    }
                    return { alreadyOwned: member.roles.cache.has(selectedRole.id) };
                },
                apply: async (roleId) => {
                    const role = selectedRole || guild.roles.cache.get(roleId);
                    if (!role) throw new Error('role_not_found');
                    if (!member.roles.cache.has(role.id)) {
                        await member.roles.add(role, 'Compra en la tienda de EyedComun');
                    }
                }
            }
        );
        communityEventBus.appendAsync({
            guildId: guild.id,
            userId: req.communityIdentity.userId,
            type: 'shop.purchase_completed',
            scope: 'user_private',
            payload: {
                purchaseId: result.purchaseId,
                productId: result.productId,
                quantity: result.quantity,
                balance: result.balance
            }
        }, 'shop.purchase_completed');
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        if (error instanceof CommunityShopError) {
            return communityError(res, error.status, error.code, error.message);
        }
        console.error('Error procesando compra comunitaria:', error);
        return communityError(res, 500, 'SHOP_PURCHASE_FAILED', 'No se pudo completar la compra');
    }
});

app.get('/api/community/profile/:userId', requireCommunityService, async (req, res) => {
    try {
        const userId = requireSignedTarget(req, res, req.params.userId);
        if (!userId) return;
        const access = req.communityIdentity;

        const [state, gacha, ranking, activity, appearance] = await Promise.all([
            levelingStore.getUserState(access.guild.id, userId),
            gachaStore.getProfile(access.guild.id, userId),
            communityRanking(access.guild.id),
            communityStatsStore.getUserDailyStats(access.guild.id, userId, 90),
            // Sin forceRefresh en cada visita: evita rate-limit de Discord y timeouts en EyedComun.
            communityMemberSummary(access.member, {}, null)
        ]);
        const rankIndex = ranking.findIndex((row) => row.userId === userId);

        return res.json({
            user: {
                ...communityMemberView(access.member),
                bannerUrl: appearance.bannerUrl,
                accentColor: appearance.accentColor
            },
            stats: {
                xp: Number(state.xp) || 0,
                level: Number(state.level) || 0,
                messages: Number(state.messageCount) || 0,
                voiceMinutes: Number(state.voiceMinutes) || 0,
                rank: rankIndex >= 0 ? rankIndex + 1 : null,
                memberCount: access.guild.memberCount
            },
            gacha: {
                coins: Number(gacha.coins) || 0,
                collectionSize: Number(gacha.collectionCount) || 0,
                pulls: Number(gacha.totalRolls) || 0,
                bestRarity: gacha.bestRarity || null
            },
            activity
        });
    } catch (error) {
        console.error('Error en perfil comunitario:', error);
        return res.status(500).json({ error: 'No se pudo cargar el perfil comunitario' });
    }
});

app.get('/api/community/server', requireCommunityService, async (req, res) => {
    try {
        if (req.query.userId && !signedTargetMatches(req.communityIdentity.userId, req.query.userId)) {
            return communityError(res, 403, 'SAME_USER_REQUIRED', 'La identidad consultada no coincide con la firma');
        }
        const access = req.communityIdentity;

        const [activity, ranking] = await Promise.all([
            guildActivityStore.getGuildActivity(access.guild.id),
            communityRanking(access.guild.id)
        ]);
        const leaders = await Promise.all(ranking.slice(0, 10).map(async (row) => {
            const member = access.guild.members.cache.get(row.userId)
                || await access.guild.members.fetch(row.userId).catch(() => null);
            return {
                userId: row.userId,
                displayName: member?.displayName || member?.user?.username || 'Miembro',
                avatarUrl: member?.displayAvatarURL?.({ size: 128 }) || null,
                xp: Number(row.xp) || 0,
                level: Number(row.level) || 0,
                messages: Number(row.messageCount) || 0,
                voiceMinutes: Number(row.voiceMinutes) || 0
            };
        }));
        const daily = Object.entries(activity.daily || {})
            .sort(([left], [right]) => left.localeCompare(right))
            .slice(-90)
            .map(([date, value]) => ({
                date,
                messages: Number(value.messages) || 0,
                voiceMinutes: Number(value.voiceMinutes) || 0,
                joins: Number(value.joins) || 0,
                leaves: Number(value.leaves) || 0
            }));
        const onlineCount = access.guild.members.cache.filter((member) => (
            !member.user.bot && member.presence?.status && member.presence.status !== 'offline'
        )).size;

        return res.json({
            guild: {
                id: access.guild.id,
                name: access.guild.name,
                iconUrl: access.guild.iconURL?.({ size: 256 }) || null,
                memberCount: access.guild.memberCount,
                onlineCount
            },
            totals: {
                messages: Number(activity.totals?.messages) || 0,
                voiceMinutes: Number(activity.totals?.voiceMinutes) || 0,
                joins: Number(activity.totals?.joins) || 0,
                leaves: Number(activity.totals?.leaves) || 0
            },
            trackingStartedAt: activity.trackingStartedAt,
            daily,
            leaderboard: leaders
        });
    } catch (error) {
        console.error('Error en estadísticas comunitarias:', error);
        return res.status(500).json({ error: 'No se pudieron cargar las estadísticas del servidor' });
    }
});

function communityPresence(member) {
    const rawStatus = String(member?.presence?.status || 'offline');
    const status = ['online', 'idle', 'dnd'].includes(rawStatus) ? rawStatus : 'offline';
    const activity = member?.presence?.activities?.find((entry) => entry?.name && entry.type !== 4)?.name || null;
    return { status, activity };
}

const communityUserProfileCache = new Map();
const communityUserProfileLoads = new Map();
/** Cache de avatar/banner: balance entre frescura Nitro y no tumbar el lobby por rate-limit. */
const COMMUNITY_USER_PROFILE_TTL_MS = Math.max(
    60_000,
    Number.parseInt(process.env.COMMUNITY_USER_PROFILE_TTL_MS || `${5 * 60 * 1000}`, 10) || 5 * 60 * 1000
);

function invalidateCommunityUserProfile(userId) {
    if (userId) communityUserProfileCache.delete(String(userId));
}

async function resolveCommunityUserProfile(client, userId, options = {}) {
    const id = String(userId || '');
    if (!id) return null;
    const forceRefresh = options.forceRefresh === true;
    const bannerSize = Number(options.bannerSize) > 0 ? Number(options.bannerSize) : 1024;
    if (!forceRefresh) {
        const cached = communityUserProfileCache.get(id);
        // Solo reutilizar si ya se resolvió banner (cache parcial de guild no trae Nitro).
        if (cached && cached.expiresAt > Date.now() && cached.value?.bannerResolved) {
            return cached.value;
        }
    } else {
        communityUserProfileCache.delete(id);
    }
    if (communityUserProfileLoads.has(id)) return communityUserProfileLoads.get(id);

    const load = Promise.resolve()
        .then(async () => {
            let user = client.users.cache.get(id) || null;
            // banner === undefined → User parcial del gateway; hay que fetch completo.
            const needsFull = forceRefresh || !user || user.banner === undefined;
            if (needsFull) {
                user = await client.users.fetch(id, { force: true }).catch(() => user);
            }
            const accentNumber = Number(user?.accentColor);
            const bannerUrl = user?.bannerURL?.({ size: bannerSize, dynamic: true }) || null;
            const value = {
                avatarUrl: user?.displayAvatarURL?.({ size: 256, dynamic: true }) || null,
                // Bust CDN solo al refrescar forzado; el hash de Discord ya cambia al editar banner.
                bannerUrl: bannerUrl
                    ? (forceRefresh
                        ? `${bannerUrl}${bannerUrl.includes('?') ? '&' : '?'}v=${Date.now()}`
                        : bannerUrl)
                    : null,
                accentColor: Number.isInteger(accentNumber) && accentNumber >= 0
                    ? `#${accentNumber.toString(16).padStart(6, '0')}`
                    : null,
                bannerResolved: true
            };
            communityUserProfileCache.set(id, {
                value,
                expiresAt: Date.now() + COMMUNITY_USER_PROFILE_TTL_MS
            });
            return value;
        })
        .finally(() => communityUserProfileLoads.delete(id));

    communityUserProfileLoads.set(id, load);
    return load;
}

async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length || 1)) }, async () => {
        while (next < items.length) {
            const index = next;
            next += 1;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

async function communityMemberSummary(member, stats = {}, rank = null, options = {}) {
    const presence = communityPresence(member);
    const profile = await resolveCommunityUserProfile(member.client, member.user.id, options);
    return {
        ...communityMemberView(member),
        avatarUrl: profile?.avatarUrl || member.displayAvatarURL?.({ size: 256 }) || null,
        bannerUrl: profile?.bannerUrl || null,
        accentColor: profile?.accentColor || null,
        ...presence,
        level: Number(stats.level) || 0,
        xp: Number(stats.xp) || 0,
        rank,
        messages: Number(stats.messageCount) || 0,
        voiceMinutes: Number(stats.voiceMinutes) || 0
    };
}

function communityVoiceMemberPayload(member, channel, voiceState) {
    const state = voiceState || member.voice;
    const selfMuted = Boolean(state?.selfMute);
    const serverMuted = Boolean(state?.serverMute);
    const muted = selfMuted || serverMuted;
    const deafened = Boolean(state?.selfDeaf || state?.serverDeaf);
    return {
        userId: member.user.id,
        displayName: member.displayName || member.user.globalName || member.user.username,
        username: member.user.username,
        avatarUrl: member.displayAvatarURL?.({ size: 256 }) || null,
        channelId: channel.id,
        channelName: channel.name,
        muted,
        selfMuted,
        serverMuted,
        deafened,
        streaming: Boolean(state?.streaming),
        video: Boolean(state?.selfVideo),
        micOn: !muted && !deafened
    };
}

app.get('/api/community/voice', requireCommunityService, async (req, res) => {
    try {
        const access = req.communityIdentity;
        const guild = access.guild;
        const selfId = String(access.userId);

        // Incluye estados aunque member aún no esté en cache (antes se descartaban → conteo 6/8).
        const voiceStates = [...guild.voiceStates.cache.values()].filter((state) => Boolean(state.channelId));
        const missingMemberIds = [...new Set(
            voiceStates
                .filter((state) => !(state.member || guild.members.cache.get(state.id)))
                .map((state) => state.id)
        )];
        if (missingMemberIds.length) {
            await guild.members.fetch({ user: missingMemberIds }).catch(() => null);
        }

        const missingChannelIds = [...new Set(
            voiceStates
                .filter((state) => !(state.channel || guild.channels.cache.get(state.channelId)))
                .map((state) => state.channelId)
                .filter(Boolean)
        )];
        await Promise.all(missingChannelIds.map((channelId) => (
            guild.channels.fetch(channelId).catch(() => null)
        )));

        const byChannel = new Map();
        const pushMember = (channel, member, voiceState) => {
            if (!channel || !member || member.user?.bot) return;
            if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) return;
            if (!byChannel.has(channel.id)) {
                byChannel.set(channel.id, { id: channel.id, name: channel.name, members: new Map() });
            }
            const bucket = byChannel.get(channel.id);
            // Deduplica por userId (voiceStates + channel.members pueden solaparse).
            bucket.members.set(member.user.id, communityVoiceMemberPayload(member, channel, voiceState));
        };

        for (const state of voiceStates) {
            const channel = state.channel || guild.channels.cache.get(state.channelId) || null;
            const member = state.member || guild.members.cache.get(state.id) || null;
            if (!channel || !member || member.user?.bot) continue;
            pushMember(channel, member, state);
        }

        // Union con channel.members: a veces voiceStates.cache llega incompleto un momento.
        for (const channel of guild.channels.cache.values()) {
            if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) continue;
            if (!channel.members?.cache?.size) continue;
            for (const member of channel.members.cache.values()) {
                if (!member || member.user?.bot) continue;
                const state = guild.voiceStates.cache.get(member.id) || member.voice || null;
                pushMember(channel, member, state);
            }
        }

        const selfState = guild.voiceStates.cache.get(selfId) || null;
        // Si el cache de peers falló pero el voiceState propio está bien, arma self mínimo.
        if (selfState?.channelId && !byChannel.get(selfState.channelId)?.members?.has(selfId)) {
            const channel = selfState.channel
                || guild.channels.cache.get(selfState.channelId)
                || null;
            const member = selfState.member
                || guild.members.cache.get(selfId)
                || await guild.members.fetch(selfId).catch(() => null);
            if (channel && member) pushMember(channel, member, selfState);
        }

        const channels = [...byChannel.values()]
            .map((entry) => {
                const members = [...entry.members.values()]
                    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
                return {
                    id: entry.id,
                    name: entry.name,
                    userCount: members.length,
                    members
                };
            })
            .sort((left, right) => right.userCount - left.userCount || left.name.localeCompare(right.name, 'es'));

        const peers = channels.flatMap((channel) => channel.members);
        const self = peers.find((peer) => peer.userId === selfId) || null;
        const focusChannelId = self?.channelId || selfState?.channelId || null;
        const focusPeers = focusChannelId
            ? (channels.find((channel) => channel.id === focusChannelId)?.members || [])
            : [];

        return res.json({
            self,
            inVoice: Boolean(self),
            focusChannelId,
            channels,
            // peers = todos los canales (admin/debug); el portal solo debe usar focusPeers.
            peers,
            focusPeers,
            // Contar solo el canal donde estás, no mezclar otras salas de voz.
            liveCount: focusPeers.length
        });
    } catch (error) {
        console.error('Error cargando voz comunitaria:', error);
        return res.status(500).json({ error: 'No se pudo cargar el estado de voz' });
    }
});

// Mute de servidor en Discord (Eyed Rooms → efecto real en el canal de voz).
app.post('/api/community/voice/mute', requireCommunityService, async (req, res) => {
    try {
        const access = req.communityIdentity;
        const muted = Boolean(req.body?.muted);
        const member = access.guild.members.cache.get(access.userId)
            || await access.guild.members.fetch(access.userId).catch(() => null);
        if (!member) {
            return res.status(404).json({ error: 'No se encontró tu miembro de Discord' });
        }
        const channelId = member.voice?.channelId || null;
        if (!channelId) {
            return res.status(409).json({
                error: 'Entra a un canal de voz de Discord para silenciarte desde Rooms',
                code: 'NOT_IN_VOICE'
            });
        }
        await member.voice.setMute(
            muted,
            muted ? 'Eyed Rooms · silenciado' : 'Eyed Rooms · micrófono activado'
        );
        const state = access.guild.voiceStates.cache.get(access.userId) || member.voice;
        return res.json({
            ok: true,
            muted,
            serverMuted: Boolean(state?.serverMute ?? muted),
            selfMuted: Boolean(state?.selfMute),
            channelId,
            requestId: res.locals.communityRequestId || undefined
        });
    } catch (error) {
        console.error('Error muteando voz comunitaria:', error);
        const msg = String(error?.message || error || '');
        const missingPerms = /Missing Permissions|50013/i.test(msg);
        return res.status(missingPerms ? 403 : 502).json({
            error: missingPerms
                ? 'EyedBot necesita el permiso «Silenciar miembros» en Discord'
                : 'No se pudo aplicar el mute en Discord',
            code: missingPerms ? 'MISSING_PERMISSIONS' : 'MUTE_FAILED'
        });
    }
});

const communityLobbyMembersCache = new Map();
const COMMUNITY_LOBBY_MEMBERS_TTL_MS = Math.max(
    15_000,
    Number.parseInt(process.env.COMMUNITY_LOBBY_MEMBERS_TTL_MS || `${45_000}`, 10) || 45_000
);

app.get('/api/community/members', requireCommunityService, async (req, res) => {
    try {
        if (req.query.userId && !signedTargetMatches(req.communityIdentity.userId, req.query.userId)) {
            return communityError(res, 403, 'SAME_USER_REQUIRED', 'La identidad consultada no coincide con la firma');
        }
        const access = req.communityIdentity;
        const directoryMode = String(req.query.directory || '') === '1';

        if (directoryMode) {
            const humans = await communityHumanMembers(access.guild);
            const members = humans
                .map((member) => {
                    const presence = communityPresence(member);
                    return {
                        ...communityMemberView(member),
                        bannerUrl: null,
                        accentColor: null,
                        ...presence,
                        level: 0,
                        xp: 0,
                        rank: null,
                        messages: 0,
                        voiceMinutes: 0
                    };
                })
                .sort((left, right) => String(left.displayName || '').localeCompare(String(right.displayName || ''), 'es', { sensitivity: 'base' }))
                .slice(0, 250);
            return res.json({ members });
        }

        const cacheKey = String(access.guild.id);
        const cachedLobby = communityLobbyMembersCache.get(cacheKey);
        if (cachedLobby && cachedLobby.expiresAt > Date.now()) {
            return res.json({ members: cachedLobby.value, cached: true });
        }

        try {
            const ranking = await communityRanking(access.guild.id);
            // Preferir cache Discord: evita 60 fetches/banners que tiran el lobby bajo presión.
            const members = await mapWithConcurrency(ranking.slice(0, 60), 10, async (row, index) => {
                const member = access.guild.members.cache.get(row.userId) || null;
                if (!member) return null;
                return communityMemberSummary(member, row, index + 1, { bannerSize: 512 });
            });
            let payload = members.filter(Boolean);
            // Si el cache de Discord está frío, completar solo huecos críticos (top 20).
            if (payload.length < 12) {
                const missing = ranking.slice(0, 20).filter((row) => !access.guild.members.cache.has(row.userId));
                if (missing.length) {
                    await access.guild.members.fetch({ user: missing.map((row) => row.userId) }).catch(() => null);
                    const filled = await mapWithConcurrency(ranking.slice(0, 60), 10, async (row, index) => {
                        const member = access.guild.members.cache.get(row.userId) || null;
                        if (!member) return null;
                        return communityMemberSummary(member, row, index + 1, { bannerSize: 512 });
                    });
                    payload = filled.filter(Boolean);
                }
            }
            communityLobbyMembersCache.set(cacheKey, {
                value: payload,
                expiresAt: Date.now() + COMMUNITY_LOBBY_MEMBERS_TTL_MS
            });
            return res.json({ members: payload });
        } catch (error) {
            // Servir cache vencido si existe: mejor que “lobby no disponible”.
            if (cachedLobby?.value?.length) {
                return res.json({ members: cachedLobby.value, cached: true, stale: true });
            }
            throw error;
        }
    } catch (error) {
        console.error('Error cargando lobby comunitario:', error);
        return res.status(500).json({ error: 'No se pudo cargar el lobby' });
    }
});

app.get('/api/community/member/:memberId', requireCommunityService, async (req, res) => {
    try {
        const memberId = communityUserId(req.params.memberId);
        if (!memberId) return communityError(res, 400, 'INVALID_USER', 'Usuario inválido');
        if (req.query.userId && !signedTargetMatches(req.communityIdentity.userId, req.query.userId)) {
            return communityError(res, 403, 'SAME_USER_REQUIRED', 'La identidad consultada no coincide con la firma');
        }
        const access = req.communityIdentity;

        const member = access.guild.members.cache.get(memberId)
            || await access.guild.members.fetch(memberId).catch(() => null);
        if (!member || member.user?.bot) return res.status(404).json({ error: 'Miembro no encontrado' });

        const [state, ranking] = await Promise.all([
            levelingStore.getUserState(access.guild.id, memberId),
            communityRanking(access.guild.id)
        ]);
        const rankIndex = ranking.findIndex((row) => row.userId === memberId);
        const badges = [];
        if ((Number(state.messageCount) || 0) >= 10_000) badges.push('Conversador');
        if ((Number(state.voiceMinutes) || 0) >= 6_000) badges.push('Nunca cuelga');
        if (rankIndex >= 0 && rankIndex < 3) badges.push('Top 3');
        if (member.joinedTimestamp && Date.now() - member.joinedTimestamp >= 365 * 24 * 60 * 60 * 1000) badges.push('Veterano');

        const summary = await communityMemberSummary(
            member,
            state,
            rankIndex >= 0 ? rankIndex + 1 : null
        );
        const { activity: _privateActivity, ...publicUser } = summary;
        return res.json({ user: publicUser, badges });
    } catch (error) {
        console.error('Error cargando perfil comunitario público:', error);
        return res.status(500).json({ error: 'No se pudo cargar el perfil' });
    }
});

app.get('/api/community/activity/:userId', requireCommunityService, async (req, res) => {
    try {
        const userId = requireSignedTarget(req, res, req.params.userId);
        const days = Math.max(1, Math.min(366, Number.parseInt(req.query.days || '168', 10) || 168));
        if (!userId) return;
        const target = await requireCommunityMember(userId);
        if (target.error) return communityError(res, target.status, 'MEMBER_NOT_FOUND', target.error);
        const activity = await communityStatsStore.getUserActivity(target.guild.id, userId, days);
        return res.json({
            user: communityMemberView(target.member),
            ...activity,
            requestId: res.locals.communityRequestId
        });
    } catch (error) {
        console.error('Error cargando actividad comunitaria:', error);
        return communityError(res, 500, 'ACTIVITY_FAILED', 'No se pudo cargar la actividad');
    }
});

app.get('/api/community/ranking', requireCommunityService, async (req, res) => {
    try {
        const metric = ['xp', 'messages', 'voice'].includes(String(req.query.metric))
            ? String(req.query.metric)
            : 'xp';
        const period = ['all', 'week', 'month', 'year'].includes(String(req.query.period))
            ? String(req.query.period)
            : 'all';
        const limit = Math.max(1, Math.min(50, Number.parseInt(req.query.limit || '25', 10) || 25));
        const cursor = req.query.cursor ? decodeRankingCursor(req.query.cursor) : null;
        if (req.query.cursor && !cursor) {
            return communityError(res, 400, 'INVALID_CURSOR', 'Cursor inválido');
        }

        const guild = req.communityIdentity.guild;
        const humans = await communityHumanMembers(guild);
        const aggregate = await communityStatsStore.getPeriodRanking(guild.id, metric, period);
        const ranked = humans.map((member) => ({
            userId: member.user.id,
            member,
            value: aggregate.values.get(member.user.id) || 0
        })).sort((left, right) => right.value - left.value || left.userId.localeCompare(right.userId));
        const requesterPosition = ranked.findIndex(
            (row) => row.userId === req.communityIdentity.userId
        ) + 1;
        const eligible = cursor
            ? ranked.filter((row) => (
                row.value < cursor.metricValue
                || (row.value === cursor.metricValue && row.userId > cursor.userId)
            ))
            : ranked;
        const page = eligible.slice(0, limit);
        const hasMore = eligible.length > limit;
        const last = page[page.length - 1];
        return res.json({
            metric,
            period,
            trackingStartedAt: aggregate.trackingStartedAt,
            timezone: aggregate.timezone,
            dataFrom: aggregate.dataFrom,
            dataTo: aggregate.dataTo,
            requesterPosition: requesterPosition || null,
            items: page.map((row) => ({
                position: ranked.findIndex((candidate) => candidate.userId === row.userId) + 1,
                user: communityMemberView(row.member),
                value: row.value,
                voiceSeconds: metric === 'voice' ? row.value : undefined
            })),
            nextCursor: hasMore && last ? encodeRankingCursor(last.value, last.userId) : null,
            requestId: res.locals.communityRequestId
        });
    } catch (error) {
        console.error('Error cargando ranking comunitario:', error);
        return communityError(res, 500, 'RANKING_FAILED', 'No se pudo cargar el ranking');
    }
});

app.get('/api/community/challenges/:userId', requireCommunityService, async (req, res) => {
    try {
        const userId = requireSignedTarget(req, res, req.params.userId);
        if (!userId) return;
        const target = await requireCommunityMember(userId);
        if (target.error) return communityError(res, target.status, 'MEMBER_NOT_FOUND', target.error);
        const challenges = await communityChallenges.getChallenges(target.guild.id, userId);
        return res.json({ userId, ...challenges, requestId: res.locals.communityRequestId });
    } catch (error) {
        console.error('Error cargando retos comunitarios:', error);
        return communityError(res, 500, 'CHALLENGES_FAILED', 'No se pudieron cargar los retos');
    }
});

app.post('/api/community/challenges/:challengeId/claim', requireCommunityService, async (req, res) => {
    try {
        if (req.body?.userId !== undefined && !communityUserId(req.body.userId)) {
            return communityError(res, 400, 'INVALID_USER', 'Usuario inválido');
        }
        const userId = communityUserId(req.body?.userId) || req.communityIdentity.userId;
        if (!signedTargetMatches(req.communityIdentity.userId, userId)) {
            return communityError(res, 403, 'SAME_USER_REQUIRED', 'Solo puedes reclamar tus propios retos');
        }
        const challengeId = String(req.params.challengeId || '').trim();
        if (!/^[a-z0-9_-]{1,64}$/i.test(challengeId)) {
            return communityError(res, 400, 'INVALID_CHALLENGE', 'Reto inválido');
        }
        const result = await communityChallenges.claimChallenge(
            req.communityIdentity.guild.id, userId, challengeId
        );
        if (!result.ok && result.reason === 'not_found') {
            return communityError(res, 404, 'CHALLENGE_NOT_FOUND', 'Reto no encontrado para el periodo actual');
        }
        if (!result.ok && result.reason === 'incomplete') {
            return communityError(res, 409, 'CHALLENGE_INCOMPLETE', 'El reto todavía no está completado');
        }
        return res.json({
            claimed: true,
            idempotent: result.idempotent === true,
            challengeId,
            reward: result.reward,
            level: result.level || null,
            requestId: res.locals.communityRequestId
        });
    } catch (error) {
        console.error('Error reclamando reto comunitario:', error);
        return communityError(res, 500, 'CHALLENGE_CLAIM_FAILED', 'No se pudo reclamar la recompensa');
    }
});

app.get('/api/community/achievements/:userId', requireCommunityService, async (req, res) => {
    try {
        const userId = requireSignedTarget(req, res, req.params.userId);
        if (!userId) return;
        const target = await requireCommunityMember(userId);
        if (target.error) return communityError(res, target.status, 'MEMBER_NOT_FOUND', target.error);
        const achievements = await communityChallenges.getAchievements(target.guild.id, userId);
        return res.json({ userId, ...achievements, requestId: res.locals.communityRequestId });
    } catch (error) {
        console.error('Error cargando logros comunitarios:', error);
        return communityError(res, 500, 'ACHIEVEMENTS_FAILED', 'No se pudieron cargar los logros');
    }
});

function communityServiceFailure(res, error, fallbackCode, fallbackMessage) {
    if (error instanceof PlansError || error instanceof PartyError) {
        return communityError(res, error.status, error.code, error.message);
    }
    console.error(`${fallbackMessage}:`, error);
    return communityError(res, 500, fallbackCode, fallbackMessage);
}

async function communityPlanViewer(req) {
    return communityPlans.viewerContext(
        req.communityIdentity.guild.id,
        req.communityIdentity.userId,
        req.communityIdentity.member
    );
}

app.get('/api/community/plans', requireCommunityService, async (req, res) => {
    try {
        const viewer = await communityPlanViewer(req);
        const plans = await communityPlans.list(req.communityIdentity.guild.id, viewer, req.query);
        return res.json({ plans, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLANS_LIST_FAILED', 'No se pudieron cargar los planes');
    }
});

app.post('/api/community/plans', requireCommunityService, async (req, res) => {
    try {
        const viewer = await communityPlanViewer(req);
        const plan = await communityPlans.create(req.communityIdentity.guild.id, viewer, req.body);
        return res.status(201).json({ plan, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_CREATE_FAILED', 'No se pudo crear el plan');
    }
});

app.post('/api/community/plans/:id/join', requireCommunityService, async (req, res) => {
    try {
        const viewer = await communityPlanViewer(req);
        const result = await communityPlans.join(req.communityIdentity.guild.id, req.params.id, viewer);
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_JOIN_FAILED', 'No se pudo unir al plan');
    }
});

app.delete('/api/community/plans/:id/join', requireCommunityService, async (req, res) => {
    try {
        const viewer = await communityPlanViewer(req);
        const result = await communityPlans.leave(req.communityIdentity.guild.id, req.params.id, viewer);
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_LEAVE_FAILED', 'No se pudo abandonar el plan');
    }
});

app.patch('/api/community/plans/:id/status', requireCommunityService, async (req, res) => {
    try {
        const viewer = await communityPlanViewer(req);
        const plan = await communityPlans.updateStatus(
            req.communityIdentity.guild.id,
            req.params.id,
            viewer,
            req.body?.status
        );
        return res.json({ plan, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_STATUS_FAILED', 'No se pudo cambiar el estado del plan');
    }
});

app.post('/api/community/plans/:id/invitations', requireCommunityService, async (req, res) => {
    try {
        const inviteeId = communityUserId(req.body?.userId);
        if (!inviteeId) return communityError(res, 400, 'INVALID_INVITEE', 'Invitado inválido');
        const target = await requireCommunityMember(inviteeId);
        if (target.error) return communityError(res, target.status, 'INVITEE_NOT_FOUND', 'El invitado debe ser un miembro humano actual');
        const viewer = await communityPlanViewer(req);
        const invitation = await communityPlans.invite(
            req.communityIdentity.guild.id, req.params.id, viewer, inviteeId
        );
        return res.status(201).json({ invitation, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_INVITE_FAILED', 'No se pudo enviar la invitación');
    }
});

app.post('/api/community/plans/:id/invitations/:decision', requireCommunityService, async (req, res) => {
    try {
        const decision = String(req.params.decision) === 'accept' ? 'accepted'
            : String(req.params.decision) === 'reject' ? 'rejected'
                : '';
        if (!decision) return communityError(res, 400, 'INVALID_INVITATION_DECISION', 'Respuesta inválida');
        const viewer = await communityPlanViewer(req);
        const invitation = await communityPlans.respondInvitation(
            req.communityIdentity.guild.id, req.params.id, viewer, decision
        );
        return res.json({ invitation, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PLAN_INVITATION_FAILED', 'No se pudo responder la invitación');
    }
});

app.get('/api/community/parties', requireCommunityService, async (req, res) => {
    try {
        const parties = await eyedParty.list(
            req.communityIdentity.guild.id, req.communityIdentity.userId, req.query
        );
        return res.json({ parties, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTIES_LIST_FAILED', 'No se pudieron cargar las partidas');
    }
});

app.post('/api/community/parties', requireCommunityService, async (req, res) => {
    try {
        const party = await eyedParty.create(
            req.communityIdentity.guild.id, req.communityIdentity.userId, req.body
        );
        return res.status(201).json({ party, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_CREATE_FAILED', 'No se pudo crear la partida');
    }
});

app.get('/api/community/parties/:id', requireCommunityService, async (req, res) => {
    try {
        const party = await eyedParty.get(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId
        );
        return res.json({ party, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_GET_FAILED', 'No se pudo cargar la partida');
    }
});

app.post('/api/community/parties/:id/join', requireCommunityService, async (req, res) => {
    try {
        const party = await eyedParty.join(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId
        );
        partyWebSocket?.broadcast(req.params.id, { type: 'party.updated', party });
        return res.json({ party, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_JOIN_FAILED', 'No se pudo unir a la partida');
    }
});

app.post('/api/community/parties/:id/invite', requireCommunityService, async (req, res) => {
    try {
        const targetId = communityUserId(req.body?.userId);
        if (!targetId) return communityError(res, 400, 'INVALID_USER', 'Usuario inválido');
        const target = await requireCommunityMember(targetId);
        if (target.error) {
            return communityError(res, target.status, 'MEMBER_NOT_FOUND', 'El jugador debe ser un miembro del servidor');
        }
        const party = await eyedParty.invite(
            req.communityIdentity.guild.id,
            req.params.id,
            req.communityIdentity.userId,
            targetId
        );
        partyWebSocket?.broadcast(req.params.id, { type: 'party.updated', party });
        return res.json({ party, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_INVITE_FAILED', 'No se pudo añadir al jugador');
    }
});

app.delete('/api/community/parties/:id/join', requireCommunityService, async (req, res) => {
    try {
        const result = await eyedParty.leave(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId
        );
        partyWebSocket?.disconnect(
            req.params.id,
            req.communityIdentity.userId,
            1008,
            'party_left'
        );
        partyWebSocket?.broadcast(req.params.id, { type: 'party.updated', party: result.party });
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_LEAVE_FAILED', 'No se pudo abandonar la partida');
    }
});

app.delete('/api/community/parties/:id', requireCommunityService, async (req, res) => {
    try {
        const result = await eyedParty.remove(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId
        );
        partyWebSocket?.disconnectRoom(req.params.id, 1008, 'party_deleted');
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_DELETE_FAILED', 'No se pudo eliminar la partida');
    }
});

app.post('/api/community/parties/:id/action', requireCommunityService, async (req, res) => {
    try {
        const result = await eyedParty.action(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId, req.body
        );
        partyWebSocket?.broadcast(req.params.id, { type: 'party.updated', party: result.party });
        return res.json({ ...result, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_ACTION_FAILED', 'No se pudo aplicar la acción');
    }
});

app.post('/api/community/parties/:id/ticket', requireCommunityService, async (req, res) => {
    try {
        const ticket = await eyedParty.createTicket(
            req.communityIdentity.guild.id, req.params.id, req.communityIdentity.userId
        );
        return res.status(201).json({ ...ticket, path: '/api/community/party-ws' });
    } catch (error) {
        return communityServiceFailure(res, error, 'PARTY_TICKET_FAILED', 'No se pudo emitir el ticket');
    }
});

app.post('/api/community/rooms/ticket', requireCommunityService, async (req, res) => {
    try {
        const roomId = String(req.body?.roomId || 'garden-house').slice(0, 64);
        const ticket = createRoomsTicket(
            req.communityIdentity.guild.id,
            req.communityIdentity.userId,
            roomId
        );
        return res.status(201).json({ ...ticket, requestId: res.locals.communityRequestId });
    } catch (error) {
        return communityServiceFailure(res, error, 'ROOMS_TICKET_FAILED', 'No se pudo emitir el ticket de Rooms');
    }
});

app.get('/api/community/wrapped/:userId/:year', requireCommunityService, async (req, res) => {
    try {
        const userId = requireSignedTarget(req, res, req.params.userId);
        if (!userId) return;
        const yearText = String(req.params.year || '');
        const year = /^\d{4}$/.test(yearText) ? Number(yearText) : Number.NaN;
        const access = req.communityIdentity;
        const metadata = await communityStatsStore.getTrackingMetadata(access.guild.id);
        const currentYear = Number(communityStatsStore.dateKey(new Date(), metadata.timezone).slice(0, 4));
        const trackingYear = metadata.trackingStartedAt
            ? Number(communityStatsStore.dateKey(metadata.trackingStartedAt, metadata.timezone).slice(0, 4))
            : null;
        if (!Number.isInteger(year) || year < 2020 || year > currentYear) {
            return communityError(res, 400, 'INVALID_WRAPPED_YEAR', 'Año inválido');
        }
        if (!trackingYear || year < trackingYear) {
            return communityError(
                res,
                404,
                'WRAPPED_DATA_UNAVAILABLE',
                'No existe tracking para ese año'
            );
        }
        // Sin guild.members.fetch completo: basta XP del año + el usuario actual.
        const annualXp = await communityStatsStore.getYearXpValues(access.guild.id, year);
        const memberIds = Array.from(new Set([
            ...annualXp.keys(),
            String(userId)
        ]));
        const payload = await communityWrapped.getOrGenerate({
            guildId: access.guild.id,
            userId,
            year,
            member: access.member,
            memberIds,
            currentYear,
            guild: access.guild,
            xpValues: annualXp
        });
        const adminSettings = await getCommunityAdminSettings(access.guild.id).catch(() => null);
        const season = resolveWrappedSeason(adminSettings || {}, metadata.timezone);
        return res.json({
            ...payload,
            guild: {
                id: String(access.guild.id),
                name: access.guild.name || 'EyedComun',
                iconUrl: access.guild.iconURL?.({ size: 256 }) || null
            },
            season,
            requestId: res.locals.communityRequestId
        });
    } catch (error) {
        console.error('Error generando Wrapped comunitario:', error);
        return communityError(res, 500, 'WRAPPED_FAILED', 'No se pudo generar el Wrapped');
    }
});

const BIND_HOST = String(process.env.WEB_BIND_HOST || '0.0.0.0').trim() || '0.0.0.0';
const NEXT_PANEL_PREPARE_TIMEOUT_MS = Math.max(
    15_000,
    Number.parseInt(process.env.NEXT_PANEL_PREPARE_TIMEOUT_MS || '120000', 10) || 120_000
);
let server;

function attachNextPanelWithTimeout(app) {
    const { attachNextPanel } = require('./next-panel');
    return Promise.race([
        attachNextPanel(app),
        new Promise((_, reject) => {
            setTimeout(
                () => reject(new Error(`Next.js prepare superó ${NEXT_PANEL_PREPARE_TIMEOUT_MS}ms`)),
                NEXT_PANEL_PREPARE_TIMEOUT_MS
            );
        })
    ]);
}

async function startWebServer() {
    communityEventBus.startCleanup();
    server = app.listen(PORT, BIND_HOST, () => {
        const bindLabel = BIND_HOST === '0.0.0.0' ? 'todas las interfaces' : BIND_HOST;
        console.log(`🌐 Panel web iniciado en http://${bindLabel}:${PORT}`);
        ownerBotManager.initOwnerBots().catch((error) => {
            console.warn('⚠️ No se pudieron iniciar bots auxiliares:', error?.message || error);
        });
        const push = buildStreamPushStatus();
        if (push.publicOriginConfigured) {
            console.log('📡 Directos push (HTTPS):');
            if (push.twitch.configured) console.log(`   Twitch EventSub → ${push.twitch.callbackUrl}`);
            if (push.youtube.configured) console.log(`   YouTube WebSub → ${push.youtube.callbackUrl}`);
            if (push.feed.configured) console.log(`   Feed WebSub (TikTok/custom) → ${push.feed.callbackUrl}`);
        } else {
            console.log('ℹ️ Directos instantáneos: configura WEB_PUBLIC_ORIGIN=https://tu-dominio en .env');
        }
    }).on('error', (error) => {
        if (error.code === 'EADDRINUSE') {
            console.error(`❌ Error: El puerto ${PORT} ya está en uso`);
            console.log('💡 Soluciones:');
            console.log('   1. Cambia el puerto en .env: WEB_PORT=3001');
            console.log('   2. O detén el proceso que usa el puerto');
            console.log('   3. O deshabilita el panel: WEB_ENABLED=false');
            console.log('\n⚠️  El bot continuará funcionando sin el panel web.');
        } else {
            console.error('❌ Error iniciando panel web:', error);
        }
    });
    partyWebSocket = attachPartyWebSocket(server, eyedParty);
    roomsWebSocket = attachRoomsWebSocket(server);
    voiceMonitorWebSocket = attachVoiceMonitorWebSocket(server, voiceMonitor);

    try {
        await attachNextPanelWithTimeout(app);
        console.log('✅ Panel Next.js montado correctamente');
    } catch (error) {
        console.error('❌ No se pudo montar el panel Next.js:', error?.message || error);
        console.warn('⚠️ /health y /api siguen activos. Revisa el build del panel (web/panel).');
    }
}

void startWebServer();

module.exports = { setBotClient, app, get server() { return server; } };
