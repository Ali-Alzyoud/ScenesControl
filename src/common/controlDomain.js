// The fastest way to the server for remote control. A device whose route is the Cloudflare
// Tunnel (or Tailscale) still often sits on the home Wi-Fi — the phone copies the TV's route
// when it scans its QR — and then every button press would make several trips out to Cloudflare
// and back (160–430 ms each, measured) instead of about 1 ms across the LAN. So the home address
// is tried in the background; while it answers, remote-control traffic (commands, status, the
// live link) goes there. Video and everything else keep using the chosen route. It's the same
// server process either way, so both routes see the same command queue.
import { authFetch } from './auth';
import { routeOf, localDomain } from './domain';

const PROBE_TIMEOUT_MS = 1500;
const RECHECK_MS = 30_000;

let localOk = false;
let probing = null;
let lastProbe = 0;
const listeners = new Set();

const base = () => localStorage.getItem('domain') || '';
// Worth trying only for the two remote routes; a custom address is left alone.
const worthProbing = () => {
    const r = routeOf(base());
    return r === 'tunnel' || r === 'tailscale';
};
const homeAddress = () => localDomain().replace(/\/+$/, '');

function setLocal(ok) {
    if (ok === localOk) return;
    localOk = ok;
    listeners.forEach(fn => { try { fn(); } catch {} });
}

export function probeLocal() {
    if (!worthProbing()) { setLocal(false); return Promise.resolve(false); }
    if (probing) return probing;
    lastProbe = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
    probing = fetch(`${homeAddress()}/api/v1/health/ping`, { cache: 'no-store', signal: ctrl.signal })
        .then(r => r.ok).catch(() => false)
        .then(ok => { clearTimeout(timer); probing = null; setLocal(ok); return ok; });
    return probing;
}

let started = false;
function start() {
    if (started) return;
    started = true;
    probeLocal();
    setInterval(() => { if (Date.now() - lastProbe >= RECHECK_MS) probeLocal(); }, RECHECK_MS);
    window.addEventListener('online', () => probeLocal());
}

// Where remote-control requests go right now.
export function controlDomain() {
    start();
    return localOk && worthProbing() ? homeAddress() : base();
}

// fn() whenever that changes (the live link reconnects to the new address).
export function onControlDomainChange(fn) {
    start();
    listeners.add(fn);
    return () => listeners.delete(fn);
}

// authFetch to `${controlDomain()}${path}`. When the home address stops answering (left home,
// Wi-Fi dropped), the request is retried once on the chosen route and the home one is dropped
// until a later check finds it again.
export async function controlFetch(path, options = {}) {
    const domain = controlDomain();
    try {
        return await authFetch(`${domain}${path}`, options);
    } catch (e) {
        if (domain === base() || e?.name === 'AbortError') throw e;
        setLocal(false);
        return authFetch(`${base()}${path}`, options);
    }
}
