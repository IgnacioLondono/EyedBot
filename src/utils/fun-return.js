const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const axios = require('axios');
const config = require('../config');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../../data');
const MENTIONS_FILE = path.join(DATA_DIR, 'fun-mentions.json');
const TRANSLATION_CACHE_TTL_MS = Math.max(60_000, Number.parseInt(process.env.FUN_TRANSLATION_CACHE_TTL_MS || '900000', 10));
const GIF_RECENT_LIMIT = Math.max(3, Number.parseInt(process.env.FUN_GIF_RECENT_LIMIT || '5', 10));
/** nekos.best exige APP_NAME (CONTACT); axios por defecto es bloqueado. */
const GIF_USER_AGENT =
    process.env.GIF_USER_AGENT
    || 'EyedBot (https://github.com/IgnacioLondono/EyedBot)';

const gifHttp = axios.create({
    timeout: 9000,
    headers: {
        'User-Agent': GIF_USER_AGENT,
        Accept: 'application/json, image/*, */*'
    }
});

let mentionsCache = null;
let writeQueue = Promise.resolve();
const gifCache = new Map();
const gifInflight = new Map();
const gifRecent = new Map();
const translationCache = new Map();
const translationInflight = new Map();

const ACTIONS = {
    hug: { description: 'Abraza a alguien', option: 'Usuario a abrazar', title: '🤗 Abrazo', tenorQuery: 'anime hug', line: (a, b) => `${a} abrazó a ${b}` },
    kiss: { description: 'Besa a alguien', option: 'Usuario a besar', title: '💋 Beso', tenorQuery: 'anime kiss', line: (a, b) => `${a} besó a ${b}` },
    pat: { description: 'Acaricia a alguien', option: 'Usuario a acariciar', title: '👋 Caricia', tenorQuery: 'anime pat', line: (a, b) => `${a} acarició a ${b}` },
    slap: { description: 'Abofetea a alguien', option: 'Usuario a abofetear', title: '🖐️ Bofetada', tenorQuery: 'anime slap', line: (a, b) => `${a} abofeteó a ${b}` },
    punch: { description: 'Da un puñetazo', option: 'Usuario a golpear', title: '👊 Puñetazo', tenorQuery: 'anime punch', line: (a, b) => `${a} le dio un puñetazo a ${b}` },
    wink: { description: 'Guiña el ojo', option: 'Usuario al que guiñar', required: false, title: '😉 Guiño', tenorQuery: 'anime wink', line: (a, b) => `${a} le guiñó a ${b}`, selfLine: (a) => `${a} guiñó el ojo` },
    lick: { description: 'Lame a alguien', option: 'Usuario a lamer', title: '👅 Lamer', tenorQuery: 'anime lick', line: (a, b) => `${a} lamió a ${b}` },
    tickle: { description: 'Hace cosquillas', option: 'Usuario al que hacer cosquillas', title: '🤭 Cosquillas', tenorQuery: 'anime tickle', line: (a, b) => `${a} le hizo cosquillas a ${b}` },
    bite: { description: 'Muerde a alguien', option: 'Usuario a morder', title: '😬 Mordisco', tenorQuery: 'anime bite', line: (a, b) => `${a} mordió a ${b}` },
    poke: { description: 'Toca a alguien', option: 'Usuario a tocar', title: '👉 Toque', tenorQuery: 'anime poke', line: (a, b) => `${a} tocó a ${b}` },
    cuddle: { description: 'Se acurruca con alguien', option: 'Usuario con quien acurrucarse', title: '🧸 Acurrucarse', tenorQuery: 'anime cuddle', line: (a, b) => `${a} se acurrucó con ${b}` },
    highfive: { description: 'Choca los cinco', option: 'Usuario con quien chocar', title: '🙌 Chócalas', tenorQuery: 'anime highfive', line: (a, b) => `${a} chocó los cinco con ${b}` },
    handhold: { description: 'Toma de la mano', option: 'Usuario a quien tomar de la mano', title: '🤝 Manos', tenorQuery: 'anime handhold', line: (a, b) => `${a} tomó de la mano a ${b}` },
    feed: { description: 'Alimenta a alguien', option: 'Usuario a alimentar', title: '🍪 Alimentar', tenorQuery: 'anime feed', line: (a, b) => `${a} alimentó a ${b}` },
    nom: { description: 'Da un mordisquito', option: 'Usuario a mordisquear', title: '😋 Mordisquito', tenorQuery: 'anime nom', line: (a, b) => `${a} le dio un mordisquito a ${b}` },
    bonk: { description: 'Le da un bonk', option: 'Usuario a bonkear', title: '🔨 Bonk', tenorQuery: 'anime bonk', line: (a, b) => `${a} le dio un bonk a ${b}` },
    yeet: { description: 'Lanza a alguien', option: 'Usuario a lanzar', title: '💨 Lanzamiento', tenorQuery: 'anime yeet', line: (a, b) => `${a} lanzó a ${b}` },
    patada: { description: 'Da una patada', option: 'Usuario a patear', title: '🦵 Patada', tenorQuery: 'anime kick', gif: 'kick', line: (a, b) => `${a} pateó a ${b}` },
    blowkiss: { description: 'Manda un beso', option: 'Usuario al que mandar un beso', title: '😘 Beso al aire', tenorQuery: 'anime blow kiss', line: (a, b) => `${a} le mandó un beso a ${b}` },
    dance: { description: 'Se pone a bailar', option: 'Usuario con quien bailar', required: false, title: '💃 Baile', tenorQuery: 'anime dance', line: (a, b) => `${a} bailó con ${b}`, selfLine: (a) => `${a} se puso a bailar` },
    cry: { description: 'Llora', option: 'Usuario al que llorarle', required: false, title: '😢 Llanto', tenorQuery: 'anime cry', line: (a, b) => `${a} lloró con ${b}`, selfLine: (a) => `${a} se puso a llorar` },
    wave: { description: 'Saluda con la mano', option: 'Usuario al que saludar', required: false, title: '👋 Saludo', tenorQuery: 'anime wave', line: (a, b) => `${a} saludó a ${b}`, selfLine: (a) => `${a} saludó` }
};

