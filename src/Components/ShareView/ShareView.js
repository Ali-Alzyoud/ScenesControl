// What a share link (/s/<token>, see common/share.js) opens: the shared titles, played in the
// app's own player — scene filters applied the way the player always applies them, and the
// video's subtitle (Arabic when there is one) switched on from the start. Nothing else of the app
// is here: no menu, library, editor, settings or remote.
//
// Playing works the way it does in the app: the video, subtitle and filter URLs go in the
// address's #fragment and the page reloads (so Next/Previous in the player work here too).
import { useEffect, useState, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Player } from '../Player';
import SrtClass from '../../common/SrtClass';
import { SceneGuideClass } from '../../common/SceneGuide';
import StorageHelper from '../../Helpers/StorageHelper';
import { libraryPath } from '../../common/episodes';
import { getStreamMode, setStreamMode } from '../../common/streamMode';
import { SHARE_TOKEN, setShareInfo, shareFileUrl } from '../../common/share';
import { setVideoSrc, setVideoName, setSubtitle, setSubtitleName, setFilterItems, setFilterPath } from '../../redux/actions';
import { selectVideoName } from '../../redux/selectors';
import './ShareView.css';

const QUALITY_LABEL = { direct: 'Original', 1080: '1080p', 720: '720p', 540: '540p', 480: '480p', 360: '360p' };
const CHOICE_KEY = 'shareQualityChoice'; // the quality the viewer picked themselves, if any
const NAME_KEY = 'shareViewerName';
const VIEWER_KEY = 'shareViewerId';
// This browser's id, so repeat opens count as the same person (shown in the share's details).
const viewerId = () => {
    let id = localStorage.getItem(VIEWER_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(VIEWER_KEY, id);
    }
    return id;
};
const toMode = (q) => (q === 'direct' ? 'direct' : `hls-${q}`);
const fromMode = (m) => (m === 'direct' ? 'direct' : String(m).replace(/^hls-/, ''));

// The #/<video>/<subtitle>/<filter> the app uses (FilterPickerLocal openContent).
const readHash = () => {
    const parts = window.location.hash.split('/');
    const part = (i) => { try { return parts[i] ? decodeURIComponent(atob(parts[i])) : ''; } catch { return ''; } };
    return { video: part(1), srt: part(2), filter: part(3) };
};
const openEpisode = (item, index) => {
    const eps = item.videos.map(v => ({
        video: shareFileUrl('video', v.path),
        srt: shareFileUrl('static', v.subs[0]?.path || ''),
        filter: shareFileUrl('static', v.filter),
    }));
    StorageHelper.saveToCurrentList({ videos: eps.map(e => e.video), srts: eps.map(e => e.srt), filters: eps.map(e => e.filter), index });
    const { video, srt, filter } = eps[index];
    const enc = (u) => btoa(encodeURIComponent(u || ''));
    window.history.replaceState({}, '', `${window.location.pathname}#/${enc(video)}/${enc(srt)}/${enc(filter)}`);
    sessionStorage.setItem('rc_resume_play', '1');
    window.location.reload();
};

// The stream for a video: what the viewer picked if this share allows it, else the share's best —
// except the original file only when a browser can play it (MP4/WebM), the 1080p stream otherwise.
const defaultMode = (info, videoPath) => {
    const choice = localStorage.getItem(CHOICE_KEY);
    if (choice && info.qualities.includes(choice)) return toMode(choice);
    const best = info.qualities[0];
    if (best === 'direct' && !/\.(mp4|m4v|webm)$/i.test(videoPath)) return toMode(info.qualities[1] || best);
    return toMode(best);
};

