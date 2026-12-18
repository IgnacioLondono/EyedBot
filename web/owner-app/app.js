const STORAGE_KEY = 'eyedbot.ownerApp.apiBase';
const VERSION_KEY = 'eyedbot.ownerApp.versionBuild';
const SAMPLE_RATE = 48000;
const VERSION_POLL_MS = 60_000;

const els = {
  auth: document.getElementById('view-auth'),
  authMessage: document.getElementById('authMessage'),
  btnLogin: document.getElementById('btnLogin'),
  btnRetryAuth: document.getElementById('btnRetryAuth'),
  appMain: document.getElementById('appMain'),
  mainNav: document.getElementById('mainNav'),
  headerSub: document.getElementById('headerSub'),
  connPill: document.getElementById('connPill'),
  toast: document.getElementById('toast'),
  keepAliveAudio: document.getElementById('keepAliveAudio'),
  apiBaseInput: document.getElementById('apiBaseInput'),
  apiBaseHint: document.getElementById('apiBaseHint'),
  accountLine: document.getElementById('accountLine'),
  views: {
    audio: document.getElementById('view-audio'),
    overview: document.getElementById('view-overview'),
    users: document.getElementById('view-users'),
    bots: document.getElementById('view-bots'),
    more: document.getElementById('view-more'),
    web: document.getElementById('view-web'),
    guilds: document.getElementById('view-guilds'),
    logs: document.getElementById('view-logs'),
    settings: document.getElementById('view-settings')
  }
};

const state = {
  user: null,
  isOwner: false,
  apiBase: '',
  listening: false,
  selfDeaf: false,
  ws: null,
  speakers: new Map(),
  audio: null,
  wakeLock: null,
  reconnectTimer: null,
  deferredInstall: null,
  webConfig: null,
  usersCache: [],
  guildControlCache: [],
  botsCache: [],
  voiceGuilds: [],
  voiceChannels: [],
  guildIcons: new Map(),
  appVersion: null,
  updateReady: false,
  waitingWorker: null
};

