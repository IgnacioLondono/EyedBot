const { createHash, randomBytes } = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const WS_PATH = '/api/community/rooms-ws';
const HEARTBEAT_MS = 30_000;
const TICKET_TTL_MS = 60_000;
/** Alineado con presencia HTTP (~45s): evita que peers “parpadeen” si hay microcortes de WS. */
const STALE_MS = 45_000;
const MESSAGE_WINDOW_MS = 2_000;
const MESSAGE_LIMIT = 40;

const tickets = new Map();
const rooms = new Map();

function ticketHash(token) {
    return createHash('sha256').update(String(token)).digest('hex');
}

function pruneTickets() {
    const now = Date.now();
    for (const [hash, ticket] of tickets) {
        if (ticket.expiresAt <= now) tickets.delete(hash);
    }
}

function createTicket(guildId, userId, roomId = 'garden-house') {
    pruneTickets();
    const ticket = randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + TICKET_TTL_MS;
    tickets.set(ticketHash(ticket), {
        guildId: String(guildId),
        userId: String(userId),
        roomId: String(roomId || 'garden-house'),
        expiresAt
    });
    return {
        ticket,
        expiresAt: new Date(expiresAt).toISOString(),
        path: WS_PATH
    };
}

function consumeTicket(token) {
    pruneTickets();
    const hash = ticketHash(token);
    const ticket = tickets.get(hash);
    if (!ticket || ticket.expiresAt <= Date.now()) return null;
    tickets.delete(hash);
    return ticket;
}

function roomBucket(roomId) {
    const key = String(roomId || 'garden-house');
    if (!rooms.has(key)) {
        rooms.set(key, { clients: new Set(), peers: new Map(), toggles: { fountain: true } });
    }
    return rooms.get(key);
}

function sanitizeToggles(input) {
    if (!input || typeof input !== 'object') return null;
    const next = {};
    for (const [key, value] of Object.entries(input)) {
        if (typeof key !== 'string' || key.length > 64) continue;
        next[key] = Boolean(value);
        if (Object.keys(next).length >= 40) break;
    }
    return next;
}

function peerList(bucket, excludeUserId = null) {
    const now = Date.now();
    const list = [];
    for (const [userId, peer] of bucket.peers) {
        if (now - peer.updatedAt > STALE_MS) {
            bucket.peers.delete(userId);
            continue;
        }
        if (excludeUserId && userId === excludeUserId) continue;
        list.push({
            userId: peer.userId,
            displayName: peer.displayName,
            avatarUrl: peer.avatarUrl,
            x: peer.x,
            y: peer.y,
            facing: peer.facing,
            sitting: peer.sitting,
            seatKey: peer.seatKey,
            actionKind: peer.actionKind || null,
            speaking: peer.speaking,
            micOn: peer.micOn,
            zoneId: peer.zoneId,
            updatedAt: new Date(peer.updatedAt).toISOString()
        });
    }
    return list.sort((a, b) => a.y - b.y);
}

function broadcast(bucket, payload, except = null) {
    const encoded = JSON.stringify(payload);
    for (const client of bucket.clients) {
        if (client === except) continue;
        if (client.readyState === WebSocket.OPEN) client.send(encoded);
    }
}

