(() => {
  'use strict';

  const STORAGE_KEY = 'eyedbot.ownerApp.apiBase';
  const SAMPLE_RATE = 48000;

  const els = {
    auth: document.getElementById('view-auth'),
    authMessage: document.getElementById('authMessage'),
    btnLogin: document.getElementById('btnLogin'),
    btnRetryAuth: document.getElementById('btnRetryAuth'),
    appMain: document.getElementById('appMain'),
    mainNav: document.getElementById('mainNav'),
    guildSelect: document.getElementById('guildSelect'),
    channelSelect: document.getElementById('channelSelect'),
    consentCheck: document.getElementById('consentCheck'),
    btnStartListen: document.getElementById('btnStartListen'),
    btnStopListen: document.getElementById('btnStopListen'),
    btnToggleDeaf: document.getElementById('btnToggleDeaf'),
    listenPill: document.getElementById('listenPill'),
    speakersList: document.getElementById('speakersList'),
    levelMeter: document.getElementById('levelMeter'),
    statsGrid: document.getElementById('statsGrid'),
    btnRefreshStats: document.getElementById('btnRefreshStats'),
    registrySummary: document.getElementById('registrySummary'),
    registryList: document.getElementById('registryList'),
    apiBaseInput: document.getElementById('apiBaseInput'),
    btnSaveApi: document.getElementById('btnSaveApi'),
    btnUseSameOrigin: document.getElementById('btnUseSameOrigin'),
    apiBaseHint: document.getElementById('apiBaseHint'),
    accountLine: document.getElementById('accountLine'),
    btnLogout: document.getElementById('btnLogout'),
    btnInstall: document.getElementById('btnInstall'),
    toast: document.getElementById('toast'),
    keepAliveAudio: document.getElementById('keepAliveAudio'),
    views: {
      audio: document.getElementById('view-audio'),
      tools: document.getElementById('view-tools'),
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
    currentGuildId: '',
    currentChannelId: ''
  };

  let toastTimer = null;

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
    state.apiBase = stored;
    els.apiBaseInput.value = stored;
    updateApiHint();
  }

  function updateApiHint() {
    const effective = state.apiBase || window.location.origin;
    const same = !state.apiBase || state.apiBase === window.location.origin;
    els.apiBaseHint.textContent = same
      ? `Usando origen actual: ${effective}`
      : `API remota: ${effective} (necesita CORS + cookies de sesión en ese host)`;
  }

  function apiUrl(path) {
    const base = state.apiBase || '';
    const clean = path.startsWith('/') ? path : `/${path}`;
    return `${base}${clean}`;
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
        throw new Error(`Respuesta no JSON (${response.status}). ¿URL de API incorrecta?`);
      }
    }
    if (!response.ok) {
      const message = data?.error || data?.message || `Error HTTP ${response.status}`;
      const err = new Error(message);
      err.status = response.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function showToast(message, ms = 3200) {
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), ms);
  }

  function setPill(mode, text) {
    els.listenPill.className = `pill ${mode || ''}`.trim();
    els.listenPill.textContent = text;
  }

  function setView(name) {
    Object.entries(els.views).forEach(([key, node]) => {
      node.classList.toggle('hidden', key !== name);
    });
    els.mainNav.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    if (name === 'tools') refreshTools().catch(() => {});
  }

  function showAuthedUi(ok) {
    els.auth.classList.toggle('hidden', ok);
    els.appMain.classList.toggle('hidden', !ok);
    els.mainNav.classList.toggle('hidden', !ok);
  }

  async function refreshAuth() {
    els.authMessage.textContent = 'Comprobando sesión…';
    try {
      const data = await api('/api/user');
      state.user = data.user || null;
      state.isOwner = data.isOwner === true;
      if (!state.user) {
        showAuthedUi(false);
        els.authMessage.textContent = 'No hay sesión. Entra con Discord para continuar.';
        return;
      }
      if (!state.isOwner) {
        showAuthedUi(false);
        els.authMessage.textContent = 'Esta mini-app es solo para el propietario de EyedBot.';
        return;
      }
      const tag = state.user.global_name || state.user.username || state.user.id;
      els.accountLine.textContent = `${tag} · ID ${state.user.id}`;
      showAuthedUi(true);
      await loadGuilds();
    } catch (error) {
      showAuthedUi(false);
      if (error.status === 401) {
        els.authMessage.textContent = 'No autenticado. Entra con Discord.';
      } else {
        els.authMessage.textContent = error.message || 'No se pudo comprobar la sesión.';
      }
    }
  }

  function login() {
    const next = encodeURIComponent('/owner-app/');
    window.location.href = apiUrl(`/auth/discord?next=${next}`);
  }

  function logout() {
    window.location.href = apiUrl('/logout');
  }

  async function loadGuilds() {
    els.guildSelect.innerHTML = '<option value="">Cargando servidores…</option>';
    try {
      const data = await api('/api/owner/voice-monitor/guilds');
      const guilds = Array.isArray(data.guilds) ? data.guilds : [];
      if (!guilds.length) {
        els.guildSelect.innerHTML = '<option value="">Sin servidores</option>';
        return;
      }
      els.guildSelect.innerHTML = '<option value="">Elige un servidor</option>' +
        guilds.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join('');
    } catch (error) {
      els.guildSelect.innerHTML = '<option value="">Error al cargar</option>';
      showToast(error.message);
    }
  }

  async function loadChannels(guildId) {
    state.currentGuildId = guildId;
    els.channelSelect.disabled = !guildId;
    if (!guildId) {
      els.channelSelect.innerHTML = '<option value="">Elige un servidor</option>';
      return;
    }
    els.channelSelect.innerHTML = '<option value="">Cargando canales…</option>';
    try {
      const data = await api(`/api/owner/voice-monitor/guilds/${encodeURIComponent(guildId)}/channels`);
      const channels = Array.isArray(data.channels) ? data.channels : [];
      if (!channels.length) {
        els.channelSelect.innerHTML = '<option value="">Sin canales de voz</option>';
        return;
      }
      els.channelSelect.innerHTML = '<option value="">Elige un canal</option>' +
        channels.map((ch) => {
          const count = Number(ch.memberCount || ch.members || 0);
          const tags = [];
          if (count > 0) tags.push(`${count} conectado${count === 1 ? '' : 's'}`);
          if (ch.botConnected) tags.push('bot');
          if (ch.ttsSession) tags.push('TTS');
          const suffix = tags.length ? ` (${tags.join(' · ')})` : '';
          return `<option value="${escapeHtml(ch.id)}">${escapeHtml(ch.name)}${escapeHtml(suffix)}</option>`;
        }).join('');
    } catch (error) {
      els.channelSelect.innerHTML = '<option value="">Error al cargar</option>';
      showToast(error.message);
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function createAudioEngine() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx({ sampleRate: SAMPLE_RATE });
    const master = ctx.createGain();
    master.gain.value = 1;
    const dest = ctx.createMediaStreamDestination();
    master.connect(dest);
    master.connect(ctx.destination);

    // Tonito silencioso para mantener el MediaStream "vivo" en background.
    const keepOsc = ctx.createOscillator();
    const keepGain = ctx.createGain();
    keepOsc.frequency.value = 20;
    keepGain.gain.value = 0.0001;
    keepOsc.connect(keepGain);
    keepGain.connect(dest);
    keepOsc.start();

    let nextTime = 0;
    let peak = 0;

    function enqueuePcm(int16) {
      if (!int16 || !int16.length) return;
      const buffer = ctx.createBuffer(1, int16.length, SAMPLE_RATE);
      const channel = buffer.getChannelData(0);
      let localPeak = 0;
      for (let i = 0; i < int16.length; i += 1) {
        const sample = int16[i] / 32768;
        channel[i] = sample;
        const abs = sample < 0 ? -sample : sample;
        if (abs > localPeak) localPeak = abs;
      }
      peak = Math.max(peak * 0.85, localPeak);
      els.levelMeter.style.width = `${Math.min(100, Math.round(peak * 140))}%`;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(master);
      const now = ctx.currentTime;
      if (nextTime < now + 0.02) nextTime = now + 0.02;
      src.start(nextTime);
      nextTime += buffer.duration;
    }

    async function unlock() {
      if (ctx.state === 'suspended') await ctx.resume();
      els.keepAliveAudio.srcObject = dest.stream;
      els.keepAliveAudio.muted = false;
      try {
        await els.keepAliveAudio.play();
      } catch (error) {
        console.warn('No se pudo iniciar el elemento de audio:', error);
      }
    }

    function dispose() {
      try { keepOsc.stop(); } catch { /* ignore */ }
      try { ctx.close(); } catch { /* ignore */ }
      els.keepAliveAudio.removeAttribute('src');
      els.keepAliveAudio.srcObject = null;
      els.levelMeter.style.width = '0%';
    }

    return { ctx, enqueuePcm, unlock, dispose, dest };
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        state.wakeLock = await navigator.wakeLock.request('screen');
        state.wakeLock.addEventListener('release', () => {
          state.wakeLock = null;
        });
      }
    } catch {
      // No disponible / denegado
    }
  }

  function releaseWakeLock() {
    try { state.wakeLock?.release(); } catch { /* ignore */ }
    state.wakeLock = null;
  }

  function setupMediaSession(channelLabel) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: channelLabel || 'Audio en vivo',
        artist: 'EyedBot Owner',
        album: 'Monitor de voz',
        artwork: [
          { src: '/owner-app/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/owner-app/icons/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      });
      navigator.mediaSession.playbackState = 'playing';
      navigator.mediaSession.setActionHandler('pause', () => {
        stopListening({ userStop: true }).catch(() => {});
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        stopListening({ userStop: true }).catch(() => {});
      });
      navigator.mediaSession.setActionHandler('play', () => {});
    } catch (error) {
      console.warn('Media Session no disponible:', error);
    }
  }

  function clearMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
    } catch { /* ignore */ }
  }

  function renderSpeakers() {
    if (!state.speakers.size) {
      els.speakersList.innerHTML = '<p class="muted">Sin hablantes aún.</p>';
      return;
    }
    const now = Date.now();
    els.speakersList.innerHTML = [...state.speakers.values()].map((sp) => {
      const active = now - (sp.lastHeard || 0) < 800;
      return `<div class="speaker ${active ? 'active' : ''}"><span>${escapeHtml(sp.name || `Hablante ${sp.id}`)}</span><span class="muted">${active ? 'hablando' : 'quieto'}</span></div>`;
    }).join('');
  }

  function handleControlMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'speaker' && msg.speaker) {
      state.speakers.set(msg.speaker.id, {
        id: msg.speaker.id,
        name: msg.speaker.name,
        lastHeard: state.speakers.get(msg.speaker.id)?.lastHeard || 0
      });
      renderSpeakers();
    }
    if (msg.type === 'ready' || msg.type === 'started') {
      if (typeof msg.selfDeaf === 'boolean') state.selfDeaf = msg.selfDeaf;
      updateDeafButton();
    }
    if (msg.type === 'status' && typeof msg.selfDeaf === 'boolean') {
      state.selfDeaf = msg.selfDeaf;
      updateDeafButton();
    }
  }

  function handleBinaryFrame(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 5 || bytes[0] !== 2) return;
    const speakerId = bytes[1] | (bytes[2] << 8);
    const pcmBytes = bytes.subarray(3);
    if (pcmBytes.byteLength % 2 !== 0) return;
    const samples = new Int16Array(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength / 2);
    const known = state.speakers.get(speakerId) || { id: speakerId, name: `Hablante ${speakerId}` };
    known.lastHeard = Date.now();
    state.speakers.set(speakerId, known);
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

      socket.addEventListener('open', () => {
        opened = true;
        resolve(socket);
      });
      socket.addEventListener('message', (event) => {
        if (typeof event.data === 'string') {
          try {
            handleControlMessage(JSON.parse(event.data));
          } catch {
            // ignore
          }
          return;
        }
        handleBinaryFrame(event.data);
      });
      socket.addEventListener('close', () => {
        if (state.ws === socket) {
          state.ws = null;
          if (state.listening) {
            setPill('warn', 'Reconectando…');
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
        setPill('live', 'Escuchando');
        showToast('Audio reconectado');
      } catch (error) {
        setPill('err', 'Sin audio');
        showToast(error.message);
        scheduleReconnect();
      }
    }, 1500);
  }

  function updateDeafButton() {
    els.btnToggleDeaf.textContent = state.selfDeaf ? 'Dejar de ensordecer' : 'Ensordecer bot';
  }

  async function startListening() {
    const guildId = els.guildSelect.value;
    const channelId = els.channelSelect.value;
    if (!guildId || !channelId) {
      showToast('Elige servidor y canal');
      return;
    }
    if (!els.consentCheck.checked) {
      showToast('Marca el consentimiento para continuar');
      return;
    }

    els.btnStartListen.disabled = true;
    try {
      state.audio?.dispose();
      state.audio = createAudioEngine();
      await state.audio.unlock();

      const status = await api('/api/owner/voice-monitor/start', {
        method: 'POST',
        body: JSON.stringify({ guildId, channelId, consented: true })
      });

      state.currentGuildId = guildId;
      state.currentChannelId = channelId;
      state.selfDeaf = status?.selfDeaf === true;
      state.speakers.clear();
      renderSpeakers();
      updateDeafButton();

      state.ws = await connectAudioSocket();
      state.listening = true;
      els.btnStopListen.disabled = false;
      els.btnToggleDeaf.disabled = false;
      setPill('live', 'Escuchando');
      setupMediaSession(status?.channelName || 'Audio en vivo');
      await requestWakeLock();
      showToast('Escuchando en vivo. Puedes minimizar la app.');
    } catch (error) {
      state.listening = false;
      try { state.ws?.close(); } catch { /* ignore */ }
      state.ws = null;
      state.audio?.dispose();
      state.audio = null;
      setPill('', 'Detenido');
      showToast(error.message);
    } finally {
      els.btnStartListen.disabled = false;
    }
  }

  async function stopListening({ userStop = true } = {}) {
    clearTimeout(state.reconnectTimer);
    state.listening = false;
    try { state.ws?.close(); } catch { /* ignore */ }
    state.ws = null;
    state.audio?.dispose();
    state.audio = null;
    releaseWakeLock();
    clearMediaSession();
    els.btnStopListen.disabled = true;
    els.btnToggleDeaf.disabled = true;
    setPill('', 'Detenido');
    els.levelMeter.style.width = '0%';

    if (userStop) {
      try {
        await api('/api/owner/voice-monitor/stop', { method: 'POST', body: '{}' });
      } catch (error) {
        showToast(error.message);
        return;
      }
      showToast('Monitor detenido');
    }
  }

  async function toggleDeaf() {
    try {
      const next = !state.selfDeaf;
      const status = await api('/api/owner/voice-monitor/self-deafen', {
        method: 'POST',
        body: JSON.stringify({ selfDeaf: next })
      });
      state.selfDeaf = status?.selfDeaf === true;
      updateDeafButton();
      showToast(state.selfDeaf ? 'Bot ensordecido' : 'Bot escuchando de nuevo');
    } catch (error) {
      showToast(error.message);
    }
  }

  async function refreshTools() {
    try {
      const [stats, registry] = await Promise.all([
        api('/api/stats').catch(() => null),
        api('/api/admin/login-registry').catch(() => null)
      ]);

      if (stats) {
        const guilds = stats.guilds ?? stats.guildCount ?? stats.servers ?? '—';
        const users = stats.users ?? stats.userCount ?? stats.members ?? '—';
        const uptime = stats.uptime
          ? formatUptime(stats.uptime)
          : (stats.uptimeHuman || '—');
        const ping = stats.ping ?? stats.wsPing ?? '—';
        els.statsGrid.innerHTML = [
          ['Servidores', guilds],
          ['Usuarios', users],
          ['Uptime', uptime],
          ['Ping', typeof ping === 'number' ? `${ping} ms` : ping]
        ].map(([label, value]) => (
          `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
        )).join('');
      }

      if (registry) {
        const summary = registry.summary || {};
        els.registrySummary.textContent =
          `${summary.uniqueUsers ?? '—'} usuarios · ${summary.totalLogins ?? '—'} accesos · ${summary.uniqueGuildsSeen ?? '—'} servidores vistos`;
        const users = Array.isArray(registry.users) ? registry.users.slice(0, 8) : [];
        els.registryList.innerHTML = users.length
          ? users.map((u) => {
            const name = u.globalName || u.username || u.userId;
            return `<div class="speaker"><span>${escapeHtml(name)}</span><span class="muted">${escapeHtml(u.loginCount || 0)} logins</span></div>`;
          }).join('')
          : '<p class="muted">Sin datos recientes.</p>';
      }
    } catch (error) {
      showToast(error.message);
    }
  }

  function formatUptime(seconds) {
    const total = Math.max(0, Number(seconds) || 0);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    if (h > 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
    return `${h}h ${m}m`;
  }

  function bindEvents() {
    els.btnLogin.addEventListener('click', login);
    els.btnRetryAuth.addEventListener('click', () => refreshAuth());
    els.btnLogout.addEventListener('click', logout);
    els.btnSaveApi.addEventListener('click', () => {
      const next = normalizeBase(els.apiBaseInput.value);
      state.apiBase = next;
      if (next) localStorage.setItem(STORAGE_KEY, next);
      else localStorage.removeItem(STORAGE_KEY);
      els.apiBaseInput.value = next;
      updateApiHint();
      showToast('URL guardada');
      refreshAuth();
    });
    els.btnUseSameOrigin.addEventListener('click', () => {
      state.apiBase = '';
      localStorage.removeItem(STORAGE_KEY);
      els.apiBaseInput.value = '';
      updateApiHint();
      refreshAuth();
    });
    els.guildSelect.addEventListener('change', () => {
      loadChannels(els.guildSelect.value);
    });
    els.btnStartListen.addEventListener('click', () => startListening());
    els.btnStopListen.addEventListener('click', () => stopListening({ userStop: true }));
    els.btnToggleDeaf.addEventListener('click', () => toggleDeaf());
    els.btnRefreshStats.addEventListener('click', () => refreshTools());

    els.mainNav.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    });

    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && state.listening) {
        await state.audio?.unlock();
        await requestWakeLock();
        if ('mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
      }
    });

    window.addEventListener('beforeunload', () => {
      if (state.listening) {
        try { state.ws?.close(); } catch { /* ignore */ }
      }
    });

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.deferredInstall = event;
      els.btnInstall.classList.remove('hidden');
    });
    els.btnInstall.addEventListener('click', async () => {
      if (!state.deferredInstall) return;
      state.deferredInstall.prompt();
      await state.deferredInstall.userChoice;
      state.deferredInstall = null;
      els.btnInstall.classList.add('hidden');
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('SW no registrado:', error);
    });
  }

  // Re-render suave de speakers activos
  setInterval(() => {
    if (state.listening && state.speakers.size) renderSpeakers();
  }, 500);

  loadApiBase();
  bindEvents();
  registerServiceWorker();
  refreshAuth();
})();
