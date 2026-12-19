const crypto = require('crypto');
const { WebSocket, WebSocketServer } = require('ws');

const WS_PATH = '/api/owner/voice-monitor/audio';
const TICKET_TTL_MS = 30_000;
/** Margen para reconectar tras minimizar / cambio de red en el celular. */
const LISTENER_GRACE_MS = 45_000;
/** Con varios hablantes los ráfagas de PCM crecen rápido; 2.5 MiB da margen sin bloquear el event loop. */
const MAX_BUFFERED_AUDIO_BYTES = 2560 * 1024;
const SOFT_BUFFERED_AUDIO_BYTES = 1800 * 1024;
const MAX_LISTENERS = 8;

function normalizeIp(raw) {
    const value = String(raw || '').trim().toLowerCase();
    if (!value) return '';
    if (value.startsWith('::ffff:')) return value.slice(7);
    return value;
}

function clientIp(request) {
    const forwarded = String(request.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim();
    const realIp = String(request.headers['x-real-ip'] || '').trim();
    return normalizeIp(forwarded || realIp || request.socket?.remoteAddress || '');
}

function attachVoiceMonitorWebSocket(httpServer, voiceMonitor) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    const tickets = new Map();
    let stopGraceTimer = null;

    function openClients() {
        return [...wss.clients].filter((client) => client.readyState === WebSocket.OPEN);
    }

    function hasOpenListeners() {
        return openClients().length > 0;
    }

    function clearStopGrace() {
        if (stopGraceTimer) {
            clearTimeout(stopGraceTimer);
            stopGraceTimer = null;
        }
    }

    function scheduleStopWhenNoListeners() {
        clearStopGrace();
        stopGraceTimer = setTimeout(() => {
            stopGraceTimer = null;
            if (!hasOpenListeners()) {
                void voiceMonitor.stop('panel_disconnected');
            }
        }, LISTENER_GRACE_MS);
        stopGraceTimer.unref?.();
    }

    function issueTicket(userId) {
        const now = Date.now();
        for (const [ticket, record] of tickets) {
            if (record.expiresAt <= now) tickets.delete(ticket);
        }
        const ticket = crypto.randomBytes(32).toString('hex');
        tickets.set(ticket, { userId: String(userId), expiresAt: now + TICKET_TTL_MS });
        return ticket;
    }

    httpServer.on('upgrade', (request, socket, head) => {
        let parsed;
        try {
            parsed = new URL(request.url, 'http://localhost');
        } catch {
            socket.destroy();
            return;
        }
        if (parsed.pathname !== WS_PATH) return;

        // App nativa (OkHttp) a menudo no envía Origin; el ticket ya autentica.
        const origin = request.headers.origin;
        const expectedHost = String(request.headers.host || '').toLowerCase();
        if (origin) {
            let originMatches = false;
            try {
                const parsedOrigin = new URL(origin);
                originMatches = ['http:', 'https:'].includes(parsedOrigin.protocol)
                    && parsedOrigin.host.toLowerCase() === expectedHost;
            } catch {
                originMatches = false;
            }
            if (!originMatches) {
                socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
                socket.destroy();
                return;
            }
        }

        const ticket = String(parsed.searchParams.get('ticket') || '');
        const record = tickets.get(ticket);
        tickets.delete(ticket);
        if (!record || record.expiresAt <= Date.now() || !voiceMonitor.getStatus().active) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }

        const ip = clientIp(request);
        const current = openClients();
        // Misma IP: reemplaza la sesión anterior (recarga / reconexión).
        for (const existing of current) {
            if (ip && existing.clientIp === ip) {
                try { existing.close(4000, 'replaced'); } catch { existing.terminate(); }
            }
        }

        const remaining = openClients().filter((client) => client.readyState === WebSocket.OPEN);
        if (remaining.length >= MAX_LISTENERS) {
            socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (client) => {
            client.userId = record.userId;
            client.clientIp = ip;
            wss.emit('connection', client);
        });
    });

    wss.on('connection', (client) => {
        clearStopGrace();
        let dropToggle = false;
        const detach = voiceMonitor.addListener((payload, binary) => {
            if (client.readyState !== WebSocket.OPEN) return;
            if (binary) {
                const buffered = client.bufferedAmount;
                if (buffered > MAX_BUFFERED_AUDIO_BYTES) return;
                // Bajo presión con varios hablantes, descarta 1 de cada 2 tramas en vez de un corte largo.
                if (buffered > SOFT_BUFFERED_AUDIO_BYTES) {
                    dropToggle = !dropToggle;
                    if (dropToggle) return;
                }
            }
            client.send(payload, { binary });
        });
        client.send(JSON.stringify({ type: 'ready', ...voiceMonitor.getStatus() }));

        const onGone = () => {
            detach();
            if (!hasOpenListeners()) scheduleStopWhenNoListeners();
        };
        client.once('close', onGone);
        client.once('error', onGone);
    });

    return {
        issueTicket,
        hasOpenListeners,
        close: () => {
            clearStopGrace();
            wss.close();
        }
    };
}

module.exports = { WS_PATH, attachVoiceMonitorWebSocket };