export default function ShareView() {
    const dispatch = useDispatch();
    const videoName = useSelector(selectVideoName);
    const [info, setInfo] = useState(null);
    const [error, setError] = useState(null);
    const [mode, setMode] = useState(getStreamMode());
    const [playing, setPlaying] = useState(readHash);
    // The next episode can be loaded into this page without a reload (openContent's keepPage).
    useEffect(() => {
        const onHash = () => setPlaying(readHash());
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || '');
    const [nameDraft, setNameDraft] = useState('');

    useEffect(() => {
        // This page's server is this site itself.
        localStorage.setItem('domain', window.location.origin);
        fetch(`${window.location.origin}/s/${SHARE_TOKEN}/info`, { cache: 'no-store' })
            .then(async res => {
                if (res.status === 410) throw new Error('expired');
                if (!res.ok) throw new Error('invalid');
                return res.json();
            })
            .then(data => { setShareInfo(data); setInfo(data); if (data.label) document.title = data.label; })
            .catch(err => setError(err.message === 'expired' ? 'expired' : err.message === 'invalid' ? 'invalid' : 'offline'));
    }, []);

    // Which title/episode the #fragment is playing, by its library path.
    const current = useMemo(() => {
        if (!info || !playing.video) return null;
        const rel = libraryPath(playing.video, window.location.origin);
        for (const item of info.items) {
            const index = item.videos.findIndex(v => v.path === rel);
            if (index >= 0) return { item, index };
        }
        return null;
    }, [info, playing]);

    // Load what the #fragment names into the player.
    useEffect(() => {
        if (!info || !name) return;
        if (!current) {
            // Nothing (valid) chosen yet: a single shared movie/series starts on its own.
            if (info.items.length === 1 && !playing.video) {
                const item = info.items[0];
                openEpisode(item, Math.min(Number(localStorage.getItem(`shareEp:${item.folder}`)) || 0, item.videos.length - 1));
            }
            return;
        }
        localStorage.setItem(`shareEp:${current.item.folder}`, String(current.index));
        const wanted = defaultMode(info, current.item.videos[current.index].path);
        if (getStreamMode() !== wanted) { setStreamMode(wanted); setMode(wanted); }
        const { video, srt, filter } = playing;
        dispatch(setVideoSrc(video));
        dispatch(setVideoName(video.split('?')[0].split('/').pop() ? decodeURIComponent(video.split('?')[0].split('/').pop()) : 'video'));
        if (srt) {
            SrtClass.ReadFile(srt).then(records => { dispatch(setSubtitle(records)); dispatch(setSubtitleName(srt)); }).catch(() => {});
        } else { dispatch(setSubtitle([])); dispatch(setSubtitleName('')); }
        if (filter) {
            dispatch(setFilterPath(filter));
            SceneGuideClass.ReadFile(filter).then(records => dispatch(setFilterItems(records))).catch(() => {});
        } else { dispatch(setFilterPath('')); dispatch(setFilterItems([])); }
    }, [info, current, playing, dispatch, name]);

    // Tell the server who opened the link and what they're watching (the share's details list it).
    // Not while a single title is about to open itself: that reload reports it.
    useEffect(() => {
        if (!info || !name) return;
        if (!current && info.items.length === 1 && !playing.video) return;
        const watched = current
            ? [current.item.title, current.item.videos.length > 1 ? current.item.videos[current.index].name : ''].filter(Boolean).join(' — ')
            : '';
        fetch(`${window.location.origin}/s/${SHARE_TOKEN}/visit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ viewer: viewerId(), name, watched }),
            keepalive: true,
        }).catch(() => {});
    }, [info, current, playing, name]);

    const saveName = (e) => {
        e.preventDefault();
        const n = nameDraft.trim().slice(0, 60);
        if (!n) return;
        localStorage.setItem(NAME_KEY, n);
        setName(n);
    };

    const pickQuality = (q) => {
        localStorage.setItem(CHOICE_KEY, q);
        setStreamMode(toMode(q));
        setMode(toMode(q));
    };
    const backToTitles = () => { window.location.href = window.location.pathname; };

    if (error) {
        const text = {
            expired: ['This link has expired', 'Ask whoever shared it for a new one.'],
            invalid: ['This link isn\'t valid', 'It may have been turned off. Ask whoever shared it for a new one.'],
            offline: ['Can\'t connect', 'Check your connection and reload the page.'],
        }[error];
        return <div className="share-view share-view-message"><h2>{text[0]}</h2><p>{text[1]}</p></div>;
    }
    if (!info) return <div className="share-view share-view-message"><p>Loading…</p></div>;

    if (!name) {
        return (
            <div className="share-view share-view-message">
                <form className="share-view-name-form" onSubmit={saveName}>
                    <h2>{info.label || 'Shared with you'}</h2>
                    <label htmlFor="share-viewer-name">What's your name?</label>
                    <input id="share-viewer-name" dir="auto" autoFocus autoComplete="name" maxLength={60}
                        value={nameDraft} onChange={e => setNameDraft(e.target.value)} placeholder="Your name" />
                    <button type="submit" disabled={!nameDraft.trim()}>Continue</button>
                    <p>So whoever shared this link knows it's you.</p>
                </form>
            </div>
        );
    }

    const until = new Date(info.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const header = (
        <header className="share-view-head">
            {current && info.items.length > 1 && <button className="share-view-btn" onClick={backToTitles}>← All titles</button>}
            <h1>{info.label || 'Shared with you'}</h1>
            <span className="share-view-until">Available until {until}</span>
        </header>
    );

    if (!current) {
        return (
            <div className="share-view share-view-scroll">
                {header}
                <div className="share-view-grid">
                    {info.items.map(item => (
                        <button key={item.folder} className="share-view-title" onClick={() => openEpisode(item, Math.min(Number(localStorage.getItem(`shareEp:${item.folder}`)) || 0, item.videos.length - 1))}>
                            <div className="share-view-poster" style={{ backgroundImage: `url("${item.image ? shareFileUrl('static', `${item.folder}/${item.image}`) : `${window.location.origin}/poster?folder=${encodeURIComponent(item.folder)}&token=${SHARE_TOKEN}`}")` }} />
                            <div className="share-view-name" dir="auto">{item.title}</div>
                            <div className="share-view-meta">{item.videos.length > 1 ? `${item.videos.length} episodes` : 'Movie'}</div>
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    const { item, index } = current;
    return (
        <div className="App share-view">
            {header}
            <div className="App-content">
                <div className={videoName ? 'App-player-active' : undefined} style={{ width: '100%', margin: '0 auto' }}>
                    <Player />
                </div>
                <div className="share-view-bar">
                    <div className="share-view-now">
                        <div className="share-view-now-title" dir="auto">{item.title}</div>
                        {item.videos.length > 1 && <div className="share-view-now-ep" dir="auto">{item.videos[index].name}</div>}
                    </div>
                    {info.qualities.length > 1 && (
                        <label>Quality
                            <select value={fromMode(mode)} onChange={e => pickQuality(e.target.value)}>
                                {info.qualities.map(q => <option key={q} value={q}>{QUALITY_LABEL[q] || q}</option>)}
                            </select>
                        </label>
                    )}
                </div>
                {item.videos.length > 1 && (
                    <div className="share-view-episodes">
                        {item.videos.map((v, i) => (
                            <button key={v.path} dir="auto" className={i === index ? 'current' : ''} onClick={() => i !== index && openEpisode(item, i)} title={v.name}>{v.name}</button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
