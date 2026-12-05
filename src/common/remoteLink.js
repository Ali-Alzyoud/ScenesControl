// The live link to the server for remote control (RemoteConnection utils/remoteHub.js): one
// WebSocket per app, over which the server nudges this device the moment something it cares
// about changes — a remote's command for the screen, the screen's status for a remote — instead
// of each waiting for its next poll. The data itself still comes through the usual requests
// (livePoll below), so polling is the fallback whenever the link is down, just slower.
import { getToken } from './auth';
import { controlDomain, onControlDomainChange } from './controlDomain';

const PATH = '/api/v1/remote/ws';
const RETRY_MS = [1000, 2000, 4000, 8000, 15000];
const SILENT_MS = 50_000; // the server pings every 20 s: this long without a word, the link is dead

let ws = null;
let live = false;
let attempt = 0;
let retryTimer = null;
let lastHeard = 0;
let started = false;
const listeners = new Map(); // type -> Set<fn>

const emit = (type, msg) => listeners.get(type)?.forEach(fn => { try { fn(msg); } catch (e) { console.error('[remote link]', e); } });

function connect() {
    clearTimeout(retryTimer);
    retryTimer = null;
    // The home address when it answers, even if this device's route is the tunnel (controlDomain.js).
    const domain = controlDomain();
    const token = getToken();
    if (!domain || !token || typeof WebSocket !== 'function') { retry(); return; }
    let socket;
    try { socket = new WebSocket(domain.replace(/^http/i, 'ws').replace(/\/+$/, '') + PATH); } catch { retry(); return; }
    ws = socket;
    socket.onopen = () => {
        lastHeard = Date.now();
        socket.send(JSON.stringify({ t: 'auth', token, session: sessionStorage.getItem('__sessionId') || '' }));
    };
    socket.onmessage = (e) => {
        lastHeard = Date.now();
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.t === 'ready') { live = true; attempt = 0; emit('live', true); }
        emit(msg.t, msg);
    };
    socket.onclose = (e) => {
        if (ws !== socket) return;
        ws = null;
        if (live) { live = false; emit('live', false); }
        // Rejected token: no point hammering — try again slowly, in case of a fresh sign-in.
        if (e.code === 4001) attempt = RETRY_MS.length - 1;
        retry();
    };
    socket.onerror = () => {};
}

function retry() {
    if (retryTimer) return;
    const delay = RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)];
    retryTimer = setTimeout(connect, delay);
}

// Reconnect right away when the network or the app comes back, rather than waiting out a backoff.
function reconnectNow() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) && Date.now() - lastHeard < SILENT_MS) return;
    try { ws?.close(); } catch {}
    ws = null;
    attempt = 0;
    connect();
}

function start() {
    if (started) return;
    started = true;
    connect();
    // Moved to (or away from) the home address: reconnect there.
    onControlDomainChange(() => { try { ws?.close(); } catch {} ws = null; attempt = 0; connect(); });
    window.addEventListener('online', reconnectNow);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reconnectNow(); });
    // A link that went quiet (Wi-Fi dropped without the socket noticing) is replaced.
    setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN && Date.now() - lastHeard > SILENT_MS) reconnectNow();
    }, 10_000);
}

export const isLive = () => live;

// fn(msg) for every message of `type` ('control' | 'play' | 'status' | 'live' | 'ready').
export function onLink(type, fn) {
    start();
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
}

// Runs fetchOnce(signal) every `fastMs` while the link is down, every `slowMs` while it's up,
// and at once on a nudge of one of `types` or a reconnect — unless `handle(msg)` dealt with the
// message itself (returns true), e.g. a command that came with its nudge. One at a time; a nudge during a run
// runs it again right after, so nothing sent meanwhile waits for the next round. Each run is cut
// off after TIMEOUT_MS: a request hung on a dead connection used to stall the loop for minutes.
const TIMEOUT_MS = 8000;
export function livePoll(fetchOnce, { types = [], fastMs, slowMs = 5000, handle }) {
    let running = false, again = false, last = 0, stopped = false;
    const run = async () => {
        if (stopped) return;
        if (running) { again = true; return; }
        running = true;
        last = Date.now();
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        try { await fetchOnce(ctrl.signal); } catch {}
        clearTimeout(timer);
        running = false;
        if (again) { again = false; run(); }
    };
    const tick = () => { if (!isLive() || Date.now() - last >= slowMs) run(); };
    const id = setInterval(tick, fastMs);
    const offs = [
        ...types.map(t => onLink(t, (msg) => { if (!(handle && handle(msg))) run(); })),
        onLink('ready', run),
    ];
    return () => { stopped = true; clearInterval(id); offs.forEach(off => off()); };
}
