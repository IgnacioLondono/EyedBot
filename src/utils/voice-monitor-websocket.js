const crypto = require('crypto');
const { WebSocket, WebSocketServer } = require('ws');

const WS_PATH = '/api/owner/voice-monitor/audio';
const TICKET_TTL_MS = 30_000;
/** Con varios hablantes los ráfagas de PCM crecen rápido; 2.5 MiB da margen sin bloquear el event loop. */
const MAX_BUFFERED_AUDIO_BYTES = 2560 * 1024;
const SOFT_BUFFERED_AUDIO_BYTES = 1800 * 1024;

function attachVoiceMonitorWebSocket(httpServer, voiceMonitor) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    const tickets = new Map();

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

        const origin = request.headers.origin;
        const expectedHost = String(request.headers.host || '').toLowerCase();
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

        const ticket = String(parsed.searchParams.get('ticket') || '');
        const record = tickets.get(ticket);
        tickets.delete(ticket);
        if (!record || record.expiresAt <= Date.now() || !voiceMonitor.getStatus().active) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }
        if ([...wss.clients].some((client) => client.readyState === WebSocket.OPEN)) {
            socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (client) => {
            client.userId = record.userId;
            wss.emit('connection', client);
        });
    });

    wss.on('connection', (client) => {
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
        client.once('close', () => {
            detach();
            void voiceMonitor.stop('panel_disconnected');
        });
        client.once('error', () => {
            detach();
            void voiceMonitor.stop('panel_disconnected');
        });
    });

    return { issueTicket, close: () => wss.close() };
}

module.exports = { WS_PATH, attachVoiceMonitorWebSocket };