let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function discordAvatarUrl(userId, avatar, size = 128) {
  const id = String(userId || '').trim();
  if (!id) return 'https://cdn.discordapp.com/embed/avatars/0.png';
  const raw = String(avatar || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw) {
    const ext = raw.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${id}/${raw}.${ext}?size=${size}`;
  }
  try {
    const index = Number(BigInt(id) % BigInt(6));
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return 'https://cdn.discordapp.com/embed/avatars/0.png';
  }
}

function discordGuildIconUrl(guildId, icon, size = 128) {
  const id = String(guildId || '').trim();
  const raw = String(icon || '').trim();
  if (!id) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (!raw) return '';
  const ext = raw.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${id}/${raw}.${ext}?size=${size}`;
}

function rememberGuildIcon(guildId, iconOrUrl) {
  const id = String(guildId || '').trim();
  if (!id) return;
  const url = /^https?:\/\//i.test(String(iconOrUrl || ''))
    ? String(iconOrUrl)
    : discordGuildIconUrl(id, iconOrUrl);
  if (url) state.guildIcons.set(id, url);
}

function guildIcon(guildId) {
  return state.guildIcons.get(String(guildId || '')) || '';
}

function imgTag(src, { round = false, size = '', fallback = 'EB' } = {}) {
  const cls = `avatar${round ? ' round' : ''}${size ? ` ${size}` : ''}`;
  if (!src) return `<span class="${cls} avatar-fallback">${escapeHtml(fallback)}</span>`;
  return `<img class="${cls}" src="${escapeHtml(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${escapeHtml(fallback)}" onerror="this.onerror=null;this.className+=' avatar-fallback';this.removeAttribute('src');this.outerHTML='<span class=\\'${cls} avatar-fallback\\'>'+this.dataset.fallback+'</span>'" />`;
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'EB';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

function normalizeBase(raw) {
  const value = String(raw || '').trim().replace(/\/+$/, '');
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.origin;
  } catch {
    return '';
  }
}

function loadApiBase() {
  const stored = normalizeBase(localStorage.getItem(STORAGE_KEY) || '');
  // En APK/WebView siempre apuntamos a la API pública si no hay override.
  const fallback = 'https://eyedbot.eyedcomun.me';
  const onEyedHost = /eyedbot\.eyedcomun\.me$/i.test(window.location.hostname);
  state.apiBase = stored || (onEyedHost ? '' : fallback);
  if (els.apiBaseInput) els.apiBaseInput.value = state.apiBase || (onEyedHost ? window.location.origin : fallback);
  updateApiHint();
}

function updateApiHint() {
  const effective = state.apiBase || window.location.origin;
  const same = !state.apiBase || state.apiBase === window.location.origin;
  els.apiBaseHint.textContent = same
    ? `Usando origen actual: ${effective}`
    : `API remota: ${effective}`;
}

function apiUrl(path) {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${state.apiBase || ''}${clean}`;
}

function wsUrl(pathWithQuery) {
  const base = state.apiBase || window.location.origin;
  const url = new URL(pathWithQuery, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

async function api(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw Object.assign(new Error(`Respuesta no JSON (${response.status})`), { status: response.status });
    }
  }
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || data?.message || `Error HTTP ${response.status}`), {
      status: response.status,
      data
    });
  }
  return data;
}

function showToast(message, ms = 3200) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), ms);
}

function setPill(el, mode, text) {
  el.className = `pill ${mode || ''}`.trim();
  el.textContent = text;
}

function setView(name) {
  const target = els.views[name] ? name : 'overview';
  Object.entries(els.views).forEach(([key, node]) => {
    if (!node) return;
    node.classList.toggle('hidden', key !== target);
  });
  const dockActive = ['web', 'guilds', 'logs', 'settings'].includes(target) ? 'more' : target;
  els.mainNav.querySelectorAll('button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === dockActive);
  });
  if (target === 'overview') refreshOverview().catch(() => {});
  if (target === 'users') refreshUsers().catch(() => {});
  if (target === 'web') refreshWebConfig().catch(() => {});
  if (target === 'bots') refreshBots().catch(() => {});
  if (target === 'guilds') refreshGuildControl().catch(() => {});
  if (target === 'logs') refreshLogs().catch(() => {});
  if (target === 'settings') checkForUpdates({ silent: true }).catch(() => {});
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showAuthedUi(ok) {
  els.auth.classList.toggle('hidden', ok);
  els.appMain.classList.toggle('hidden', !ok);
  els.mainNav.classList.toggle('hidden', !ok);
}

function formatUptime(msOrSec) {
  let total = Number(msOrSec) || 0;
  if (total > 1e10) total = Math.floor(total / 1000);
  else if (total > 1e7) total = Math.floor(total / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${m}m`;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
}

/* ---------------- Auth ---------------- */
async function refreshAuth() {
  els.authMessage.textContent = 'Comprobando sesión…';
  setPill(els.connPill, 'warn', 'Conectando');
  try {
    const data = await api('/api/user');
    state.user = data.user || null;
    state.isOwner = data.isOwner === true;
    if (!state.user) {
      showAuthedUi(false);
      setPill(els.connPill, 'err', 'Sin sesión');
      els.authMessage.textContent = 'No hay sesión. Entra con Discord.';
      return;
    }
    if (!state.isOwner) {
      showAuthedUi(false);
      setPill(els.connPill, 'err', 'Sin acceso');
      els.authMessage.textContent = 'Esta app es solo para el propietario de EyedBot.';
      return;
    }
    const tag = state.user.global_name || state.user.username || state.user.id;
    const avatar = discordAvatarUrl(state.user.id, state.user.avatar || state.user.avatarUrl);
    els.accountLine.textContent = `${state.user.id}`;
    const accountName = document.getElementById('accountName');
    if (accountName) accountName.textContent = tag;
    const accountAvatar = document.getElementById('accountAvatar');
    if (accountAvatar) {
      accountAvatar.src = avatar;
      accountAvatar.alt = tag;
    }
    document.getElementById('userChip')?.classList.remove('hidden');
    const chipAvatar = document.getElementById('userChipAvatar');
    const chipName = document.getElementById('userChipName');
    if (chipAvatar) chipAvatar.src = avatar;
    if (chipName) chipName.textContent = tag;
    els.headerSub.textContent = tag;
    setPill(els.connPill, 'ok', 'Owner');
    showAuthedUi(true);
    warmGuildIcons().catch(() => {});
    await loadVoiceGuilds();
  } catch (error) {
    showAuthedUi(false);
    setPill(els.connPill, 'err', 'Error');
    els.authMessage.textContent = error.status === 401
      ? 'No autenticado. Entra con Discord.'
      : (error.message || 'No se pudo comprobar la sesión.');
  }
}

function login() {
  window.location.href = apiUrl(`/auth/discord?next=${encodeURIComponent('/owner-app/')}`);
}

function logout() {
  window.location.href = apiUrl('/logout');
}

/* ---------------- Audio ---------------- */
async function warmGuildIcons() {
  try {
    const data = await api('/api/admin/main-bot/guild-control');
    const guilds = Array.isArray(data.guilds) ? data.guilds : [];
    guilds.forEach((g) => rememberGuildIcon(g.guildId || g.id, g.iconUrl || g.icon));
  } catch {
    // opcional
  }
}

function renderGuildPicker() {
  const box = document.getElementById('guildPicker');
  const selected = document.getElementById('guildSelect').value;
  if (!state.voiceGuilds.length) {
    box.innerHTML = '<p class="muted">Sin servidores.</p>';
    return;
  }
  box.innerHTML = state.voiceGuilds.map((g) => {
    const icon = guildIcon(g.id) || discordGuildIconUrl(g.id, g.icon);
    const active = String(selected) === String(g.id);
    return `<button type="button" class="picker-card ${active ? 'selected' : ''}" data-guild-pick="${escapeHtml(g.id)}">
      ${imgTag(icon, { fallback: initials(g.name) })}
      <div><strong>${escapeHtml(g.name)}</strong><div class="meta">${escapeHtml(g.id)}</div></div>
    </button>`;
  }).join('');
}

function renderChannelPicker() {
  const box = document.getElementById('channelPicker');
  const selected = document.getElementById('channelSelect').value;
  if (!document.getElementById('guildSelect').value) {
    box.innerHTML = '<p class="muted">Elige un servidor.</p>';
    return;
  }
  if (!state.voiceChannels.length) {
    box.innerHTML = '<p class="muted">Sin canales de voz.</p>';
    return;
  }
  box.innerHTML = state.voiceChannels.map((ch) => {
    const count = Number(ch.memberCount || ch.members || 0);
    const tags = [];
    if (count > 0) tags.push(`${count} conectado${count === 1 ? '' : 's'}`);
    if (ch.botConnected) tags.push('bot');
    if (ch.ttsSession) tags.push('TTS');
    const active = String(selected) === String(ch.id);
    return `<button type="button" class="picker-card ${active ? 'selected' : ''}" data-channel-pick="${escapeHtml(ch.id)}">
      <span class="avatar avatar-fallback">${ch.type === 'stage' ? 'S' : 'V'}</span>
      <div><strong>${escapeHtml(ch.name)}</strong><div class="meta">${escapeHtml(tags.join(' · ') || 'vacío')}</div></div>
    </button>`;
  }).join('');
}

async function loadVoiceGuilds() {
  const box = document.getElementById('guildPicker');
  box.innerHTML = '<p class="muted">Cargando servidores…</p>';
  document.getElementById('guildSelect').value = '';
  document.getElementById('channelSelect').value = '';
  state.voiceChannels = [];
  renderChannelPicker();
  try {
    const data = await api('/api/owner/voice-monitor/guilds');
    state.voiceGuilds = Array.isArray(data.guilds) ? data.guilds : [];
    state.voiceGuilds.forEach((g) => rememberGuildIcon(g.id, g.iconUrl || g.icon));
    renderGuildPicker();
  } catch (error) {
    box.innerHTML = `<p class="muted">${escapeHtml(error.message)}</p>`;
    showToast(error.message);
  }
}

async function loadVoiceChannels(guildId) {
  document.getElementById('guildSelect').value = guildId || '';
  document.getElementById('channelSelect').value = '';
  renderGuildPicker();
  const box = document.getElementById('channelPicker');
  if (!guildId) {
    state.voiceChannels = [];
    renderChannelPicker();
    return;
  }
  box.innerHTML = '<p class="muted">Cargando canales…</p>';
  try {
    const data = await api(`/api/owner/voice-monitor/guilds/${encodeURIComponent(guildId)}/channels`);
    state.voiceChannels = Array.isArray(data.channels) ? data.channels : [];
    renderChannelPicker();
  } catch (error) {
    box.innerHTML = `<p class="muted">${escapeHtml(error.message)}</p>`;
    showToast(error.message);
  }
}

function createAudioEngine() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: SAMPLE_RATE });
  const master = ctx.createGain();
  // Un poco por debajo de 1 para dejar margen al compresor y evitar saturación.
  master.gain.value = 0.82;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 18;
  compressor.ratio.value = 3.5;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.18;
  const dest = ctx.createMediaStreamDestination();
  master.connect(compressor);
  compressor.connect(dest);
  compressor.connect(ctx.destination);

  const keepOsc = ctx.createOscillator();
  const keepGain = ctx.createGain();
  keepOsc.frequency.value = 20;
  keepGain.gain.value = 0.0001;
  keepOsc.connect(keepGain);
  keepGain.connect(dest);
  keepOsc.start();

  let nextTime = 0;
  let peak = 0;
  const meter = document.getElementById('levelMeter');

  function enqueuePcm(int16) {
    if (!int16?.length) return;
    const buffer = ctx.createBuffer(1, int16.length, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    let localPeak = 0;
    for (let i = 0; i < int16.length; i += 1) {
      // Soft clip en cliente por si llega un pico residual.
      const raw = int16[i] / 32768;
      const sample = Math.tanh(raw * 0.95) / 0.95;
      channel[i] = sample;
      const abs = Math.abs(sample);
      if (abs > localPeak) localPeak = abs;
    }
    peak = Math.max(peak * 0.85, localPeak);
    meter.style.width = `${Math.min(100, Math.round(peak * 140))}%`;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(master);
    const now = ctx.currentTime;
    // Buffer un poco más largo → menos clics por jitter de red.
    if (nextTime < now + 0.05) nextTime = now + 0.05;
    src.start(nextTime);
    nextTime += buffer.duration;
  }

  async function unlock() {
    if (ctx.state === 'suspended') await ctx.resume();
    els.keepAliveAudio.srcObject = dest.stream;
    try { await els.keepAliveAudio.play(); } catch { /* ignore */ }
  }

  function dispose() {
    try { keepOsc.stop(); } catch { /* ignore */ }
    try { ctx.close(); } catch { /* ignore */ }
    els.keepAliveAudio.srcObject = null;
    meter.style.width = '0%';
  }

  return { enqueuePcm, unlock, dispose };
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => { state.wakeLock = null; });
    }
  } catch { /* ignore */ }
}

