// The player's quick menu: a row of options along the bottom, opened by Down (keyboard or TV
// remote) or the button beside the subtitles one while a video is fullscreen. Driven entirely by
// the arrow keys and OK/Enter, so it works from a remote with no pointer — and by clicks too.
//   On the row:       ← / →  move          OK  choose          ↑ / ↓ / Back  close
//   In a list         ↑ / ↓  move          OK  pick            ← / Back      back to the row
//   (episodes, subtitles — shown above the row)
//   On a value        ← / →  change it     OK / ↑ / ↓ / Back   done
//   (subtitle timing, size — a small ‹ value › above the row)
// While it's open it takes every key, so the player's own keys (seek, black screen, play/pause on
// OK) don't also act. It closes by itself after a while with no keys pressed.
//
// The entries come from the player (VideoControls), each
//   { key, icon, label, value, disabled, run(), adjust(dir), list: 'episodes' | 'subtitles' }
// — run on OK, adjust steps a value, list opens that list here.
import React, { useEffect, useRef, useState } from 'react';
import { MdCheck } from 'react-icons/md';
import './QuickMenu.css';

const IDLE_CLOSE_MS = 12000;
const isBack = (e) => ['Escape', 'Backspace', 'GoBack', 'BrowserBack'].includes(e.key) || e.keyCode === 27 || e.keyCode === 8;
const isOk = (e) => e.key === 'Enter' || e.key === 'NumpadEnter' || e.keyCode === 13 || e.key === ' ';
export const subtitleLabel = (name) => String(name || '').split('/').pop().split('?')[0].replace(/\.(srt|vtt|ass|ssa)$/i, '');

// Next enabled index from `at` in direction `dir`; wraps when `wrap`.
const stepIndex = (list, at, dir, wrap) => {
    const n = list.length;
    let i = at;
    for (let k = 0; k < n; k++) {
        const next = i + dir;
        if (!wrap && (next < 0 || next >= n)) return at;
        i = (next + n) % n;
        if (!list[i].disabled) return i;
    }
    return at;
};