function getActionMeta(action) {
    return ACTIONS[action] || null;
}

function mentionKeys(action, guildId, userId) {
    const scope = guildId || 'global';
    return {
        total: `fun:mentions:total:${scope}:${userId}`,
        action: `fun:mentions:${action}:${scope}:${userId}`
    };
}

function pairInteractionKeys(action, guildId, userAId, userBId) {
    const scope = guildId || 'global';
    const [left, right] = [String(userAId || ''), String(userBId || '')].sort();
    const pairKey = `${left}:${right}`;
    return {
        total: `fun:pair:total:${scope}:${pairKey}`,
        action: `fun:pair:${action}:${scope}:${pairKey}`
    };
}

async function ensureMentionsStoreLoaded() {
    if (mentionsCache) return mentionsCache;

    try {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
    } catch {
        // ignore
    }

    try {
        const raw = await fs.promises.readFile(MENTIONS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        mentionsCache = parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        mentionsCache = {};
    }

    return mentionsCache;
}

async function persistMentionsStore() {
    const snapshot = JSON.stringify(mentionsCache || {}, null, 2);

    // Serialize writes to avoid corrupted file on burst interactions.
    writeQueue = writeQueue.then(async () => {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
        await fs.promises.writeFile(MENTIONS_FILE, snapshot, 'utf8');
    }).catch(() => {});

    return writeQueue;
}

async function incrementMentionCount(action, guildId, userId) {
    await ensureMentionsStoreLoaded();
    const keys = mentionKeys(action, guildId, userId);

    const totalRaw = mentionsCache[keys.total] || 0;
    const actionRaw = mentionsCache[keys.action] || 0;

    const total = Number.parseInt(totalRaw, 10) + 1;
    const actionCount = Number.parseInt(actionRaw, 10) + 1;

    mentionsCache[keys.total] = total;
    mentionsCache[keys.action] = actionCount;
    await persistMentionsStore();

    return { total, actionCount };
}

async function incrementPairInteractionCount(action, guildId, userAId, userBId) {
    await ensureMentionsStoreLoaded();
    const keys = pairInteractionKeys(action, guildId, userAId, userBId);

    const totalRaw = mentionsCache[keys.total] || 0;
    const actionRaw = mentionsCache[keys.action] || 0;

    const total = Number.parseInt(totalRaw, 10) + 1;
    const actionCount = Number.parseInt(actionRaw, 10) + 1;

    mentionsCache[keys.total] = total;
    mentionsCache[keys.action] = actionCount;
    await persistMentionsStore();

    return { total, actionCount };
}

const FOOTER_TEXT_MAX = 2048;

function setInteractionFooter(embed, requesterTag, source = null, sourceLabel = '🎬 Anime:') {
    const base = `Solicitado por ${requesterTag}`;
    const v = source != null ? String(source).trim() : '';
    // Una sola línea: Discord suele truncar/ignorar saltos en footers.
    let text = v ? `${base} · ${sourceLabel} ${v}` : base;
    if (text.length > FOOTER_TEXT_MAX) {
        text = `${text.slice(0, FOOTER_TEXT_MAX - 3)}...`;
    }
    embed.setFooter({ text });
}

function decodeHtmlEntities(text) {
    return String(text || '')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ');
}

function getCachedTranslation(cacheKey) {
    const cached = translationCache.get(cacheKey);
    if (!cached) return null;
    if (cached.expiresAt <= Date.now()) {
        translationCache.delete(cacheKey);
        return null;
    }
    return cached.value;
}

function setCachedTranslation(cacheKey, value) {
    translationCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + TRANSLATION_CACHE_TTL_MS
    });
}