function releaseWakeLock() {
  try { state.wakeLock?.release(); } catch { /* ignore */ }
  state.wakeLock = null;
}

function setupMediaSession(label) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: label || 'Audio en vivo',
      artist: 'EyedBot Owner',
      album: 'Monitor de voz',
      artwork: [
        { src: '/owner-app/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/owner-app/icons/icon-512.png', sizes: '512x512', type: 'image/png' }
      ]
    });
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('pause', () => { stopListening().catch(() => {}); });
    navigator.mediaSession.setActionHandler('stop', () => { stopListening().catch(() => {}); });
    navigator.mediaSession.setActionHandler('play', () => {});
  } catch { /* ignore */ }
}

function clearMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.metadata = null;
  } catch { /* ignore */ }
}

function renderSpeakers() {
  const box = document.getElementById('speakersList');
  if (!state.speakers.size) {
    box.innerHTML = '<p class="muted">Sin hablantes aún.</p>';
    return;
  }
  const now = Date.now();
  box.innerHTML = [...state.speakers.values()].map((sp) => {
    const active = now - (sp.lastHeard || 0) < 800;
    const name = sp.name || `Hablante ${sp.id}`;
    const avatar = sp.avatarUrl || (sp.userId ? discordAvatarUrl(sp.userId, sp.avatar) : '');
    return `<div class="speaker ${active ? 'active' : ''}">
      <div class="item-main">${imgTag(avatar, { round: true, size: 'sm', fallback: initials(name) })}<span>${escapeHtml(name)}</span></div>
      <span class="muted">${active ? 'hablando' : 'quieto'}</span>
    </div>`;
  }).join('');
}

function handleControlMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'speaker' && msg.speaker) {
    const prev = state.speakers.get(msg.speaker.id);
    state.speakers.set(msg.speaker.id, {
      id: msg.speaker.id,
      name: msg.speaker.name,
      lastHeard: prev?.lastHeard || 0
    });
    renderSpeakers();
  }
  if (msg.type === 'speaking' && Array.isArray(msg.speakerIds)) {
    const now = Date.now();
    msg.speakerIds.forEach((id) => {
      const sid = Number(id) || 0;
      if (!sid) return;
      const known = state.speakers.get(sid) || { id: sid, name: `Hablante ${sid}` };
      known.lastHeard = now;
      state.speakers.set(sid, known);
    });
    renderSpeakers();
  }
  if (typeof msg.selfDeaf === 'boolean') {
    state.selfDeaf = msg.selfDeaf;
    document.getElementById('btnToggleDeaf').textContent = state.selfDeaf
      ? 'Dejar de ensordecer'
      : 'Ensordecer bot';
  }
}

function handleBinaryFrame(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 5 || bytes[0] !== 2) return;
  const speakerId = bytes[1] | (bytes[2] << 8);
  const pcmBytes = bytes.subarray(3);
  if (pcmBytes.byteLength % 2 !== 0) return;
  // Copiar a offset alineado: el header de 3 bytes deja byteOffset impar.
  const aligned = new Uint8Array(pcmBytes.byteLength);
  aligned.set(pcmBytes);
  const samples = new Int16Array(aligned.buffer);
  if (speakerId > 0) {
    const known = state.speakers.get(speakerId) || { id: speakerId, name: `Hablante ${speakerId}` };
    known.lastHeard = Date.now();
    state.speakers.set(speakerId, known);
  }
  state.audio?.enqueuePcm(samples);
}

async function connectAudioSocket() {
  const ticketData = await api('/api/owner/voice-monitor/ws-ticket');
  const ticket = ticketData?.ticket;
  if (!ticket) throw new Error('No se recibió ticket de audio.');
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl(`/api/owner/voice-monitor/audio?ticket=${encodeURIComponent(ticket)}`));
    socket.binaryType = 'arraybuffer';
    let opened = false;
    socket.addEventListener('open', () => { opened = true; resolve(socket); });
    socket.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        try { handleControlMessage(JSON.parse(event.data)); } catch { /* ignore */ }
        return;
      }
      handleBinaryFrame(event.data);
    });
    socket.addEventListener('close', () => {
      if (state.ws === socket) {
        state.ws = null;
        if (state.listening) {
          setPill(document.getElementById('listenPill'), 'warn', 'Reconectando…');
          scheduleReconnect();
        }
      }
    });
    socket.addEventListener('error', () => {
      if (!opened) reject(new Error('No se pudo abrir el WebSocket de audio.'));
    });
  });
}

