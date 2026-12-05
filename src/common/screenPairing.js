// Which screen a remote controls. Every screen has a permanent id of its own; scanning a screen's
// QR hands that id to the phone (routes/auth.js on the server), and the phone sends it with every
// command, cast and status request, so it controls that one screen — not every screen signed in
// to the same account. Screens send their own id when they poll for commands.
const SCREEN_KEY = 'screenId';
const PAIRED_KEY = 'pairedScreen';

const randomId = () => {
    const bytes = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};

// This device's own id as a screen.
export function screenId() {
    let id = localStorage.getItem(SCREEN_KEY);
    if (!id) { id = randomId(); localStorage.setItem(SCREEN_KEY, id); }
    return id;
}

// The screen this device (as a remote) was paired with by its last QR scan; '' = none known,
// which means "every screen of the account", as before.
export const pairedScreen = () => localStorage.getItem(PAIRED_KEY) || '';
export const setPairedScreen = (id) => {
    if (id) localStorage.setItem(PAIRED_KEY, id);
    else localStorage.removeItem(PAIRED_KEY);
};

// `?screen=<paired screen>` / `&screen=…` for a remote's status request ('' when not paired).
export const pairedQuery = (sep = '?') => (pairedScreen() ? `${sep}screen=${encodeURIComponent(pairedScreen())}` : '');
// `?screen=<this screen>` for a screen polling for its commands.
export const ownQuery = (sep = '?') => `${sep}screen=${encodeURIComponent(screenId())}`;