/** MyMemory limita la query; dejamos margen por codificacion en la URL. */
const MYMEMORY_QUERY_MAX = 450;

function isBadTranslationOutput(s) {
    const lower = String(s || '').toLowerCase();
    if (!lower) return true;
    if (lower.includes('invalid source language')) return true;
    if (lower.includes('example: langpair=')) return true;
    if (lower.includes('query length limit') || lower.includes('max allowed query')) return true;
    return false;
}

async function translateTextOnce(limited, langpair, options, fallbackOriginal) {
    const cacheKey = `${langpair}:${limited}`;
    const cached = getCachedTranslation(cacheKey);
    if (cached) return cached;

    if (translationInflight.has(cacheKey)) {
        return translationInflight.get(cacheKey);
    }

    const request = (async () => {
        try {
            const response = await axios.get('https://api.mymemory.translated.net/get', {
                timeout: options.timeout || 10000,
                params: {
                    q: limited,
                    langpair
                }
            });

            const translated = response?.data?.responseData?.translatedText;
            if (!translated || typeof translated !== 'string') return fallbackOriginal;

            const cleaned = decodeHtmlEntities(translated);
            if (!cleaned || isBadTranslationOutput(cleaned)) {
                return fallbackOriginal;
            }

            setCachedTranslation(cacheKey, cleaned);
            return cleaned;
        } catch {
            return fallbackOriginal;
        }
    })().finally(() => {
        translationInflight.delete(cacheKey);
    });

    translationInflight.set(cacheKey, request);
    return request;
}

async function translateText(text, langpair = 'en|es', options = {}) {
    if (!text || typeof text !== 'string') return text;

    const normalizedText = text.trim();
    if (!normalizedText) return text;

    if (normalizedText.length <= MYMEMORY_QUERY_MAX) {
        return translateTextOnce(normalizedText, langpair, options, normalizedText);
    }

    const chunks = [];
    for (let i = 0; i < normalizedText.length; i += MYMEMORY_QUERY_MAX) {
        chunks.push(normalizedText.slice(i, i + MYMEMORY_QUERY_MAX));
    }

    const parts = [];
    for (const chunk of chunks) {
        parts.push(await translateTextOnce(chunk, langpair, options, chunk));
    }
    return parts.join('').trim();
}

async function fetchFromWaifuPics(action) {
    const response = await gifHttp.get(`https://api.waifu.pics/sfw/${action}`);
    const url = response?.data?.url || null;
    return url ? { url, source: null } : null;
}

/**
 * Solo alias cuando nekos.best no tiene el nombre del comando pero sí un GIF
 * de la MISMA acción (no sustituir por otra emoción: lick ≠ peck/kiss).
 */
const NEKOS_CATEGORY_ALIASES = {
    patada: 'kick'
};