function scheduleReconnect() {
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = setTimeout(async () => {
    if (!state.listening) return;
    try {
      state.ws = await connectAudioSocket();
      setPill(document.getElementById('listenPill'), 'live', 'Escuchando');
      showToast('Audio reconectado');
    } catch (error) {
      setPill(document.getElementById('listenPill'), 'err', 'Sin audio');
      showToast(error.message);
      scheduleReconnect();
    }
  }, 1500);
}

async function startListening() {
  const guildId = document.getElementById('guildSelect').value;
  const channelId = document.getElementById('channelSelect').value;
  if (!guildId || !channelId) return showToast('Elige servidor y canal');
  if (!document.getElementById('consentCheck').checked) return showToast('Marca el consentimiento');

  const startBtn = document.getElementById('btnStartListen');
  startBtn.disabled = true;
  try {
    state.audio?.dispose();
    state.audio = createAudioEngine();
    await state.audio.unlock();
    const status = await api('/api/owner/voice-monitor/start', {
      method: 'POST',
      body: JSON.stringify({ guildId, channelId, consented: true })
    });
    state.selfDeaf = status?.selfDeaf === true;
    state.speakers.clear();
    renderSpeakers();
    document.getElementById('btnToggleDeaf').textContent = state.selfDeaf
      ? 'Dejar de ensordecer'
      : 'Ensordecer bot';
    state.ws = await connectAudioSocket();
    state.listening = true;
    document.getElementById('btnStopListen').disabled = false;
    document.getElementById('btnToggleDeaf').disabled = false;
    setPill(document.getElementById('listenPill'), 'live', 'Escuchando');
    setupMediaSession(status?.channelName || 'Audio en vivo');
    await requestWakeLock();
    showToast('Escuchando en vivo');
  } catch (error) {
    state.listening = false;
    try { state.ws?.close(); } catch { /* ignore */ }
    state.ws = null;
    state.audio?.dispose();
    state.audio = null;
    setPill(document.getElementById('listenPill'), '', 'Detenido');
    showToast(error.message);
  } finally {
    startBtn.disabled = false;
  }
}

async function stopListening() {
  clearTimeout(state.reconnectTimer);
  state.listening = false;
  try { state.ws?.close(); } catch { /* ignore */ }
  state.ws = null;
  state.audio?.dispose();
  state.audio = null;
  releaseWakeLock();
  clearMediaSession();
  document.getElementById('btnStopListen').disabled = true;
  document.getElementById('btnToggleDeaf').disabled = true;
  setPill(document.getElementById('listenPill'), '', 'Detenido');
  document.getElementById('levelMeter').style.width = '0%';
  try {
    await api('/api/owner/voice-monitor/stop', { method: 'POST', body: '{}' });
    showToast('Monitor detenido');
  } catch (error) {
    showToast(error.message);
  }
}

async function toggleDeaf() {
  try {
    const status = await api('/api/owner/voice-monitor/self-deafen', {
      method: 'POST',
      body: JSON.stringify({ selfDeaf: !state.selfDeaf })
    });
    state.selfDeaf = status?.selfDeaf === true;
    document.getElementById('btnToggleDeaf').textContent = state.selfDeaf
      ? 'Dejar de ensordecer'
      : 'Ensordecer bot';
    showToast(state.selfDeaf ? 'Bot ensordecido' : 'Bot escuchando');
  } catch (error) {
    showToast(error.message);
  }
}

