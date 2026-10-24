import React, { useEffect, useState } from 'react';
import { MdClose, MdDelete, MdSubtitles, MdCheck } from 'react-icons/md';
import { authFetch, getUser } from '../../common/auth';
import { findSubtitlesForVideo } from '../Player/VideoControls';
import { subtitlesForVideo } from '../../common/episodes';
import './subtitleFiles.css';

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
// "Movie.ar.srt" -> "Arabic"; null when the name doesn't say.
const languageOf = (name) => {
    const m = /\.([a-z]{2,3})(?:-[a-z]{2,4})?\.(srt|vtt|ass|ssa)$/i.exec(name);
    if (!m) return null;
    try { const n = languageNames.of(m[1].toLowerCase()); return n && n !== m[1].toLowerCase() ? n : null; } catch { return null; }
};
const sizeOf = (bytes) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1e3))} KB`);
const dateOf = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const sameFile = (a, b) => !!a && !!b && a.split('?')[0] === b.split('?')[0];

// Every subtitle in the playing video's folder — this video's own ones first (in a series
// folder, the other episodes' follow) — to load one, or (admins) delete one.
export default function SubtitleFiles({ videoSrc, videoName, subtitleName, onLoad, onUnload, onClose }) {
    const [subs, setSubs] = useState(null);
    const [busy, setBusy] = useState('');
    const isAdmin = getUser()?.role === 'admin';

    const load = () => findSubtitlesForVideo(videoSrc).then((list) => {
        const own = new Set(subtitlesForVideo(videoName || '', list).map(s => s.url));
        setSubs([...list].sort((a, b) => (own.has(b.url) - own.has(a.url)) || a.name.localeCompare(b.name))
            .map(s => ({ ...s, own: own.has(s.url) })));
    });
    useEffect(() => { load(); }, [videoSrc]); // eslint-disable-line react-hooks/exhaustive-deps

    const remove = async (sub) => {
        if (!window.confirm(`Delete the subtitle file "${sub.name}"?\n\nThis can't be undone.`)) return;
        setBusy(sub.url);
        try {
            const domain = localStorage.getItem('domain');
            const res = await authFetch(`${domain}/api/v1/files/file`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filePath: '/' + sub.path }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Server error (${res.status})`);
            if (sameFile(sub.url, subtitleName)) onUnload();
            await load();
        } catch (err) {
            window.alert('Could not delete: ' + err.message);
        } finally {
            setBusy('');
        }
    };

    return (
        <div className="subfiles">
            <div className="subfiles-header">
                <MdSubtitles />
                <span className="subfiles-title">Subtitle files{subs ? ` · ${subs.length}` : ''}</span>
                <button className="subfiles-icon-btn" onClick={onClose} title="Close" aria-label="Close"><MdClose /></button>
            </div>
            {!subs && <div className="subfiles-empty">Loading…</div>}
            {subs && subs.length === 0 && <div className="subfiles-empty">No subtitle files next to this video</div>}
            {subs && subs.length > 0 && (
                <ul className="subfiles-list">
                    {subs.map((sub) => {
                        const active = sameFile(sub.url, subtitleName);
                        const lang = languageOf(sub.name);
                        return (
                            <li key={sub.url} className={`subfiles-row${active ? ' is-active' : ''}${sub.own ? '' : ' is-other'}`}>
                                <button className="subfiles-main" onClick={() => onLoad(sub.url)} disabled={busy === sub.url}
                                    title={active ? 'Loaded' : 'Load this subtitle'}>
                                    <span className="subfiles-check">{active && <MdCheck />}</span>
                                    <span className="subfiles-name" dir="auto">{sub.name}</span>
                                    <span className="subfiles-meta">
                                        {lang && <span className="subfiles-lang">{lang}</span>}
                                        {!sub.own && <span className="subfiles-tag">other video</span>}
                                        <span>{sizeOf(sub.size)}</span>
                                        <span>{dateOf(sub.time)}</span>
                                    </span>
                                </button>
                                {isAdmin && (
                                    <button className="subfiles-icon-btn subfiles-delete" onClick={() => remove(sub)} disabled={!!busy}
                                        title="Delete this subtitle file" aria-label={`Delete ${sub.name}`}>
                                        <MdDelete />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