let nekosEndpointsCache = null;
let nekosEndpointsFetchedAt = 0;
const NEKOS_ENDPOINTS_TTL_MS = 6 * 60 * 60 * 1000;

async function getNekosEndpoints() {
    const now = Date.now();
    if (nekosEndpointsCache && now - nekosEndpointsFetchedAt < NEKOS_ENDPOINTS_TTL_MS) {
        return nekosEndpointsCache;
    }
    try {
        const response = await gifHttp.get('https://nekos.best/api/v2/endpoints');
        const data = response?.data && typeof response.data === 'object' ? response.data : {};
        nekosEndpointsCache = new Set(Object.keys(data));
        nekosEndpointsFetchedAt = now;
    } catch {
        if (!nekosEndpointsCache) nekosEndpointsCache = new Set();
    }
    return nekosEndpointsCache;
}

function resolveNekosCategory(action) {
    const meta = getActionMeta(action);
    const raw = String(meta?.gif || action || '').trim().toLowerCase();
    const aliased = NEKOS_CATEGORY_ALIASES[raw] || NEKOS_CATEGORY_ALIASES[action] || raw;
    return aliased;
}

async function fetchFromNekosBest(action) {
    const category = resolveNekosCategory(action);
    const endpoints = await getNekosEndpoints();
    if (endpoints.size && !endpoints.has(category)) {
        return null;
    }
    const response = await gifHttp.get(`https://nekos.best/api/v2/${category}`);
    const row = response?.data?.results?.[0];
    const url = row?.url || null;
    const source = row?.anime_name?.trim() || null;
    return url ? { url, source } : null;
}

async function fetchFromOtakuGifs(action) {
    const response = await gifHttp.get('https://api.otakugifs.xyz/gif', {
        params: { reaction: action }
    });
    const url = response?.data?.url || null;
    return url ? { url, source: null } : null;
}

async function fetchFromTenor(action) {
    if (!config.tenorApiKey) return null;
    const meta = getActionMeta(action);
    if (!meta) return null;

    const response = await gifHttp.get('https://tenor.googleapis.com/v2/search', {
        params: {
            key: config.tenorApiKey,
            q: meta.tenorQuery,
            limit: 10,
            media_filter: 'gif',
            contentfilter: 'medium',
            random: true
        }
    });

    const items = response?.data?.results || [];
    const item = items[Math.floor(Math.random() * items.length)] || items[0];
    const url = item?.media_formats?.gif?.url || null;
    if (!url) return null;
    const desc = item?.content_description?.trim();
    const title = item?.title?.trim();
    const source = desc || title || null;
    return { url, source };
}

async function fetchGifFromSearchTenor(query) {
    if (!config.tenorApiKey) return null;

    const response = await gifHttp.get('https://tenor.googleapis.com/v2/search', {
        params: {
            key: config.tenorApiKey,
            q: query,
            limit: 10,
            media_filter: 'gif',
            contentfilter: 'medium',
            random: true
        }
    });

    const items = response?.data?.results || [];
    const item = items[Math.floor(Math.random() * items.length)] || items[0];
    const url = item?.media_formats?.gif?.url || null;
    if (!url) return null;
    const desc = item?.content_description?.trim();
    const title = item?.title?.trim();
    const source = desc || title || null;
    return { url, source };
}

async function fetchGifFromGiphy(query) {
    const response = await gifHttp.get('https://api.giphy.com/v1/gifs/search', {
        params: {
            api_key: 'dc6zaTOxFJmzC',
            q: query,
            limit: 10
        }
    });

    const gifs = response?.data?.data || [];
    if (!gifs.length) return null;

    const chosen = gifs[Math.floor(Math.random() * gifs.length)];
    const url = chosen?.images?.original?.url || chosen?.images?.downsized_large?.url || chosen?.images?.fixed_height?.url || null;
    if (!url) return null;

    return {
        url,
        source: chosen?.title?.trim() || null
    };
}

async function fetchGifFromNekosFallback(query) {
    const response = await gifHttp.get(
        `https://nekos.life/api/v2/img/${query.toLowerCase().includes('anime') ? 'smug' : 'cuddle'}`
    );

    const url = response?.data?.url || null;
    return url ? { url, source: null } : null;
}

