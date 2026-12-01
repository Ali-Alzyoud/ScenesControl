// The player's quick menu: Down (keyboard or TV remote) while a video is open shows it. Driven
// entirely by the arrow keys and OK/Enter, so it works from a remote with no pointer — and by
// clicks too:
//   ↑ / ↓            move
//   OK / Enter       choose, or open a sub-list (episodes, subtitles)
//   → / ←            on a value you step (subtitle timing, size): change it; elsewhere → opens
//                    and ← goes back
//   Back / Esc       back out of a sub-list, or close the menu
// While it's open it takes every key, so the player's own keys (seek, black screen, play/pause on
// OK) don't also act. It closes by itself after a while with no keys pressed.
//
// The main entries come from the player (VideoControls), each
//   { key, icon, label, value, disabled, run(), adjust(dir), list: 'episodes' | 'subtitles' }
// — run on OK, adjust on ←/→, list opens that sub-list here.
import React, { useEffect, useRef, useState } from 'react';
import { MdChevronRight, MdCheck, MdArrowBack } from 'react-icons/md';
import './QuickMenu.css';

const IDLE_CLOSE_MS = 12000;
const isBack = (e) => ['Escape', 'Backspace', 'GoBack', 'BrowserBack'].includes(e.key) || e.keyCode === 27 || e.keyCode === 8;
const isOk = (e) => e.key === 'Enter' || e.key === 'NumpadEnter' || e.keyCode === 13 || e.key === ' ';
export const subtitleLabel = (name) => String(name || '').split('/').pop().split('?')[0].replace(/\.(srt|vtt|ass|ssa)$/i, '');

export default function QuickMenu({
    items, onClose,
    episodes, onPickEpisode,                       // episodes: { names, index } | null
    subtitles, currentSubtitle, onPickSubtitle,     // subtitles: [{ name, url }] | null while loading
}) {
    const [view, setView] = useState('main'); // 'main' | 'episodes' | 'subtitles'
    const [focus, setFocus] = useState(0);
    const listRef = useRef(null);
    const idleTimer = useRef(null);

    let rows;
    if (view === 'main') {
        rows = items;
    } else if (view === 'episodes') {
        rows = (episodes?.names || []).map((name, i) => ({
            key: `ep${i}`, label: name, active: i === episodes.index, dir: 'auto',
            run: () => { if (i !== episodes.index) onPickEpisode(i); onClose(); },
        }));
    } else {
        rows = [
            { key: 'off', label: 'Off', active: !currentSubtitle, run: () => { onPickSubtitle(null); onClose(); } },
            ...(subtitles === null ? [{ key: 'loading', label: 'Loading…', disabled: true }]
                : subtitles.length === 0 ? [{ key: 'none', label: 'No subtitles found', disabled: true }]
                : subtitles.map(s => ({ key: s.url, label: subtitleLabel(s.name), dir: 'auto', active: s.url === currentSubtitle, run: () => { onPickSubtitle(s); onClose(); } }))),
        ];
    }

    const open = (list) => {
        if (list === 'episodes') setFocus(Math.max(0, episodes?.index ?? 0));
        else setFocus(Math.max(0, (subtitles || []).findIndex(s => s.url === currentSubtitle) + 1));
        setView(list);
    };
    const choose = (row) => {
        if (!row || row.disabled) return;
        if (row.list) open(row.list);
        else row.run?.();
    };
    // Back to the main list, on the entry the sub-list was opened from.
    const back = () => {
        if (view === 'main') { onClose(); return; }
        setFocus(Math.max(0, items.findIndex(r => r.list === view)));
        setView('main');
    };

    // The key handler is added once; it reads the latest of all this through a ref.
    const latest = useRef({});
    latest.current = { rows, focus, choose, back };

    const resetIdle = () => {
        clearTimeout(idleTimer.current);
        idleTimer.current = setTimeout(onClose, IDLE_CLOSE_MS);
    };

    useEffect(() => {
        resetIdle();
        const onKey = (e) => {
            // Every key is the menu's while it's open.
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.repeat && isOk(e)) return;
            resetIdle();
            const { rows: list, focus: at, choose: pick, back: goBack } = latest.current;
            const row = list[at];
            const n = list.length;
            const step = (dir) => {
                if (!n) return;
                let i = at;
                for (let k = 0; k < n; k++) {
                    i = (i + dir + n) % n;
                    if (!list[i].disabled) break;
                }
                setFocus(i);
            };
            if (e.key === 'ArrowDown') step(1);
            else if (e.key === 'ArrowUp') step(-1);
            else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && row?.adjust && !row.disabled) row.adjust(e.key === 'ArrowRight' ? 1 : -1);
            else if (e.key === 'ArrowLeft' || isBack(e)) goBack();
            else if (e.key === 'ArrowRight') { if (row?.list) pick(row); }
            else if (isOk(e)) pick(row);
        };
        window.addEventListener('keydown', onKey, true);
        return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(idleTimer.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keep the focused row in sight in long lists.
    useEffect(() => {
        listRef.current?.children[focus]?.scrollIntoView({ block: 'nearest' });
    }, [focus, view]);

    const focused = rows[focus];
    const hint = focused?.adjust ? `← → change${focused.okHint ? ` · OK ${focused.okHint}` : ''}` : `↑↓ move · OK select · ${view === 'main' ? '← close' : '← back'}`;
    const title = view === 'episodes' ? 'Episodes' : view === 'subtitles' ? 'Subtitles' : 'Quick menu';
    return (
        <div className="quick-menu-backdrop"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            onPointerDown={(e) => e.stopPropagation()}>
            <div className="quick-menu" role="menu" aria-label={title}
                onClick={(e) => e.stopPropagation()} onPointerMove={resetIdle}>
                <div className="quick-menu-head">
                    {view !== 'main' && <button className="quick-menu-back" onClick={back} aria-label="Back"><MdArrowBack /></button>}
                    <span>{title}</span>
                </div>
                <div className="quick-menu-list" ref={listRef}>
                    {rows.map((row, i) => (
                        <div key={row.key} role="menuitem"
                            className={`quick-menu-item${row.value != null && row.value !== '' ? ' has-value' : ''}${row.adjust ? ' has-steps' : ''}${i === focus ? ' is-focused' : ''}${row.active ? ' is-active' : ''}${row.disabled ? ' is-disabled' : ''}`}
                            onMouseEnter={() => !row.disabled && setFocus(i)}
                            onClick={() => { if (!row.disabled) { setFocus(i); choose(row); } }}>
                            {row.icon && <span className="quick-menu-icon">{row.icon}</span>}
                            <span className="quick-menu-label" dir={row.dir}>{row.label}</span>
                            {row.adjust && !row.disabled && (
                                <button className="quick-menu-step" aria-label="Less" onClick={(e) => { e.stopPropagation(); setFocus(i); row.adjust(-1); }}>‹</button>
                            )}
                            {row.value != null && row.value !== '' && <span className="quick-menu-value" dir="auto">{row.value}</span>}
                            {row.adjust && !row.disabled && (
                                <button className="quick-menu-step" aria-label="More" onClick={(e) => { e.stopPropagation(); setFocus(i); row.adjust(1); }}>›</button>
                            )}
                            {row.list && <MdChevronRight className="quick-menu-chevron" />}
                            {row.active && <MdCheck className="quick-menu-check" />}
                        </div>
                    ))}
                </div>
                <div className="quick-menu-hint">{hint}</div>
            </div>
        </div>
    );
}