export default function QuickMenu({
    items, onClose,
    episodes, onPickEpisode,                       // episodes: { names, index } | null
    subtitles, currentSubtitle, onPickSubtitle,     // subtitles: [{ name, url }] | null while loading
}) {
    const [focus, setFocus] = useState(() => Math.max(0, items.findIndex(r => !r.disabled)));
    const [panel, setPanel] = useState(null);       // null | 'episodes' | 'subtitles' | 'adjust'
    const [listFocus, setListFocus] = useState(0);
    const barRef = useRef(null);
    const listRef = useRef(null);
    const idleTimer = useRef(null);

    let listRows = [];
    if (panel === 'episodes') {
        listRows = (episodes?.names || []).map((name, i) => ({
            key: `ep${i}`, label: name, active: i === episodes.index,
            run: () => { if (i !== episodes.index) onPickEpisode(i); onClose(); },
        }));
    } else if (panel === 'subtitles') {
        listRows = [
            { key: 'off', label: 'Off', active: !currentSubtitle, run: () => { onPickSubtitle(null); onClose(); } },
            ...(subtitles === null ? [{ key: 'loading', label: 'Loading…', disabled: true }]
                : subtitles.length === 0 ? [{ key: 'none', label: 'No subtitles found', disabled: true }]
                : subtitles.map(s => ({ key: s.url, label: subtitleLabel(s.name), active: s.url === currentSubtitle, run: () => { onPickSubtitle(s); onClose(); } }))),
        ];
    }

    const choose = (i) => {
        const row = items[i];
        if (!row || row.disabled) return;
        setFocus(i);
        if (row.list === 'episodes') { setListFocus(Math.max(0, episodes?.index ?? 0)); setPanel('episodes'); }
        else if (row.list === 'subtitles') { setListFocus(Math.max(0, (subtitles || []).findIndex(s => s.url === currentSubtitle) + 1)); setPanel('subtitles'); }
        else if (row.adjust) setPanel(panel === 'adjust' && focus === i ? null : 'adjust');
        else row.run?.();
    };

    // The key handler is added once; it reads the latest of all this through a ref.
    const latest = useRef({});
    latest.current = { items, focus, panel, listRows, listFocus, choose };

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
            const { items: row, focus: at, panel: p, listRows: list, listFocus: lat, choose: pick } = latest.current;
            const left = e.key === 'ArrowLeft', right = e.key === 'ArrowRight';
            const up = e.key === 'ArrowUp', down = e.key === 'ArrowDown';
            if (p === 'episodes' || p === 'subtitles') {
                if (up || down) setListFocus(stepIndex(list, lat, down ? 1 : -1, true));
                else if (isOk(e)) { const r = list[lat]; if (r && !r.disabled) r.run(); }
                else if (left || isBack(e)) setPanel(null);
            } else if (p === 'adjust') {
                if (left || right) row[at]?.adjust?.(right ? 1 : -1);
                else if (isOk(e) || up || down || isBack(e)) setPanel(null);
            } else {
                if (left || right) setFocus(stepIndex(row, at, right ? 1 : -1, false));
                else if (up || down || isBack(e)) onClose();
                else if (isOk(e)) pick(at);
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(idleTimer.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keep the focused option in sight.
    useEffect(() => {
        barRef.current?.children[focus]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [focus]);
    useEffect(() => {
        listRef.current?.children[listFocus]?.scrollIntoView({ block: 'nearest' });
    }, [listFocus, panel]);

    const focused = items[focus];
    const hint = panel === 'adjust' ? `← → change · OK done`
        : panel ? '↑↓ move · OK select · ← back'
        : '← → move · OK select · ↑↓ close';

    return (
        <div className="quick-menu-backdrop"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            onPointerDown={(e) => e.stopPropagation()}>
            <div className="quick-menu" onClick={(e) => e.stopPropagation()} onPointerMove={resetIdle}>
                {(panel === 'episodes' || panel === 'subtitles') && (
                    <div className="quick-menu-panel" role="menu" aria-label={panel === 'episodes' ? 'Episodes' : 'Subtitles'}>
                        <div className="quick-menu-panel-head">{panel === 'episodes' ? 'Episodes' : 'Subtitles'}</div>
                        <div className="quick-menu-list" ref={listRef}>
                            {listRows.map((r, i) => (
                                <div key={r.key} role="menuitem" dir="auto"
                                    className={`quick-menu-list-item${i === listFocus ? ' is-focused' : ''}${r.active ? ' is-active' : ''}${r.disabled ? ' is-disabled' : ''}`}
                                    onMouseEnter={() => !r.disabled && setListFocus(i)}
                                    onClick={() => !r.disabled && r.run()}>
                                    <span className="quick-menu-list-label">{r.label}</span>
                                    {r.active && <MdCheck className="quick-menu-check" />}
                                </div>
                            ))}
                        </div>
                    </div>
                )}
                {panel === 'adjust' && focused?.adjust && (
                    <div className="quick-menu-adjust">
                        <span className="quick-menu-adjust-label">{focused.label}</span>
                        <div className="quick-menu-adjust-row">
                            <button className="quick-menu-step" aria-label="Less" onClick={() => focused.adjust(-1)}>‹</button>
                            <span className="quick-menu-adjust-value">{focused.value}</span>
                            <button className="quick-menu-step" aria-label="More" onClick={() => focused.adjust(1)}>›</button>
                        </div>
                    </div>
                )}
                <div className="quick-menu-bar" role="menubar" aria-label="Quick menu" ref={barRef}>
                    {items.map((row, i) => (
                        <div key={row.key} role="menuitem"
                            className={`quick-menu-tile${i === focus ? ' is-focused' : ''}${i === focus && panel ? ' is-open' : ''}${row.disabled ? ' is-disabled' : ''}`}
                            onMouseEnter={() => !row.disabled && !panel && setFocus(i)}
                            onClick={() => choose(i)}>
                            <span className="quick-menu-icon">{row.icon}</span>
                            <span className="quick-menu-label">{row.label}</span>
                            <span className="quick-menu-value" dir="auto">{row.value ?? ' '}</span>
                        </div>
                    ))}
                </div>
                <div className="quick-menu-hint">{hint}</div>
            </div>
        </div>
    );
}