function getRecentGifList(cacheKey) {
    return gifRecent.get(cacheKey) || [];
}

function rememberGif(cacheKey, value) {
    if (!value?.url) return;

    const current = getRecentGifList(cacheKey).filter((item) => item?.url && item.url !== value.url);
    current.unshift(value);
    gifRecent.set(cacheKey, current.slice(0, GIF_RECENT_LIMIT));
}

function isRecentGif(cacheKey, url) {
    if (!url) return false;
    return getRecentGifList(cacheKey).some((item) => item?.url === url);
}

function shuffleItems(items) {
    return [...items].sort(() => Math.random() - 0.5);
}

async function resolveGif(cacheKey, providers, options = {}) {
    if (gifInflight.has(cacheKey)) {
        return gifInflight.get(cacheKey);
    }

    const preferSource = options.preferSource === true;

    const pickResult = (results) => {
        if (!results.length) return null;
        if (preferSource) {
            const withSource = results.filter((result) => String(result?.source || '').trim());
            if (withSource.length) {
                return withSource[Math.floor(Math.random() * withSource.length)];
            }
        }
        return results[Math.floor(Math.random() * results.length)] || null;
    };

    const request = (async () => {
        let fallback = null;

        for (let attempt = 0; attempt < 3; attempt += 1) {
            const settled = await Promise.allSettled(
                shuffleItems(providers).map((provider) => Promise.resolve().then(() => provider()))
            );

            const results = settled
                .filter((entry) => entry.status === 'fulfilled' && entry.value?.url)
                .map((entry) => entry.value);

            if (!results.length) continue;

            if (!fallback) {
                fallback = pickResult(results);
            }

            const freshResults = results.filter((result) => !isRecentGif(cacheKey, result.url));
            const selected = freshResults.length ? pickResult(freshResults) : null;

            if (selected?.url) {
                rememberGif(cacheKey, selected);
                return selected;
            }
        }

        if (fallback?.url) {
            rememberGif(cacheKey, fallback);
            return fallback;
        }

        return { url: null, source: null };
    })()
        .finally(() => {
            gifInflight.delete(cacheKey);
        });

    gifInflight.set(cacheKey, request);
    return request;
}

async function fetchFromPurrbot(action) {
    const category = String(action || '').trim().toLowerCase();
    if (!category) return null;
    const response = await gifHttp.get(`https://api.purrbot.site/v2/img/sfw/${category}/gif`, {
        validateStatus: (status) => status >= 200 && status < 500
    });
    const url = response?.data?.link || response?.data?.url || null;
    return url ? { url, source: null } : null;
}

async function fetchInteractionGif(action) {
    const meta = getActionMeta(action);
    // Categoría “real” del comando (otaku/purrbot/waifu/tenor). No usar alias de nekos aquí.
    const reaction = String(meta?.gif || action || '').trim().toLowerCase();
    const nekosCategory = resolveNekosCategory(action);
    const cacheKey = `action:${reaction}`;
    let nekosFallback = null;

    // Preferir nekos.best solo si tiene esa reacción (trae anime_name).
    // Nunca mapear lick→peck/kiss: el GIF tiene que ser de la acción pedida.
    for (let tryN = 0; tryN < 5; tryN += 1) {
        try {
            const fromNekos = await fetchFromNekosBest(action);
            if (!fromNekos?.url) break;
            const hasAnime = Boolean(String(fromNekos.source || '').trim());
            if (!hasAnime) {
                if (!nekosFallback) nekosFallback = fromNekos;
                continue;
            }
            if (!isRecentGif(cacheKey, fromNekos.url) || tryN >= 2) {
                rememberGif(cacheKey, fromNekos);
                return fromNekos;
            }
        } catch {
            break;
        }
    }

    // Sin nekos (p. ej. lick): priorizar APIs con esa reacción real; Tenor puede aportar título/anime.
    const resolved = await resolveGif(cacheKey, [
        () => fetchFromOtakuGifs(reaction),
        () => fetchFromPurrbot(reaction),
        () => fetchFromWaifuPics(reaction),
        () => fetchFromTenor(action),
        () => fetchFromNekosBest(action)
    ], { preferSource: true });

    if (String(resolved?.source || '').trim()) return resolved;
    if (resolved?.url) return resolved;
    // Solo reutilizar nekos sin anime si era la misma categoría (no un alias distinto).
    if (nekosFallback?.url && nekosCategory === reaction) {
        rememberGif(cacheKey, nekosFallback);
        return nekosFallback;
    }
    return resolved || { url: null, source: null };
}