/* ---------------- Overview ---------------- */
async function refreshOverview() {
  const grid = document.getElementById('statsGrid');
  const systemKv = document.getElementById('systemKv');
  try {
    const [stats, mode] = await Promise.all([
      api('/api/stats'),
      api('/api/owner/panel-mode').catch(() => null)
    ]);
    grid.innerHTML = [
      ['Servidores', stats.guilds ?? '—'],
      ['Usuarios cache', stats.users ?? '—'],
      ['Canales', stats.channels ?? '—'],
      ['Comandos', stats.commands ?? '—'],
      ['Ping', stats.ping != null ? `${stats.ping} ms` : '—'],
      ['Uptime', formatUptime(stats.uptime)]
    ].map(([label, value]) => (
      `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    )).join('');

    const mem = stats.memory || {};
    systemKv.innerHTML = [
      ['Node', stats.nodeVersion || '—'],
      ['Plataforma', stats.platform || '—'],
      ['RSS', formatBytes(mem.rss)],
      ['Heap usado', formatBytes(mem.heapUsed)],
      ['Heap total', formatBytes(mem.heapTotal)]
    ].map(([k, v]) => `<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');

    const enabled = mode?.ownerModeEnabled !== false;
    document.getElementById('ownerModeLine').textContent = enabled
      ? 'Modo propietario activo'
      : 'Modo propietario desactivado (te ves como usuario normal en el panel)';
  } catch (error) {
    showToast(error.message);
  }
}

async function setOwnerMode(enabled) {
  try {
    await api('/api/owner/panel-mode', {
      method: 'POST',
      body: JSON.stringify({ enabled })
    });
    showToast(enabled ? 'Modo propietario activo' : 'Modo propietario desactivado');
    await refreshOverview();
  } catch (error) {
    showToast(error.message);
  }
}

/* ---------------- Users ---------------- */
function renderUsers(filter = '') {
  const q = filter.trim().toLowerCase();
  const list = document.getElementById('usersList');
  const users = state.usersCache.filter((u) => {
    if (!q) return true;
    return `${u.globalName} ${u.username} ${u.userId}`.toLowerCase().includes(q);
  }).slice(0, 40);

  if (!users.length) {
    list.innerHTML = '<p class="muted">Sin resultados.</p>';
    return;
  }

  list.innerHTML = users.map((u) => {
    const name = u.globalName || u.username || u.userId;
    const billing = u.billing?.active ? 'EyedPlus+' : (u.billing?.status || 'inactive');
    const avatar = u.avatarUrl || discordAvatarUrl(u.userId, u.avatar);
    const guilds = (u.managedGuilds?.length ? u.managedGuilds : u.guilds || []).slice(0, 4);
    guilds.forEach((g) => rememberGuildIcon(g.id, g.iconUrl || g.icon));
    const guildStrip = guilds.length
      ? `<div class="row" style="margin-top:8px">${guilds.map((g) => {
        const icon = g.iconUrl || guildIcon(g.id) || discordGuildIconUrl(g.id, g.icon);
        return `<span class="pill" title="${escapeHtml(g.name)}">${imgTag(icon, { size: 'sm', fallback: initials(g.name) })} <span>${escapeHtml(g.name)}</span></span>`;
      }).join('')}</div>`
      : '';
    return `
      <div class="item" data-user="${escapeHtml(u.userId)}">
        <div class="item-head">
          <div class="item-main">
            ${imgTag(avatar, { round: true, fallback: initials(name) })}
            <div>
              <strong>${escapeHtml(name)}</strong>
              <div class="muted">${escapeHtml(u.userId)} · ${escapeHtml(u.loginCount || 0)} accesos · ${escapeHtml(u.managedGuildCount || u.guildCount || 0)} guilds</div>
              <div class="muted">Último: ${escapeHtml(formatDate(u.lastLoginAt))}</div>
            </div>
          </div>
          <span class="pill ${u.billing?.active ? 'ok' : ''}">${escapeHtml(billing)}</span>
        </div>
        ${guildStrip}
        <div class="item-actions">
          <button type="button" class="btn btn-sm btn-ok" data-bill="grant">Plus 30d</button>
          <button type="button" class="btn btn-sm" data-bill="trial">Prueba 7d</button>
          <button type="button" class="btn btn-sm btn-danger" data-bill="revoke">Quitar</button>
        </div>
      </div>`;
  }).join('');
}

async function refreshUsers() {
  try {
    const data = await api('/api/admin/login-registry');
    const summary = data.summary || {};
    document.getElementById('registrySummary').textContent =
      `${summary.uniqueUsers ?? '—'} usuarios · ${summary.totalLogins ?? '—'} accesos · ${summary.uniqueGuildsSeen ?? '—'} servidores`;
    state.usersCache = Array.isArray(data.users) ? data.users : [];
    renderUsers(document.getElementById('userSearch').value);
  } catch (error) {
    showToast(error.message);
  }
}

async function billingAction(userId, action) {
  const body = action === 'revoke'
    ? { action: 'revoke' }
    : { action, days: action === 'trial' ? 7 : 30 };
  try {
    await api(`/api/admin/user/${encodeURIComponent(userId)}/billing`, {
      method: 'PUT',
      body: JSON.stringify(body)
    });
    showToast('Billing actualizado');
    await refreshUsers();
  } catch (error) {
    showToast(error.message);
  }
}

/* ---------------- Web config ---------------- */
function renderWebConfig(config) {
  const form = document.getElementById('webConfigForm');
  const pages = config.pages || {};
  const modules = config.modules || {};
  const premium = config.premiumRequired;
  const premiumMode = premium === true ? 'on' : premium === false ? 'off' : 'env';

  form.innerHTML = `
    <label class="toggle-row"><div><strong>Mantenimiento</strong><small>Bloquea el panel para no owners</small></div>
      <label class="switch"><input type="checkbox" id="cfgMaintenance" ${config.maintenanceMode ? 'checked' : ''} /><span></span></label>
    </label>
    <label class="field">Mensaje de mantenimiento
      <input type="text" id="cfgMaintenanceMsg" value="${escapeHtml(config.maintenanceMessage || '')}" />
    </label>
    <label class="toggle-row"><div><strong>Permitir nuevos logins</strong><small>Cierra registros si lo apagas</small></div>
      <label class="switch"><input type="checkbox" id="cfgNewLogins" ${config.allowNewLogins !== false ? 'checked' : ''} /><span></span></label>
    </label>
    <label class="toggle-row"><div><strong>Billing activo</strong><small>Webpay / suscripciones</small></div>
      <label class="switch"><input type="checkbox" id="cfgBilling" ${config.billingEnabled !== false ? 'checked' : ''} /><span></span></label>
    </label>
    <label class="field">Premium requerido
      <select id="cfgPremium">
        <option value="env" ${premiumMode === 'env' ? 'selected' : ''}>Seguir env</option>
        <option value="on" ${premiumMode === 'on' ? 'selected' : ''}>Forzar ON</option>
        <option value="off" ${premiumMode === 'off' ? 'selected' : ''}>Forzar OFF</option>
      </select>
    </label>
    <p class="muted">Páginas públicas</p>
    ${Object.keys(pages).map((key) => `
      <label class="toggle-row"><div><strong>${escapeHtml(key)}</strong></div>
        <label class="switch"><input type="checkbox" data-page="${escapeHtml(key)}" ${pages[key] !== false ? 'checked' : ''} /><span></span></label>
      </label>`).join('')}
    <p class="muted">Módulos del panel</p>
    ${Object.keys(modules).map((key) => `
      <label class="toggle-row"><div><strong>${escapeHtml(key)}</strong></div>
        <label class="switch"><input type="checkbox" data-module="${escapeHtml(key)}" ${modules[key] !== false ? 'checked' : ''} /><span></span></label>
      </label>`).join('')}
  `;
}

async function refreshWebConfig() {
  try {
    state.webConfig = await api('/api/admin/web-config');
    renderWebConfig(state.webConfig);
  } catch (error) {
    document.getElementById('webConfigForm').innerHTML = `<p class="muted">${escapeHtml(error.message)}</p>`;
  }
}

async function saveWebConfig() {
  const premiumMode = document.getElementById('cfgPremium')?.value || 'env';
  const premiumRequired = premiumMode === 'on' ? true : premiumMode === 'off' ? false : null;
  const pages = {};
  const modules = {};
  document.querySelectorAll('[data-page]').forEach((el) => { pages[el.dataset.page] = el.checked; });
  document.querySelectorAll('[data-module]').forEach((el) => { modules[el.dataset.module] = el.checked; });
  try {
    state.webConfig = await api('/api/admin/web-config', {
      method: 'PUT',
      body: JSON.stringify({
        maintenanceMode: document.getElementById('cfgMaintenance')?.checked === true,
        maintenanceMessage: document.getElementById('cfgMaintenanceMsg')?.value || '',
        allowNewLogins: document.getElementById('cfgNewLogins')?.checked !== false,
        billingEnabled: document.getElementById('cfgBilling')?.checked !== false,
        premiumRequired,
        pages,
        modules
      })
    });
    renderWebConfig(state.webConfig);
    showToast('Configuración web guardada');
  } catch (error) {
    showToast(error.message);
  }
}

/* ---------------- Bots ---------------- */
function renderBots() {
  const list = document.getElementById('botsList');
  const chatSelect = document.getElementById('chatBotSelect');
  const bots = state.botsCache;
  if (!bots.length) {
    list.innerHTML = '<p class="muted">No hay bots auxiliares.</p>';
    chatSelect.innerHTML = '<option value="">Sin bots</option>';
    return;
  }
  chatSelect.innerHTML = '<option value="">Elige un bot</option>' + bots.map((b) =>
    `<option value="${escapeHtml(b.id)}">${escapeHtml(b.label || b.slug || b.id)}</option>`).join('');

  list.innerHTML = bots.map((b) => {
    const name = b.label || b.slug || b.username || b.id;
    const avatar = b.avatarUrl || (b.clientId || b.applicationId
      ? discordAvatarUrl(b.clientId || b.applicationId, b.avatar)
      : '');
    return `
    <div class="item" data-bot="${escapeHtml(b.id)}">
      <div class="item-head">
        <div class="item-main">
          ${imgTag(avatar, { round: true, fallback: initials(name) })}
          <div>
            <strong>${escapeHtml(name)}</strong>
            <div class="muted">${escapeHtml(b.username || b.id)}</div>
          </div>
        </div>
        <span class="pill ${b.panelEnabled ? 'ok' : 'warn'}">${b.panelEnabled ? 'panel on' : 'panel off'}</span>
      </div>
      <div class="item-actions">
        <button type="button" class="btn btn-sm" data-bot-action="toggle">${b.panelEnabled ? 'Desactivar panel' : 'Activar panel'}</button>
      </div>
    </div>`;
  }).join('');
}

async function refreshBots() {
  try {
    const data = await api('/api/admin/bots');
    state.botsCache = Array.isArray(data.bots) ? data.bots : [];
    renderBots();
  } catch (error) {
    showToast(error.message);
  }
}

async function toggleBotPanel(botId) {
  const bot = state.botsCache.find((b) => String(b.id) === String(botId));
  if (!bot) return;
  try {
    await api(`/api/admin/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ panelEnabled: !bot.panelEnabled })
    });
    showToast('Bot actualizado');
    await refreshBots();
  } catch (error) {
    showToast(error.message);
  }
}

async function loadChatGuilds(botId) {
  const guildSelect = document.getElementById('chatGuildSelect');
  const channelSelect = document.getElementById('chatChannelSelect');
  channelSelect.disabled = true;
  channelSelect.innerHTML = '<option value="">—</option>';
  if (!botId) {
    guildSelect.disabled = true;
    guildSelect.innerHTML = '<option value="">—</option>';
    return;
  }
  guildSelect.disabled = false;
  guildSelect.innerHTML = '<option value="">Cargando…</option>';
  try {
    const data = await api(`/api/admin/bots/${encodeURIComponent(botId)}/guilds`);
    const guilds = Array.isArray(data.guilds) ? data.guilds : (Array.isArray(data) ? data : []);
    guildSelect.innerHTML = guilds.length
      ? '<option value="">Elige servidor</option>' + guilds.map((g) =>
        `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name || g.id)}</option>`).join('')
      : '<option value="">Sin servidores</option>';
  } catch (error) {
    guildSelect.innerHTML = '<option value="">Error</option>';
    showToast(error.message);
  }
}

async function loadChatChannels(botId, guildId) {
  const channelSelect = document.getElementById('chatChannelSelect');
  if (!botId || !guildId) {
    channelSelect.disabled = true;
    channelSelect.innerHTML = '<option value="">—</option>';
    return;
  }
  channelSelect.disabled = false;
  channelSelect.innerHTML = '<option value="">Cargando…</option>';
  try {
    const data = await api(`/api/admin/bots/${encodeURIComponent(botId)}/guilds/${encodeURIComponent(guildId)}/channels`);
    const channels = Array.isArray(data.channels) ? data.channels : (Array.isArray(data) ? data : []);
    channelSelect.innerHTML = channels.length
      ? '<option value="">Elige canal</option>' + channels.map((c) =>
        `<option value="${escapeHtml(c.id)}">#${escapeHtml(c.name || c.id)}</option>`).join('')
      : '<option value="">Sin canales</option>';
  } catch (error) {
    channelSelect.innerHTML = '<option value="">Error</option>';
    showToast(error.message);
  }
}

async function sendBotChat() {
  const botId = document.getElementById('chatBotSelect').value;
  const channelId = document.getElementById('chatChannelSelect').value;
  const content = document.getElementById('chatMessage').value.trim();
  if (!botId || !channelId || !content) return showToast('Completa bot, canal y mensaje');
  try {
    await api(`/api/admin/bots/${encodeURIComponent(botId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ channelId, content })
    });
    document.getElementById('chatMessage').value = '';
    showToast('Mensaje enviado');
    await loadBotChat();
  } catch (error) {
    showToast(error.message);
  }
}

async function loadBotChat() {
  const botId = document.getElementById('chatBotSelect').value;
  const channelId = document.getElementById('chatChannelSelect').value;
  const box = document.getElementById('chatLog');
  if (!botId) return;
  try {
    const qs = channelId ? `?channelId=${encodeURIComponent(channelId)}` : '';
    const data = await api(`/api/admin/bots/${encodeURIComponent(botId)}/chat${qs}`);
    const messages = Array.isArray(data.messages) ? data.messages : (Array.isArray(data) ? data : []);
    box.textContent = messages.length
      ? messages.slice(0, 30).map((m) => {
        const who = m.author?.username || m.username || m.authorId || '?';
        return `[${formatDate(m.createdAt || m.timestamp)}] ${who}: ${m.content || ''}`;
      }).join('\n')
      : 'Sin mensajes.';
  } catch (error) {
    box.textContent = error.message;
  }
}

/* ---------------- Guild control ---------------- */
function renderGuildControl(filter = '') {
  const q = filter.trim().toLowerCase();
  const list = document.getElementById('guildControlList');
  const rows = state.guildControlCache.filter((g) => {
    if (!q) return true;
    return `${g.name} ${g.guildId}`.toLowerCase().includes(q);
  }).slice(0, 60);

  if (!rows.length) {
    list.innerHTML = '<p class="muted">Sin servidores.</p>';
    return;
  }

  list.innerHTML = rows.map((g) => {
    rememberGuildIcon(g.guildId, g.iconUrl || g.icon);
    const icon = g.iconUrl || guildIcon(g.guildId);
    return `
    <div class="item" data-guild="${escapeHtml(g.guildId)}">
      <div class="item-head">
        <div class="item-main">
          ${imgTag(icon, { fallback: initials(g.name) })}
          <div>
            <strong>${escapeHtml(g.name)}</strong>
            <div class="muted">${escapeHtml(g.guildId)}${g.memberCount != null ? ` · ${escapeHtml(g.memberCount)} miembros` : ''}</div>
          </div>
        </div>
      </div>
      <div class="stack" style="margin-top:8px">
        <label class="toggle-row"><div><strong>Sin comandos</strong></div>
          <label class="switch"><input type="checkbox" data-flag="commandsDisabled" ${g.commandsDisabled ? 'checked' : ''} /><span></span></label>
        </label>
        <label class="toggle-row"><div><strong>Sin recolección</strong></div>
          <label class="switch"><input type="checkbox" data-flag="dataCollectionDisabled" ${g.dataCollectionDisabled ? 'checked' : ''} /><span></span></label>
        </label>
        <label class="toggle-row"><div><strong>Oculto del panel</strong></div>
          <label class="switch"><input type="checkbox" data-flag="hiddenFromPanel" ${g.hiddenFromPanel ? 'checked' : ''} /><span></span></label>
        </label>
      </div>
    </div>`;
  }).join('');
}

async function refreshGuildControl() {
  try {
    const data = await api('/api/admin/main-bot/guild-control');
    state.guildControlCache = Array.isArray(data.guilds) ? data.guilds : [];
    renderGuildControl(document.getElementById('guildControlSearch').value);
  } catch (error) {
    showToast(error.message);
  }
}

async function patchGuildControl(guildId, patch) {
  try {
    const result = await api(`/api/admin/main-bot/guild-control/${encodeURIComponent(guildId)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    });
    const row = state.guildControlCache.find((g) => String(g.guildId) === String(guildId));
    if (row) Object.assign(row, patch);
    const applied = result?.applied;
    if (applied && Object.prototype.hasOwnProperty.call(patch, 'commandsDisabled')) {
      if (applied.applied === false) {
        showToast(applied.reason || 'No se pudieron sincronizar los slash en Discord');
      } else if (applied.action === 'clear') {
        showToast('Comandos desactivados en Discord');
      } else {
        showToast(`Comandos restaurados: ${applied.total || 0}/${applied.expected || applied.total || 0}`);
      }
    } else {
      showToast('Servidor actualizado');
    }
  } catch (error) {
    showToast(error.message);
    await refreshGuildControl();
  }
}

/* ---------------- Logs ---------------- */
async function refreshLogs() {
  const level = document.getElementById('logLevel').value;
  const qs = new URLSearchParams({ limit: '120' });
  if (level) qs.set('level', level);
  const box = document.getElementById('logsBox');
  try {
    const logs = await api(`/api/logs?${qs.toString()}`);
    const rows = Array.isArray(logs) ? logs : [];
    box.innerHTML = rows.length
      ? rows.map((log) => {
        const cls = log.level === 'error' ? 'log-error' : log.level === 'warn' ? 'log-warn' : 'log-info';
        return `<div class="${cls}">[${escapeHtml(formatDate(log.timestamp))}] ${escapeHtml(log.level)} · ${escapeHtml(log.message)}</div>`;
      }).join('')
      : '<div class="muted">Sin logs.</div>';
  } catch (error) {
    box.textContent = error.message;
  }
}

/* ---------------- Wiring ---------------- */
function bindEvents() {
  document.getElementById('btnLogin').addEventListener('click', login);
  document.getElementById('btnRetryAuth').addEventListener('click', () => refreshAuth());
  document.getElementById('btnLogout').addEventListener('click', logout);
  document.getElementById('btnSaveApi').addEventListener('click', () => {
    const next = normalizeBase(els.apiBaseInput.value);
    state.apiBase = next;
    if (next) localStorage.setItem(STORAGE_KEY, next);
    else localStorage.removeItem(STORAGE_KEY);
    els.apiBaseInput.value = next;
    updateApiHint();
    showToast('URL guardada');
    refreshAuth();
  });
  document.getElementById('btnUseSameOrigin').addEventListener('click', () => {
    state.apiBase = '';
    localStorage.removeItem(STORAGE_KEY);
    els.apiBaseInput.value = '';
    updateApiHint();
    refreshAuth();
  });

  document.getElementById('guildPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-guild-pick]');
    if (!btn) return;
    loadVoiceChannels(btn.dataset.guildPick);
  });
  document.getElementById('channelPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-channel-pick]');
    if (!btn) return;
    document.getElementById('channelSelect').value = btn.dataset.channelPick;
    renderChannelPicker();
  });
  document.getElementById('btnStartListen').addEventListener('click', () => startListening());
  document.getElementById('btnStopListen').addEventListener('click', () => stopListening());
  document.getElementById('btnToggleDeaf').addEventListener('click', () => toggleDeaf());

  document.getElementById('btnRefreshOverview').addEventListener('click', () => refreshOverview());
  document.getElementById('btnOwnerModeOn').addEventListener('click', () => setOwnerMode(true));
  document.getElementById('btnOwnerModeOff').addEventListener('click', () => setOwnerMode(false));

  document.getElementById('btnRefreshUsers').addEventListener('click', () => refreshUsers());
  document.getElementById('userSearch').addEventListener('input', (e) => renderUsers(e.target.value));
  document.getElementById('usersList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bill]');
    if (!btn) return;
    const item = btn.closest('[data-user]');
    if (!item) return;
    billingAction(item.dataset.user, btn.dataset.bill);
  });

  document.getElementById('btnSaveWeb').addEventListener('click', () => saveWebConfig());

  document.getElementById('btnRefreshBots').addEventListener('click', () => refreshBots());
  document.getElementById('botsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bot-action="toggle"]');
    if (!btn) return;
    const item = btn.closest('[data-bot]');
    if (item) toggleBotPanel(item.dataset.bot);
  });
  document.getElementById('chatBotSelect').addEventListener('change', (e) => loadChatGuilds(e.target.value));
  document.getElementById('chatGuildSelect').addEventListener('change', (e) => {
    loadChatChannels(document.getElementById('chatBotSelect').value, e.target.value);
  });
  document.getElementById('btnSendChat').addEventListener('click', () => sendBotChat());
  document.getElementById('btnLoadChat').addEventListener('click', () => loadBotChat());

  document.getElementById('btnRefreshGuildControl').addEventListener('click', () => refreshGuildControl());
  document.getElementById('guildControlSearch').addEventListener('input', (e) => renderGuildControl(e.target.value));
  document.getElementById('guildControlList').addEventListener('change', (e) => {
    const input = e.target.closest('[data-flag]');
    if (!input) return;
    const item = input.closest('[data-guild]');
    if (!item) return;
    patchGuildControl(item.dataset.guild, { [input.dataset.flag]: input.checked });
  });

  document.getElementById('btnRefreshLogs').addEventListener('click', () => refreshLogs());
  document.getElementById('logLevel').addEventListener('change', () => refreshLogs());

  els.mainNav.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });
  document.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.goto));
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      checkForUpdates({ silent: true }).catch(() => {});
      if (state.listening) {
        await state.audio?.unlock();
        await requestWakeLock();
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      }
    }
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstall = event;
    document.getElementById('btnInstall').classList.remove('hidden');
  });
  document.getElementById('btnInstall').addEventListener('click', async () => {
    if (!state.deferredInstall) return;
    state.deferredInstall.prompt();
    await state.deferredInstall.userChoice;
    state.deferredInstall = null;
    document.getElementById('btnInstall').classList.add('hidden');
  });

  document.getElementById('btnCheckUpdate')?.addEventListener('click', () => {
    checkForUpdates({ silent: false }).catch(() => {});
  });
  document.getElementById('btnApplyUpdate')?.addEventListener('click', () => applyUpdate());
}

