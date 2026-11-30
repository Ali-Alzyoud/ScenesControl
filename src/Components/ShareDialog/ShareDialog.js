// Share links (RemoteConnection routes/shares.js): pick titles, how long the link works and the
// best quality it streams at, and get a link anyone can open — no sign-in, just those titles. The
// link always goes through the remote address (the tunnel), so it works outside the house. The
// same dialog lists the links made so far, each of which can be turned off at once.
import { useEffect, useRef, useState, useCallback } from 'react';
import { MdClose, MdContentCopy, MdShare, MdAdd, MdLinkOff, MdCheck } from 'react-icons/md';
import { authFetch } from '../../common/auth';
import './ShareDialog.css';

const DURATIONS = [
    { hours: 1, label: '1 hour' },
    { hours: 6, label: '6 hours' },
    { hours: 24, label: '1 day' },
    { hours: 72, label: '3 days' },
    { hours: 168, label: '1 week' },
    { hours: 336, label: '2 weeks' },
    { hours: 720, label: '30 days' },
];
const QUALITIES = [
    { value: 'direct', label: 'Original file' },
    { value: '1080', label: '1080p (~5 Mbps)' },
    { value: '720', label: '720p (~2.5 Mbps)' },
    { value: '540', label: '540p (~1.6 Mbps)' },
    { value: '480', label: '480p (~1 Mbps)' },
    { value: '360', label: '360p (~0.7 Mbps)' },
];
const qualityLabel = (q) => (q === 'direct' ? 'Original' : `${q}p`);
const titleOf = (folder) => folder.split('/').pop();