function attachRoomsWebSocket(httpServer) {
    if (!httpServer || httpServer.__eyedRoomsWs) return httpServer?.__eyedRoomsWs || null;
    const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
    const rateWindows = new Map();

    httpServer.on('upgrade', (request, socket, head) => {
        let parsed;
        try {
            parsed = new URL(request.url, 'http://localhost');
        } catch {
            return;
        }
        if (parsed.pathname !== WS_PATH) return;
        const ticket = String(parsed.searchParams.get('ticket') || '');
        if (ticket.length < 20 || ticket.length > 200) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }
        const identity = consumeTicket(ticket);
        if (!identity || socket.destroyed) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }
        wss.handleUpgrade(request, socket, head, (client) => {
            client.guildId = identity.guildId;
            client.userId = identity.userId;
            client.roomId = identity.roomId;
            client.authenticated = true;
            client.isAlive = true;
            wss.emit('connection', client);
        });
    });

    wss.on('connection', (client) => {
        const bucket = roomBucket(client.roomId);
        bucket.clients.add(client);
        client.send(JSON.stringify({
            type: 'rooms.snapshot',
            roomId: client.roomId,
            peers: peerList(bucket, client.userId),
            toggles: bucket.toggles || { fountain: true },
            selfId: client.userId
        }));

        client.on('pong', () => { client.isAlive = true; });
        client.on('close', () => {
            bucket.clients.delete(client);
            const stillHere = [...bucket.clients].some((entry) => entry.userId === client.userId);
            if (!stillHere) {
                bucket.peers.delete(client.userId);
                broadcast(bucket, { type: 'rooms.leave', userId: client.userId });
            }
            if (bucket.clients.size === 0 && bucket.peers.size === 0) rooms.delete(client.roomId);
        });
        client.on('error', () => {
            try { client.close(); } catch { /* ignore */ }
        });
        client.on('message', (raw) => {
            const now = Date.now();
            const rateKey = `${client.guildId}:${client.userId}`;
            const times = (rateWindows.get(rateKey) || []).filter((t) => now - t < MESSAGE_WINDOW_MS);
            if (times.length >= MESSAGE_LIMIT) {
                client.close(1008, 'rate_limited');
                return;
            }
            times.push(now);
            rateWindows.set(rateKey, times);

            let message;
            try {
                message = JSON.parse(raw.toString('utf8'));
            } catch {
                return;
            }
            if (message?.type === 'ping') {
                client.send(JSON.stringify({ type: 'pong', at: new Date().toISOString() }));
                return;
            }
            if (message?.type !== 'rooms.move') return;

            const x = Number(message.x);
            const y = Number(message.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            const toggles = sanitizeToggles(message.toggles);
            if (toggles) {
                const before = JSON.stringify(bucket.toggles || {});
                bucket.toggles = { ...(bucket.toggles || { fountain: true }), ...toggles };
                if (JSON.stringify(bucket.toggles) !== before) {
                    broadcast(bucket, { type: 'rooms.toggles', toggles: bucket.toggles });
                }
            }
            const peer = {
                userId: client.userId,
                displayName: String(message.displayName || 'Miembro').slice(0, 80),
                avatarUrl: typeof message.avatarUrl === 'string' ? message.avatarUrl.slice(0, 512) : null,
                x: Math.max(0, Math.min(5000, x)),
                y: Math.max(0, Math.min(5000, y)),
                facing: message.facing === -1 ? -1 : 1,
                sitting: Boolean(message.sitting),
                seatKey: message.seatKey ? String(message.seatKey).slice(0, 64) : null,
                actionKind: message.actionKind ? String(message.actionKind).slice(0, 32) : null,
                speaking: Boolean(message.speaking),
                micOn: message.micOn !== false,
                zoneId: message.zoneId ? String(message.zoneId).slice(0, 32) : null,
                updatedAt: now
            };
            bucket.peers.set(client.userId, peer);
            broadcast(bucket, {
                type: 'rooms.peer',
                peer: {
                    ...peer,
                    updatedAt: new Date(now).toISOString()
                },
                toggles: bucket.toggles || { fountain: true }
            }, client);
        });
    });

    const heartbeat = setInterval(() => {
        for (const client of wss.clients) {
            if (client.isAlive === false) {
                client.terminate();
                continue;
            }
            client.isAlive = false;
            client.ping();
        }
        pruneTickets();
    }, HEARTBEAT_MS);
    heartbeat.unref?.();
    wss.on('close', () => clearInterval(heartbeat));

    const api = { wss, createTicket, close: () => wss.close() };
    httpServer.__eyedRoomsWs = api;
    return api;
}

module.exports = {
    WS_PATH,
    attachRoomsWebSocket,
    createRoomsTicket: createTicket
};
