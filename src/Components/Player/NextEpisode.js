// "Next episode in 10s" — shown when an episode of a series ends. Counts down, then plays the next
// one. OK/Enter (or the button) plays it now; Back/Esc (or Cancel) stays on the finished one.
// While it's shown it takes every key, so the player's own keys don't also act.
import React, { useEffect, useRef, useState } from 'react';
import { MdSkipNext, MdClose } from 'react-icons/md';
import './NextEpisode.css';

export const COUNTDOWN_S = 10;

export default function NextEpisode({ name, onPlay, onCancel }) {
    const [left, setLeft] = useState(COUNTDOWN_S);
    const latest = useRef({ onPlay, onCancel });
    latest.current = { onPlay, onCancel };

    useEffect(() => {
        const id = setInterval(() => setLeft(n => n - 1), 1000);
        return () => clearInterval(id);
    }, []);
    useEffect(() => { if (left <= 0) latest.current.onPlay(); }, [left]);

    useEffect(() => {
        const onKey = (e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.repeat) return;
            if (e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === ' ' || e.keyCode === 13) latest.current.onPlay();
            else if (['Escape', 'Backspace', 'GoBack', 'BrowserBack'].includes(e.key) || e.keyCode === 27 || e.keyCode === 8) latest.current.onCancel();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);

    return (
        <div className="next-episode" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
            <div className="next-episode-label">Next episode in {Math.max(0, left)}s</div>
            {name && <div className="next-episode-name" dir="auto">{name}</div>}
            <div className="next-episode-bar"><div className="next-episode-bar-fill" style={{ width: `${((COUNTDOWN_S - left) / COUNTDOWN_S) * 100}%` }} /></div>
            <div className="next-episode-actions">
                <button className="next-episode-play" onClick={() => onPlay()}><MdSkipNext /> Play now</button>
                <button className="next-episode-cancel" onClick={() => onCancel()}><MdClose /> Cancel</button>
            </div>
            <div className="next-episode-hint">OK play now · Back cancel</div>
        </div>
    );
}