function renderVersionInfo(meta) {
  if (!meta) return;
  const versionLabel = document.getElementById('versionLabel');
  const buildLabel = document.getElementById('buildLabel');
  const channelLabel = document.getElementById('channelLabel');
  const notes = document.getElementById('versionNotes');
  if (versionLabel) versionLabel.textContent = meta.version || '—';
  if (buildLabel) buildLabel.textContent = String(meta.build ?? '—');
  if (channelLabel) channelLabel.textContent = meta.channel || 'stable';
  if (notes) notes.textContent = meta.notes || '';
}

function showUpdateBanner(meta) {
  const banner = document.getElementById('updateBanner');
  const text = document.getElementById('updateBannerText');
  if (!banner) return;
  if (text) {
    text.textContent = meta?.notes
      ? `${meta.version || ''} (build ${meta.build}). ${meta.notes}`
      : `Build ${meta?.build ?? ''} lista para aplicar.`;
  }
  banner.classList.remove('hidden');
}

function hideUpdateBanner() {
  document.getElementById('updateBanner')?.classList.add('hidden');
}

async function fetchVersionMeta() {
  const response = await fetch(apiUrl('/owner-app/version.json'), {
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!response.ok) throw new Error('No se pudo leer version.json');
  return response.json();
}

function applyUpdate() {
  const remoteBuild = Number(state.appVersion?.build) || 0;
  if (remoteBuild) localStorage.setItem(VERSION_KEY, String(remoteBuild));
  const reload = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('_v', String(Date.now()));
    window.location.replace(url.toString());
  };
  if (state.waitingWorker) {
    state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(reload, 250);
    return;
  }
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' });
  }
  reload();
}