const timeLeft = (ms) => {
    const m = Math.round(ms / 60000);
    if (m < 60) return `${Math.max(1, m)} min`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h`;
    return `${Math.round(h / 24)} days`;
};

async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch { return false; }
}

export default function ShareDialog({ domain, initialFolders = [], onClose }) {
    const api = `${domain}/api/v1`;
    const [chosen, setChosen] = useState(initialFolders.filter(Boolean));
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [hours, setHours] = useState(72);
    const [quality, setQuality] = useState('720');
    const [label, setLabel] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState(null);
    const [shares, setShares] = useState(null);
    const [copied, setCopied] = useState('');
    const [confirmOff, setConfirmOff] = useState('');
    const searchRef = useRef(null);

    const loadShares = useCallback(async () => {
        try {
            const res = await authFetch(`${api}/shares`);
            const data = await res.json();
            if (res.ok) setShares(data.shares);
            else setError(data.error || 'Could not load the shares');
        } catch { setError('Could not reach the server'); }
    }, [api]);
    useEffect(() => { loadShares(); }, [loadShares]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    // Title search, as you type.
    useEffect(() => {
        const q = query.trim();
        if (!q) { setResults([]); return; }
        const ctrl = new AbortController();
        const t = setTimeout(async () => {
            try {
                const res = await authFetch(`${api}/files/search?${new URLSearchParams({ q, limit: '12' })}`, { signal: ctrl.signal });
                const data = await res.json();
                setResults((data.items || []).map(i => i.folder));
            } catch {}
        }, 250);
        return () => { clearTimeout(t); ctrl.abort(); };
    }, [query, api]);

    const add = (folder) => {
        setChosen(c => (c.includes(folder) ? c : [...c, folder]));
        setQuery('');
        setResults([]);
        searchRef.current?.focus();
    };
    const removeChosen = (folder) => setChosen(c => c.filter(f => f !== folder));

    const flashCopied = (id) => { setCopied(id); setTimeout(() => setCopied(c => (c === id ? '' : c)), 1500); };
    const copy = async (share) => { if (await copyText(share.url)) flashCopied(share.id); };
    const nativeShare = async (share) => {
        const title = share.label || share.titles.map(t => t.title).join(', ');
        try { await navigator.share({ title, url: share.url }); } catch {}
    };

    const create = async () => {
        if (!chosen.length || busy) return;
        setBusy(true);
        setError('');
        try {
            const res = await authFetch(`${api}/shares`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folders: chosen, quality, hours, label }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not create the link');
            setCreated(data.share);
            setShares(s => [data.share, ...(s || [])]);
            setChosen([]);
            setLabel('');
            if (await copyText(data.share.url)) flashCopied(data.share.id);
        } catch (err) {
            setError(err.message || 'Could not create the link');
        } finally {
            setBusy(false);
        }
    };

    const invalidate = async (share) => {
        if (confirmOff !== share.id) { setConfirmOff(share.id); return; }
        setConfirmOff('');
        try {
            const res = await authFetch(`${api}/shares/${share.id}`, { method: 'DELETE' });
            if (!res.ok && res.status !== 404) throw new Error();
            setShares(s => s.filter(x => x.id !== share.id));
            if (created?.id === share.id) setCreated(null);
        } catch { setError('Could not turn off the link'); }
    };

    const now = Date.now();
    const canShare = typeof navigator.share === 'function';

    return (
        <div className="share-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="share-dialog" role="dialog" aria-label="Share titles">
                <div className="share-head">
                    <h2><MdShare /> Share</h2>
                    <button className="share-icon-btn" onClick={onClose} aria-label="Close"><MdClose /></button>
                </div>

                <section className="share-section">
                    <h3>1. Content</h3>
                    {chosen.length > 0 && (
                        <div className="share-chips">
                            {chosen.map(f => (
                                <span key={f} className="share-chip" title={f}>
                                    {titleOf(f)}
                                    <button onClick={() => removeChosen(f)} aria-label={`Remove ${titleOf(f)}`}><MdClose /></button>
                                </span>
                            ))}
                        </div>
                    )}
                    <div className="share-search">
                        <input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)}
                            placeholder="Search movies & series to add…" autoFocus={!chosen.length} />
                        {results.length > 0 && (
                            <ul className="share-results">
                                {results.map(f => (
                                    <li key={f}>
                                        <button onClick={() => add(f)} disabled={chosen.includes(f)}>
                                            {chosen.includes(f) ? <MdCheck /> : <MdAdd />}
                                            <span>{titleOf(f)}</span>
                                            <small>{f.split('/')[0]}</small>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </section>

                <section className="share-section share-options">
                    <label>
                        <span>2. Link works for</span>
                        <select value={hours} onChange={e => setHours(Number(e.target.value))}>
                            {DURATIONS.map(d => <option key={d.hours} value={d.hours}>{d.label}</option>)}
                        </select>
                    </label>
                    <label>
                        <span>3. Best quality</span>
                        <select value={quality} onChange={e => setQuality(e.target.value)}>
                            {QUALITIES.map(q => <option key={q.value} value={q.value}>{q.label}</option>)}
                        </select>
                    </label>
                    <label className="share-label-field">
                        <span>Name (optional)</span>
                        <input value={label} onChange={e => setLabel(e.target.value)} maxLength={80} placeholder="e.g. For Ahmad" />
                    </label>
                </section>

                {error && <div className="share-error">{error}</div>}

                <button className="share-create" onClick={create} disabled={!chosen.length || busy}>
                    {busy ? 'Creating…' : `Create link${chosen.length > 1 ? ` for ${chosen.length} titles` : ''}`}
                </button>

                {created && (
                    <div className="share-created">
                        <input readOnly value={created.url} onFocus={e => e.target.select()} />
                        <button className="share-icon-btn" onClick={() => copy(created)} title="Copy link">
                            {copied === created.id ? <MdCheck /> : <MdContentCopy />}
                        </button>
                        {canShare && <button className="share-icon-btn" onClick={() => nativeShare(created)} title="Send…"><MdShare /></button>}
                    </div>
                )}

                <section className="share-section">
                    <h3>Links</h3>
                    {shares === null ? <p className="share-dim">Loading…</p>
                        : shares.length === 0 ? <p className="share-dim">No links yet.</p>
                        : (
                            <ul className="share-list">
                                {shares.map(s => {
                                    const active = s.active && s.expiresAt > now;
                                    return (
                                        <li key={s.id} className={active ? '' : 'share-expired'}>
                                            <div className="share-list-main">
                                                <div className="share-list-title">{s.label || s.titles.map(t => t.title).join(', ')}</div>
                                                <div className="share-dim">
                                                    {s.label && <>{s.titles.map(t => t.title).join(', ')} · </>}
                                                    {qualityLabel(s.quality)} · {active ? `${timeLeft(s.expiresAt - now)} left` : 'Expired'}
                                                    {' · '}{s.views ? `opened ${s.views}×` : 'not opened yet'}
                                                </div>
                                            </div>
                                            {active && (
                                                <button className="share-icon-btn" onClick={() => copy(s)} title="Copy link">
                                                    {copied === s.id ? <MdCheck /> : <MdContentCopy />}
                                                </button>
                                            )}
                                            {active && canShare && (
                                                <button className="share-icon-btn" onClick={() => nativeShare(s)} title="Send…"><MdShare /></button>
                                            )}
                                            <button className={`share-off-btn${confirmOff === s.id ? ' share-off-btn--confirm' : ''}`}
                                                onClick={() => invalidate(s)} onBlur={() => setConfirmOff(c => (c === s.id ? '' : c))}
                                                title={active ? 'Turn this link off now' : 'Remove from the list'}>
                                                <MdLinkOff /> {confirmOff === s.id ? 'Sure?' : active ? 'Invalidate' : 'Remove'}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                </section>
            </div>
        </div>
    );
}