async function fetchSearchGif(query) {
    const normalizedQuery = (query || '').trim().toLowerCase();
    if (!normalizedQuery) return { url: null, source: null };

    const providers = [];
    if (config.tenorApiKey) {
        providers.push(() => fetchGifFromSearchTenor(normalizedQuery));
    }
    providers.push(() => fetchGifFromGiphy(normalizedQuery));

    const cacheKey = `search:${normalizedQuery}`;
    const primaryResult = await resolveGif(cacheKey, providers);
    if (primaryResult?.url) return primaryResult;

    return fetchGifFromNekosFallback(normalizedQuery).catch(() => ({ url: null, source: null }));
}

function createReturnComponents(action, authorId, targetId) {
    const meta = getActionMeta(action);
    if (!meta) return [];

    const customId = `fun_return_${action}_${authorId}_${targetId}`;
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(customId)
            .setStyle(ButtonStyle.Secondary)
            .setLabel('Devolver')
    );

    return [row];
}

function parseReturnCustomId(customId) {
    const parts = (customId || '').split('_');
    if (parts.length < 5) return null;
    if (parts[0] !== 'fun' || parts[1] !== 'return') return null;

    return {
        action: parts[2],
        authorId: parts[3],
        targetId: parts[4]
    };
}

async function handleReturnInteraction(interaction) {
    const parsed = parseReturnCustomId(interaction.customId);
    if (!parsed) return false;

    const meta = getActionMeta(parsed.action);
    if (!meta) {
        await interaction.reply({ content: '❌ Interacción inválida.', flags: 64 }).catch(() => {});
        return true;
    }

    if (interaction.user.id !== parsed.targetId) {
        await interaction.reply({ content: '❌ Solo el usuario mencionado puede devolver esta interacción.', flags: 64 }).catch(() => {});
        return true;
    }

    await interaction.deferReply().catch(() => {});

    const [media, counts, pairCounts] = await Promise.all([
        fetchInteractionGif(parsed.action),
        incrementMentionCount(parsed.action, interaction.guild?.id || null, parsed.authorId).catch(() => ({ total: null, actionCount: null })),
        incrementPairInteractionCount(parsed.action, interaction.guild?.id || null, interaction.user.id, parsed.authorId).catch(() => ({ total: null, actionCount: null }))
    ]);

    const embed = new EmbedBuilder()
        .setColor(config.embedColor)
        .setTitle(`${meta.title} (Devolución)`)
        .setDescription(meta.line(`<@${interaction.user.id}>`, `<@${parsed.authorId}>`));

    if (Number.isFinite(counts?.total) && Number.isFinite(counts?.actionCount)) {
        embed.addFields({
            name: '📊 Conteo',
            value: `Menciones a <@${parsed.authorId}>: **${counts.total}** total (**${counts.actionCount}** en ${parsed.action})`,
            inline: false
        });
    }

    if (Number.isFinite(pairCounts?.total) && Number.isFinite(pairCounts?.actionCount)) {
        embed.addFields({
            name: '🤝 Interacciones Entre Ambos',
            value: `**${pairCounts.total}** devoluciones total (**${pairCounts.actionCount}** en ${parsed.action})`,
            inline: false
        });
    }

    if (media?.url) embed.setImage(media.url);
    setInteractionFooter(embed, interaction.user.tag, media?.source);

    const disabledRows = (interaction.message.components || []).map((row) => {
        const clone = ActionRowBuilder.from(row);
        clone.components.forEach((component) => component.setDisabled(true));
        return clone;
    });

    await interaction.message.edit({ components: disabledRows }).catch(() => {});
    await interaction.editReply({ embeds: [embed] }).catch(() => {});
    return true;
}

module.exports = {
    ACTIONS,
    getActionMeta,
    fetchInteractionGif,
    fetchSearchGif,
    translateText,
    setInteractionFooter,
    incrementMentionCount,
    createReturnComponents,
    handleReturnInteraction
};