async function checkForUpdates({ silent = true } = {}) {
  try {
    if (navigator.serviceWorker?.getRegistration) {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    }
    const meta = await fetchVersionMeta();
    state.appVersion = meta;
    renderVersionInfo(meta);
    const remoteBuild = Number(meta.build) || 0;
    const localBuild = Number(localStorage.getItem(VERSION_KEY) || 0) || 0;

    if (!localBuild) {
      localStorage.setItem(VERSION_KEY, String(remoteBuild));
      hideUpdateBanner();
      if (!silent) showToast(`Versión actual: ${meta.version} (build ${remoteBuild})`);
      return meta;
    }

    if (remoteBuild > localBuild) {
      state.updateReady = true;
      showUpdateBanner(meta);
      if (!silent || meta.forceReload) {
        showToast(`Nueva versión ${meta.version} (build ${remoteBuild})`);
      }
      if (meta.forceReload && document.visibilityState === 'visible' && !state.listening) {
        // Auto-aplica si no hay audio en vivo.
        localStorage.setItem(VERSION_KEY, String(remoteBuild));
        applyUpdate();
      }
      return meta;
    }

    localStorage.setItem(VERSION_KEY, String(remoteBuild));
    hideUpdateBanner();
    if (!silent) showToast('Ya tienes la última versión');
    return meta;
  } catch (error) {
    if (!silent) showToast(error.message || 'No se pudo buscar actualización');
    return null;
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    checkForUpdates({ silent: true }).catch(() => {});
    return;
  }

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'OWNER_APP_UPDATED') {
      state.updateReady = true;
      showUpdateBanner({
        version: state.appVersion?.version,
        build: data.build,
        notes: 'Nueva versión del shell lista.'
      });
    }
  });

  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then(async (reg) => {
      if (reg.waiting) {
        state.waitingWorker = reg.waiting;
        state.updateReady = true;
        showUpdateBanner(state.appVersion || { build: 'nueva', notes: 'Hay un service worker esperando.' });
      }
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            state.waitingWorker = reg.waiting || worker;
            state.updateReady = true;
            showUpdateBanner(state.appVersion || { notes: 'Actualización descargada.' });
          }
        });
      });
      await checkForUpdates({ silent: true });
    })
    .catch(() => {
      checkForUpdates({ silent: true }).catch(() => {});
    });
}

setInterval(() => {
  if (state.listening && state.speakers.size) renderSpeakers();
}, 500);

setInterval(() => {
  checkForUpdates({ silent: true }).catch(() => {});
}, VERSION_POLL_MS);

loadApiBase();
bindEvents();
registerServiceWorker();
refreshAuth();
checkForUpdates({ silent: true }).catch(() => {});
