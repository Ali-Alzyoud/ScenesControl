// "Show on TV": the Store a remote (phone) is browsing, mirrored on the screen it controls — the
// same tab, search, filters, open title and scroll position. The remote sends its view as a
// 'browse' command through the remote-control queue (RemoteConnection routes/remote.js) whenever
// it changes; the screen's command poll (Player/VideoControls.js) hands each one to receive()
// here, Menu.js opens the Store for it, and the Store (FilterPickerLocal) follows it.
import { controlFetch } from './controlDomain'
import { pairedScreen } from './screenPairing'

const ON_KEY = 'mirrorBrowse';
export const BROWSE_EVENT = 'rc:browse';
const SEND_EVERY_MS = 250;

export const isMirrorOn = () => localStorage.getItem(ON_KEY) === '1';
export const setMirrorOn = (on) => localStorage.setItem(ON_KEY, on ? '1' : '');

// ── Remote side ───────────────────────────────────────────────────────────────────────
// view: { tab, q, sortBy, sortAsc, genre, language, decade, unfiltered, title, anchor } or null
// (stopped: the screen closes the Store it opened for this). At most one request every
// SEND_EVERY_MS, always ending with the latest view.
let pending; // undefined: nothing waiting
let lastSent;
let timer = null;
let inFlight = false;

async function flush() {
    timer = null;
    if (pending === undefined || inFlight) return;
    const value = pending === null ? '' : JSON.stringify(pending);
    pending = undefined;
    if (value === lastSent) return;
    const domain = localStorage.getItem('domain');
    if (!domain) return;
    inFlight = true;
    try {
        await controlFetch('/api/v1/remote/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'browse', value, sourceSession: sessionStorage.getItem('__sessionId') || '', screen: pairedScreen() }),
            keepalive: value === '', // the stop is often sent as the Store closes
        });
        lastSent = value;
    } catch {}
    inFlight = false;
    if (pending !== undefined && !timer) timer = setTimeout(flush, SEND_EVERY_MS);
}

export function sendBrowse(view) {
    pending = view;
    if (view === null) { flush(); return; } // right away: the Store may be closing
    if (!timer) timer = setTimeout(flush, SEND_EVERY_MS);
}

// ── Screen side ───────────────────────────────────────────────────────────────────────
// The latest view received (null once the remote stopped), for a Store that opens after it came.
let received = null;
export const receivedBrowse = () => received;

export function receive(value) {
    let view = null;
    try { view = value ? JSON.parse(value) : null; } catch {}
    received = view && typeof view === 'object' ? view : null;
    window.dispatchEvent(new CustomEvent(BROWSE_EVENT, { detail: received }));
}
