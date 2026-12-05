import React, { useEffect, useMemo, useRef, useState } from 'react'
import { screenId, ownQuery } from '../../common/screenPairing'
import { controlFetch } from '../../common/controlDomain'

import { MdForward5 } from 'react-icons/md'
import { MdForward10 } from 'react-icons/md'
import { MdForward30 } from 'react-icons/md'

import { MdReplay5 } from 'react-icons/md'
import { MdReplay10 } from 'react-icons/md'
import { MdReplay30 } from 'react-icons/md'

import { MdSkipNext, MdSkipPrevious } from 'react-icons/md'

import { GiExpand } from 'react-icons/gi'
import { MdPlayArrow, MdPause, MdSubtitles } from 'react-icons/md'

import './style.css'

import { connect, useDispatch, useSelector } from "react-redux";
import { selectTime, selectDuration, selectPlayerState, selectVolume, selectMute, selectModalOpen, selectVideoName, selectVideoSrc, selectSubtitleName, getSyncConfig, getFontConfig, selectPlayerConfig, selectRecords, selectSelectedFilterdItems } from '../../redux/selectors';
import { setTime, setPlayerState, setVolume, setSettings_syncConfig, setSettings_fontConfig, setSubtitle, setSubtitleName, setPlayerConfig, setSelectedFilterItems } from '../../redux/actions';
import { useEditorOpen } from '../../common/editorState';
import Slider from '../Slider';
import { openContent } from '../FilterPickerLocal/FilterPickerLocal'
import { receive as receiveBrowse } from '../../common/browseMirror'
import { livePoll } from '../../common/remoteLink'
import Utils from '../../utils/utils'
import SrtClass from '../../common/SrtClass'
import StorageHelper from '../../Helpers/StorageHelper'
import { authFetch, getToken, clearAuth, isController } from '../../common/auth'
import { SCREEN_EFFECT_EVENT, screenEffects } from './screenEffects'
import { getStreamMode, setStreamMode } from '../../common/streamMode'
import { isShareMode, shareSubtitlesFor } from '../../common/share'
import { SUBTITLE_COLORS, clampFontSize, clampOpacity } from '../../common/subtitleStyle'
import { sanitizeConfigPatch } from '../../common/playerConfig'
import { getTtsEnabled, setTtsEnabled, getTtsPrefs, setTtsPrefs, ttsState } from '../../common/tts'
import { playablesOf, libraryPath, findTitleForVideo, retoken, isArabicSubtitleName } from '../../common/episodes'
import { toggleRemoteFullscreen, exitPseudoFullscreen, isRemoteFullscreen, useRemoteFullscreen } from './remoteFullscreen'
import { runSpeedTest, speedTestState } from '../../common/speedTest'
import NextEpisode from './NextEpisode'
import QuickMenu, { subtitleLabel } from './QuickMenu'
import { MdVolumeOff, MdVolumeUp, MdBlurOn, MdBlurOff, MdVideoLibrary, MdFilterAlt, MdFilterAltOff, MdBrightness1, MdTimer, MdFormatSize, MdTune } from 'react-icons/md'

var styleControls = {
    width: '90%',
    zIndex: 99,
    opacity: 1,
    transition: 'opacity 3s',
    position: 'absolute',
    left: '5%',
    height: '100%',
}

var seekbarStyle = {
    margin: '0 auto',
    width: '100%',
    height: '20px',
    background: 'rgba(255,255,255,0.18)',
    borderRadius: '10px',
    position: 'absolute',
    bottom: '68px',
    overflow: 'visible',
}

var seekbarStyleProgress = {
    width: '100%',
    height: '20px',
    background: 'rgba(108,99,255,0.75)',
    borderRadius: '10px',
}

var seekhandleStyle = {
    left: '100%',
    top: '-10px',
    marginLeft: '-20px',
    width: '40px',
    height: '40px',
    background: 'white',
    position: 'relative',
    borderRadius: '50%',
    border: '2px solid #6c63ff',
    boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
    opacity: 1.0
}

var seekbuttonStyle = {
    width: '56px',
    height: '56px',
    marginTop: '12px'
}

const KEY = {
    SPACE: 32,
    SPACE_ANDROID_V_KB: 231,//get by debugging
    LEFT: 37,
    RIGHT: 39,
    F: 70,
    ENTER: 13,

    MEDIA_PLAY_PAUSE: 179,
    FAST_FORWARD: 417,
    REWIND: 412,
    NEXT_TRACK:	0xB0,
    PREV_TRACK:	0xB1,
    CHANNEL_UP:   33,
    CHANNEL_DOWN: 34,
};

let PlayIcon = MdPlayArrow;

const SPEED_PRESETS = [0.5, 1, 2, 3];

// Subtitle sizes the quick menu steps through (fontConfig.size; 40 is the default).
const SUB_SIZES = [{ size: 28, label: 'Small' }, { size: 40, label: 'Medium' }, { size: 52, label: 'Large' }, { size: 64, label: 'Extra large' }];
const nearestSize = (size) => SUB_SIZES.reduce((best, s, i) => (Math.abs(s.size - size) < Math.abs(SUB_SIZES[best].size - size) ? i : best), 0);
// "Arabic" / "English" when the file's name says so, else just "On" (the list shows the names).
const subtitleLanguage = (name) => {
    const base = subtitleLabel(name);
    let decoded = base;
    try { decoded = decodeURIComponent(base); } catch {}
    if (isArabicSubtitleName(decoded) || /arabic|عربي/i.test(decoded)) return 'Arabic';
    if (/(^|[._\s\-[(])(en|eng|english)([._\s\-\])]|$)/i.test(decoded.slice(-12)) || /english/i.test(decoded)) return 'English';
    return 'On';
};
const delayLabel = (d) => (Math.abs(d) < 0.05 ? 'In sync' : `${Math.abs(d).toFixed(1)}s ${d > 0 ? 'later' : 'earlier'}`);

// Subtitle files sitting in the same folder as the given video, as [{ name, url, path, size, time }]
// (path: under the library, for deleting). Uses the
// search endpoint for just that folder rather than downloading the whole library listing, and
// includes the auth token in each URL — static files require it, and without it a picked
// subtitle silently loaded as an empty file.
const subtitleBaseName = (url) => {
    if (!url) return '';
    const name = String(url).split('?')[0].split('/').pop();
    try { return decodeURIComponent(name); } catch { return name; }
};

export const findSubtitlesForVideo = async (videoSrc) => {
    const domain = localStorage.getItem('domain');
    if (isShareMode()) return shareSubtitlesFor(libraryPath(videoSrc, domain));
    const token = getToken();
    if (!domain || !videoSrc || !token) return [];
    // The video URL can name the same backend by another address than this device's domain (the
    // remote sends Tailscale URLs to a TV set to the LAN one) — take its library path regardless.
    const rel = libraryPath(videoSrc, domain);
    if (!rel) return [];
    const videoDir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    if (!videoDir) return [];
    try {
        const res = await authFetch(`${domain}/api/v1/files/search?q=${encodeURIComponent(videoDir)}&limit=100`);
        if (!res.ok) return [];
        const { items = [] } = await res.json();
        const folder = items.find(i => i.folder === videoDir);
        return (folder?.files || [])
            .filter(f => f.type === 'SRT')
            .map(f => ({ name: f.name, url: `${domain}/static/${videoDir}/${f.name}?token=${encodeURIComponent(token)}`, path: `${videoDir}/${f.name}`, size: f.size, time: f.time }));
    } catch {
        return [];
    }
};

function VideoControls({ time,
    setTime,
    duration,
    visible,
    visibleAudio,
    playerState,
    setPlayerState,
    setVolume,
    volume,
    isMute,
    onFullscreen,
    videoName,
    modalOpen,
    speedMulti,
    onSpeedChange,
}) {

    const ref = useRef(null);
    const seekbutton = useRef(null);
    const seekbar = useRef(null);
    const timeLabel = useRef(null);
    const okTapCount = useRef(0);
    const okTapTimer = useRef(null);
    const style = useMemo(() => { return { ...styleControls, opacity: visible ? 1 : 0 } }, [visible]);
    const styleAudio = useMemo(() => { return { zIndex: 100, opacity: (visibleAudio || visible) ? 1 : 0 } }, [visibleAudio, visible]);

    const [styleHandle, setStyleHandle] = useState(seekhandleStyle);
    const [styleButton, setStyleButton] = useState(seekbuttonStyle);
    const [styleProgress] = useState(seekbarStyleProgress);
    const [progress, setProgress] = useState(0);
    const [keyEvent, setKeyEvent] = useState(null);
    const dispatch = useDispatch();
    const subtitleDelay = useSelector(getSyncConfig).subtitleDelay;
    const subtitleSlope = useSelector(getSyncConfig).subtitleSlope;
    const syncConfig = useSelector(getSyncConfig)
    const fontConfig = useSelector(getFontConfig)
    const playerConfig = useSelector(selectPlayerConfig)
    // While the filter editor is open, its scenes are marked on the seekbar.
    const editorOpen = useEditorOpen();
    const filterRecords = useSelector(selectRecords);
    const selectedFilter = useSelector(selectSelectedFilterdItems)?.[0];
    const pickFilterRecord = (record) => {
        dispatch(setPlayerConfig({ ignoreFilters: true })); // show the scene rather than skip it
        dispatch(setSelectedFilterItems([record]));
        dispatch(setTime(record._from));
    };
    const videoSrc = useSelector(selectVideoSrc);
    const subtitleName = useSelector(selectSubtitleName);
    const [showSubtitlePicker, setShowSubtitlePicker] = useState(false);
    const [subtitleOptions, setSubtitleOptions] = useState([]);
    const [loadingSubs, setLoadingSubs] = useState(false);

    const toggleSubtitlePicker = (e) => {
        e.stopPropagation();
        if (showSubtitlePicker) { setShowSubtitlePicker(false); return; }
        setShowSubtitlePicker(true);
        setLoadingSubs(true);
        findSubtitlesForVideo(videoSrc)
            .then(setSubtitleOptions)
            .finally(() => setLoadingSubs(false));
    };

    const selectSubtitleOption = (url) => {
        SrtClass.ReadFile(url).then((records) => {
            dispatch(setSubtitle(records));
            dispatch(setSubtitleName(url));
        });
        setShowSubtitlePicker(false);
    };

    const clearSubtitleOption = () => {
        dispatch(setSubtitle([]));
        dispatch(setSubtitleName(''));
        setShowSubtitlePicker(false);
    };


    const timeToString = (time) => {
        let h = Math.floor(time / (60 * 60) % 24);
        let m = Math.floor(time / (60) % 60);
        let s = Math.floor(time % 60);
        if (h < 10) h = '0' + h;
        if (m < 10) m = '0' + m;
        if (s < 10) s = '0' + s;
        return h + ':' + m + ':' + s
    }

    useEffect(() => {
        if (duration > 0) {
            setProgress(Math.floor(time / duration * 100) / 100);
        }
        // The label isn't rendered while nothing is loaded.
        if (timeLabel.current) timeLabel.current.innerHTML = timeToString(time) + ' / ' + timeToString(duration);
    }, [time, duration, videoSrc]);

    useEffect(() => {
        if(Utils.hasActiveInput()) return;
        if (modalOpen || !keyEvent) return;
        let jump = keyEvent.shiftKey ? 1 : 5;
        if (keyEvent.ctrlKey) jump *= 2;
        if (keyEvent.altKey) jump /= 2;

        // Checked against both the legacy numeric keyCode (real physical/OS keyboard events
        // still populate this) and the modern string key (also required for the Flutter app's
        // remote-control forwarding: its synthetic KeyboardEvent only sets key/code, since
        // keyCode isn't settable via the KeyboardEvent constructor — Chromium computes it as 0
        // for script-constructed events, so a keyCode-only check silently never matches a D-pad
        // press forwarded that way).
        const code = keyEvent.keyCode;
        const key = keyEvent.key;
        switch (true) {
            case code === KEY.SPACE || code === KEY.SPACE_ANDROID_V_KB || code === KEY.MEDIA_PLAY_PAUSE
                || key === ' ' || key === 'MediaPlayPause':
                onPlayClick()
                break;
            case code === KEY.LEFT || code === KEY.REWIND || key === 'ArrowLeft' || key === 'MediaRewind':
                setTime(time - jump)
                break;
            case code === KEY.RIGHT || code === KEY.FAST_FORWARD || key === 'ArrowRight' || key === 'MediaFastForward':
                setTime(time + jump)
                break;
            case code === KEY.NEXT_TRACK || key === 'MediaTrackNext':
                openItemFromList(1);
                break
            case code === KEY.PREV_TRACK || key === 'MediaTrackPrevious':
                openItemFromList(-1);
                break
            case code === KEY.CHANNEL_UP || key === 'PageUp':
                if (document.fullscreenElement) openItemFromList(1);
                break;
            case code === KEY.CHANNEL_DOWN || key === 'PageDown':
                if (document.fullscreenElement) openItemFromList(-1);
                break;
            case code === KEY.F || key === 'f' || key === 'F':
                onFullscreen()
                break;
        }

        if (keyEvent.code === 'Digit3') {
            onFullscreen()
        } else if(keyEvent.code === 'Digit5') {
            window.location.reload();
        }

        if (keyEvent.code === 'Digit7') {
            dispatch(setSettings_syncConfig({
                ...syncConfig,
                subtitleDelay: subtitleDelay + 0.5,
                subtitleSlope: 1,
            }));
        } else if(keyEvent.code === 'Digit9') {
            dispatch(setSettings_syncConfig({
                ...syncConfig,
                subtitleDelay: subtitleDelay - 0.5,
                subtitleSlope: 1,
            }));
        }
        setKeyEvent(null);
    }, [keyEvent, subtitleDelay, subtitleSlope, syncConfig]);

    useEffect(() => {

        const handleKeyDown = (e) => {
            setKeyEvent(e);
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        }
    }, []);

    const mouseMove = (e) => {
        updateSeek(e.clientX);
    }

    const mousein = (str) => {
        if (str === "Handle")
            setStyleHandle({ ...styleHandle, cursor: 'pointer' });
        else if (str === "Button")
            setStyleButton({ ...styleButton, cursor: 'pointer' });
    }

    const mouseout = (str) => {
        if (str === "Handle")
            setStyleHandle({ ...styleHandle, cursor: 'arrow' });
        else if (str === "Button")
            setStyleButton({ ...styleButton, cursor: 'arrow' });
    }

    const updateSeek = (x) => {
        var rect = seekbar.current.getBoundingClientRect();
        let progress = (x - rect.left) / rect.width;
        if (progress >= 1.0) progress = 1.0;
        if (progress < 0.0) progress = 0.0;
        setTime(progress * duration);
    }

    const mousedown = (e) => {
        updateSeek(e.clientX);
        e.stopPropagation();
    }

    const cleanDocEvents = () => {
        document.onpointermove = null;
        document.onpointerup = null;
    }

    useEffect(() => {
        if (playerState === 'play') {
            PlayIcon = (MdPause);
        }
        else {
            PlayIcon = (MdPlayArrow);
        }
    }, [playerState])

    const onPlayClick = (event) => {
        if (videoName) {
            if (playerState === 'play') {
                setPlayerState('pause');
            }
            else {
                setPlayerState('play');
            }
        } else {
            openItemFromList(0);
        }
    }

    useEffect(() => {
        const handleOkKey = (e) => {
            if (Utils.hasActiveInput()) return;
            if (modalOpen) return;
            // The TV app forwards the remote's OK as a script-made event: key 'Enter', keyCode 0.
            if (e.keyCode !== KEY.ENTER && e.key !== 'Enter' && e.key !== 'NumpadEnter') return;
            if (e.repeat) return; // OK held down
            e.preventDefault();
            okTapCount.current += 1;
            if (okTapTimer.current) clearTimeout(okTapTimer.current);
            okTapTimer.current = setTimeout(() => {
                const taps = okTapCount.current;
                okTapCount.current = 0;
                okTapTimer.current = null;
                if (taps === 1) {
                    if (videoName) {
                        setPlayerState(playerState === 'play' ? 'pause' : 'play');
                    }
                } else if (taps === 2) {
                    onFullscreen();
                } else {
                    window.dispatchEvent(new CustomEvent('rc:content'));
                }
            }, 400);
        };
        window.addEventListener('keydown', handleOkKey);
        return () => {
            window.removeEventListener('keydown', handleOkKey);
            if (okTapTimer.current) clearTimeout(okTapTimer.current);
        };
    }, [playerState, videoName, onFullscreen, modalOpen]);

    // Next/previous episode. The saved list is only right if it was made on this device for this
    // video — an episode cast here from a phone (Store, History, AI) left this screen with no list,
    // or another title's, so Next/Prev did nothing. When the saved list doesn't contain what's
    // playing, it's rebuilt from the video's own title folder on the server.
    // The episode list the playing video is in, and its place there: { list, index } or null.
    const currentEpisodeList = async () => {
        let list = null;
        try { list = JSON.parse(localStorage.currentList); } catch {}
        const current = libraryPath(videoSrcRef.current);
        if (!current) return null;
        let index = list?.videos?.findIndex(v => libraryPath(v) === current) ?? -1;
        if (index < 0) {
            const title = await findTitleForVideo(videoSrcRef.current);
            if (!title) return null;
            const episodes = playablesOf(localStorage.getItem('domain'), title);
            list = { videos: episodes.map(e => e.video), srts: episodes.map(e => e.srt), filters: episodes.map(e => e.filter) };
            index = list.videos.findIndex(v => libraryPath(v) === current);
            if (index < 0) return null;
        }
        return { list, index };
    };
    const openEpisodeAt = (list, i) => {
        if (!list?.videos || !(i >= 0 && i < list.videos.length)) return;
        StorageHelper.saveToCurrentList({ ...list, index: i });
        // Fullscreen survives only if the page isn't reloaded.
        openContent({ video: retoken(list.videos[i]), srt: retoken(list.srts?.[i]), filter: retoken(list.filters?.[i]) }, { keepPage: isRemoteFullscreen() });
    };
    const openItemFromList = async (dir) => {
        try {
            if (!libraryPath(videoSrcRef.current)) {
                // Nothing loaded (Play pressed on an empty player): reopen the saved list's item.
                let list = null;
                try { list = JSON.parse(localStorage.currentList); } catch {}
                openEpisodeAt(list, Number(localStorage.currentListIndex) + dir);
                return;
            }
            const found = await currentEpisodeList();
            if (found) openEpisodeAt(found.list, found.index + dir);
        } catch (ex) { console.error('[next/prev]', ex); }
    }

    // Quick menu (QuickMenu.js): Down while a video plays fullscreen. Its list of episodes is kept here so
    // picking one opens it from the same list.
    const [quickMenuOpen, setQuickMenuOpen] = useState(false);
    const [quickBlur, setQuickBlur] = useState(false);
    const [quickBlack, setQuickBlack] = useState(false);
    const [quickEps, setQuickEps] = useState(null);   // { list, index, names } of the playing series
    const [quickSubs, setQuickSubs] = useState(null); // subtitles for the video, null while loading
    const modalOpenRef = useRef(modalOpen);
    modalOpenRef.current = modalOpen;
    const fullscreen = useRemoteFullscreen();
    // Opened by Down or by the button beside the subtitles one.
    const openQuickMenu = () => {
        setQuickBlur(!!screenEffects.blur);
        setQuickBlack(!!screenEffects.black);
        setQuickSubs(null);
        setQuickMenuOpen(true);
        const src = videoSrcRef.current;
        findSubtitlesForVideo(src).then(list => { if (videoSrcRef.current === src) setQuickSubs(list); }).catch(() => setQuickSubs([]));
        currentEpisodeList().then(found => {
            if (videoSrcRef.current !== src) return;
            const name = (v) => { const n = String(libraryPath(v) || v).split('/').pop().replace(/\.[^.]+$/, ''); try { return decodeURIComponent(n); } catch { return n; } };
            setQuickEps(found ? { ...found, names: found.list.videos.map(name) } : null);
        }).catch(() => setQuickEps(null));
    };
    const openQuickMenuRef = useRef(openQuickMenu);
    openQuickMenuRef.current = openQuickMenu;
    useEffect(() => {
        if (quickMenuOpen) return; // the menu takes the keys while it's open
        const onKey = (e) => {
            if (e.key !== 'ArrowDown' && e.keyCode !== 40) return;
            // Only in fullscreen (real, or the CSS kind on iPhone/TV): outside it Down does nothing.
            if (!videoSrcRef.current || !isRemoteFullscreen() || Utils.hasActiveInput() || modalOpenRef.current) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            openQuickMenuRef.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [quickMenuOpen]);
    // Leaving fullscreen closes it.
    useEffect(() => {
        if (!quickMenuOpen) return;
        const check = () => { if (!isRemoteFullscreen()) setQuickMenuOpen(false); };
        document.addEventListener('fullscreenchange', check);
        const id = setInterval(check, 500); // the CSS fullscreen has no event
        return () => { document.removeEventListener('fullscreenchange', check); clearInterval(id); };
    }, [quickMenuOpen]);

    // The poll above is set up once, so it reads the current video through a ref.
    const videoSrcRef = useRef(videoSrc);
    useEffect(() => { videoSrcRef.current = videoSrc; }, [videoSrc]);
    // Same for the values the audio/subtitle commands adjust relative to their current value.
    const latestRef = useRef({});
    latestRef.current = { volume, syncConfig, fontConfig, time, duration, videoName, playing: playerState === 'play' };

    // Remote "mute" is volume 0, with the previous level remembered for unmuting — not the
    // player's own mute flag, which the scene filters (VideoFilter) set and clear on every tick
    // and would immediately undo.
    const toggleRemoteMute = () => {
        const current = latestRef.current.volume;
        const next = current > 0 ? 0 : (Number(localStorage.getItem('rc_prev_volume')) || 1);
        if (current > 0) localStorage.setItem('rc_prev_volume', String(current));
        setVolume(next);
        latestRef.current.volume = next; // several commands can apply before the next render
    };

    // Subtitles available for the current video, for the remote's subtitle picker.
    const remoteSubsRef = useRef([]);
    useEffect(() => {
        remoteSubsRef.current = [];
        if (!videoSrc) return;
        let cancelled = false;
        findSubtitlesForVideo(videoSrc).then(list => { if (!cancelled) remoteSubsRef.current = list; });
        return () => { cancelled = true; };
    }, [videoSrc]);

    const selectRemoteSubtitle = (name) => {
        if (!name) { dispatch(setSubtitle([])); dispatch(setSubtitleName('')); return; }
        const sub = remoteSubsRef.current.find(x => x.name === name);
        if (!sub) return;
        SrtClass.ReadFile(sub.url).then(records => {
            dispatch(setSubtitle(records));
            dispatch(setSubtitleName(sub.url));
        });
    };

    // Blur from the remote also mutes (the point is usually to hide a scene entirely), and turning
    // it back off restores the sound — but only if it was this that muted it.
    const toggleRemoteBlur = () => {
        const turningOn = !screenEffects.blur;
        window.dispatchEvent(new CustomEvent(SCREEN_EFFECT_EVENT, { detail: { effect: 'blur' } }));
        if (turningOn && latestRef.current.volume > 0) {
            toggleRemoteMute();
            localStorage.setItem('rc_blur_muted', '1');
        } else if (!turningOn && localStorage.getItem('rc_blur_muted') === '1') {
            localStorage.removeItem('rc_blur_muted');
            if (latestRef.current.volume === 0) toggleRemoteMute();
        }
    };

    const shiftSubtitles = (delta) => {
        const cfg = latestRef.current.syncConfig;
        const next = { ...cfg, subtitleDelay: Math.round((cfg.subtitleDelay + delta) * 100) / 100 };
        dispatch(setSettings_syncConfig(next));
        latestRef.current.syncConfig = next; // several commands can apply before the next render
    };

    // Subtitle look, set from the remote (absolute values, like the volume slider).
    const setSubtitleStyle = (patch) => {
        const next = { ...latestRef.current.fontConfig, ...patch };
        dispatch(setSettings_fontConfig(next));
        latestRef.current.fontConfig = next;
    };

    // Escape leaves the CSS fullscreen, as it would real fullscreen.
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') exitPseudoFullscreen(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Remote control: a controller device (a phone paired via the home screen QR) sends commands
    // that this screen applies — same per-username command-queue model /remote/play already uses
    // for "open this content". Polled even with nothing loaded, since fullscreen and logout still
    // apply then; the playback commands just do nothing without a video. Controllers never poll:
    // they're the ones sending.
    const lastControlTs = useRef(Number(sessionStorage.getItem('__lastControlTs') || 0));
    // False until this tab's first poll has come back (unless it already handled commands before
    // a reload) — see the skip on the first poll below.
    const controlPrimed = useRef(!!lastControlTs.current);
    useEffect(() => {
        if (isController()) return;
        const domain = localStorage.getItem('domain');
        if (!domain) return;
        // Applies remote commands, oldest first, and reports the result to the remotes at once.
        const applyCmds = (cmds) => {
        for (const cmd of cmds) {
            // Already applied (it came over the live link while this fetch was on its way).
            if (cmd.timestamp <= lastControlTs.current) continue;
            lastControlTs.current = cmd.timestamp;
            sessionStorage.setItem('__lastControlTs', String(cmd.timestamp));
            // Commands are queued per-account, not per-device — a device that sent one
            // itself mustn't apply it too (including "stop", which reloads the page).
            if (cmd.sourceSession && cmd.sourceSession === sessionStorage.getItem('__sessionId')) continue;
            // Staleness is enforced server-side, against the one server clock, not here
            // against this device's own (often wrong, on a TV box) clock.
            const hasVideo = !!videoSrcRef.current;
            switch (cmd.action) {
                case 'play': if (hasVideo) setPlayerState('play'); break;
                case 'pause': if (hasVideo) setPlayerState('pause'); break;
                case 'seek': if (hasVideo && typeof cmd.value === 'number') setTime(cmd.value); break;
                case 'seek-by': {
                    // Relative, so quick repeated taps on the remote add up instead of all
                    // landing on the same spot computed from its last status report.
                    if (!hasVideo || typeof cmd.value !== 'number') break;
                    const target = Math.max(0, latestRef.current.time + cmd.value);
                    setTime(target);
                    latestRef.current.time = target; // several can apply before the next render
                    break;
                }
                case 'next': if (hasVideo) openItemFromList(1); break;
                case 'prev': if (hasVideo) openItemFromList(-1); break;
                case 'fullscreen': toggleRemoteFullscreen(); break;
                case 'subtitle-shift': if (typeof cmd.value === 'number') shiftSubtitles(cmd.value); break;
                case 'black': window.dispatchEvent(new CustomEvent(SCREEN_EFFECT_EVENT, { detail: { effect: 'black' } })); break;
                case 'blur': toggleRemoteBlur(); break;
                case 'subtitle': selectRemoteSubtitle(typeof cmd.value === 'string' ? cmd.value : ''); break;
                case 'volume': if (typeof cmd.value === 'number') setVolume(Math.min(1, Math.max(0, cmd.value))); break;
                case 'mute': toggleRemoteMute(); break;
                case 'sub-size': if (typeof cmd.value === 'number') setSubtitleStyle({ size: clampFontSize(cmd.value) }); break;
                case 'sub-bg': if (typeof cmd.value === 'number') setSubtitleStyle({ transparency: clampOpacity(cmd.value) }); break;
                case 'sub-color': if (SUBTITLE_COLORS.some(c => c.value === cmd.value)) setSubtitleStyle({ color: cmd.value }); break;
                case 'player-config': {
                    let patch = null;
                    try { patch = sanitizeConfigPatch(JSON.parse(cmd.value)); } catch {}
                    if (patch && Object.keys(patch).length) dispatch(setPlayerConfig(patch));
                    break;
                }
                case 'tts': setTtsEnabled(cmd.value === 'on'); break;
                case 'tts-prefs': {
                    try { setTtsPrefs(JSON.parse(cmd.value)); } catch {}
                    break;
                }
                case 'stream-mode': if (typeof cmd.value === 'string') setStreamMode(cmd.value); break;
                // A remote asked this screen to test its connection; the result goes out with the status.
                case 'speed-test': if (speedTestState.result?.state !== 'running') runSpeedTest(domain); break;
                // The remote's Store, mirrored here ("Show on TV", common/browseMirror.js).
                case 'browse': receiveBrowse(typeof cmd.value === 'string' ? cmd.value : ''); break;
                case 'reload': {
                    // Pick up exactly where it was: the position is normally only saved
                    // every few seconds, and whether it was playing isn't saved at all.
                    const { videoName: name, time: t0, duration: d0, playing } = latestRef.current;
                    if (name && t0) StorageHelper.saveContentProgress({ videoName: name, time: t0, duration: d0 });
                    if (playing) sessionStorage.setItem('rc_resume_play', '1');
                    window.location.reload();
                    break;
                }
                case 'logout': {
                    const { debugLog } = require('../../common/auth');
                    debugLog('Screen applying remote logout', { cmdAge: 'ts ' + cmd.timestamp, lastHandled: lastControlTs.current });
                    const t = getToken();
                    if (t) fetch(`${domain}/api/v1/remote/play`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` }, keepalive: true }).catch(() => {});
                    clearAuth();
                    window.history.replaceState({}, '', window.location.origin + window.location.pathname);
                    window.location.reload();
                    break;
                }
                case 'stop': {
                    const t = getToken();
                    if (t) {
                        fetch(`${domain}/api/v1/remote/play`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }).catch(() => {});
                    }
                    // A navigation differing from the current URL only by its hash is a
                    // same-document fragment navigation and never actually reloads — with or
                    // without an explicit reload() right after (that races it and can just
                    // reload the still-hash-bearing page instead). history.replaceState makes
                    // the hash-free URL the one on the address bar first, so reload() re-fetches
                    // against that.
                    window.history.replaceState({}, '', window.location.origin + window.location.pathname);
                    window.location.reload();
                    break;
                }
                default: break;
            }
            if (cmd.action === 'logout' || cmd.action === 'stop' || cmd.action === 'reload') break; // page is reloading
        }
            setTimeout(() => pushStatusRef.current?.(), 120);
        };
        const pollOnce = async (signal) => {
            if (!getToken()) return; // signed out: nothing to authenticate the poll with
            try {
                const res = await controlFetch(`/api/v1/remote/control?after=${lastControlTs.current}${ownQuery('&')}`, { signal });
                if (!res.ok) return;
                const cmds = await res.json();
                if (!Array.isArray(cmds)) return;
                // A screen that's just opened skips whatever is already queued on its first poll
                // — those commands were sent before it was here to receive them.
                if (!controlPrimed.current) {
                    controlPrimed.current = true;
                    if (cmds.length) {
                        lastControlTs.current = cmds[cmds.length - 1].timestamp;
                        sessionStorage.setItem('__lastControlTs', String(lastControlTs.current));
                    }
                    return;
                }
                applyCmds(cmds);
            } catch (e) { console.error('[remote control] poll err', e); }
        };
        // At once when the server says a command is waiting (common/remoteLink.js), else every
        // 0.8 s while that link is down. One request at a time: when the server is slow,
        // overlapping polls piled up and took the browser's few connections to it away from the
        // video stream.
        // A command that comes with its nudge is applied straight away — one trip from the remote
        // to here instead of three. If one before it might have been missed (it's newer than the
        // last one handled here), or it's the first since opening, the queue is fetched instead.
        const handle = (msg) => {
            const cmd = msg?.cmd;
            if (!cmd || !controlPrimed.current) return false;
            if (cmd.timestamp <= lastControlTs.current) return true;
            if ((msg.prev || 0) > lastControlTs.current) return false;
            if (cmd.screen && cmd.screen !== screenId()) {
                // Another screen's: nothing to do, but nothing missed either.
                lastControlTs.current = cmd.timestamp;
                return true;
            }
            applyCmds([cmd]);
            return true;
        };
        return livePoll(pollOnce, { types: ['control'], fastMs: 800, handle });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Reports this device's live playback state so a controller device can show what's playing
    // and its progress, and render the correct play/pause icon, instead of guessing. Keeps the
    // latest values in a ref, synced every render, so the push interval below can stay on a
    // stable 2s cadence instead of restarting (and losing its timing) on every time-code tick.
    const statusRef = useRef(null);
    const pushStatusRef = useRef(null); // reports the status now (set by the push effect below)
    const lastShapeRef = useRef('');
    const lastTimeRef = useRef(0);
    useEffect(() => {
        statusRef.current = {
            videoName: videoSrc ? videoName : '', playing: playerState === 'play', currentTime: time, duration,
            volume, subtitleDelay: syncConfig.subtitleDelay, hasSubtitle: !!subtitleName,
            subtitle: subtitleBaseName(subtitleName),
            fontSize: fontConfig.size, subBg: fontConfig.transparency, subColor: fontConfig.color || 'white',
            playerConfig,
        };
        // Anything but the clock ticking (play/pause, volume, subtitles…), or a jump in position:
        // tell the remotes now rather than at the next regular report.
        const { currentTime: _t, ...rest } = statusRef.current;
        const shape = JSON.stringify(rest);
        const jumped = Math.abs((time || 0) - lastTimeRef.current) > 3;
        lastTimeRef.current = time || 0;
        if (shape !== lastShapeRef.current || jumped) {
            lastShapeRef.current = shape;
            pushStatusRef.current?.();
        }
    });

    // Screens report even with nothing loaded, so the remote can still change their settings;
    // a controller only reports while it's playing something itself.
    useEffect(() => {
        if (!videoSrc && isController()) return;
        const domain = localStorage.getItem('domain');
        if (!domain) return;
        let pushing = false; // one at a time, as with the poll above
        let again = false;   // a change came in meanwhile: report once more right after
        const push = () => {
            if (pushing) { again = true; return; }
            if (!getToken() || pushing) return;
            pushing = true;
            controlFetch('/api/v1/remote/status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // Black/blur are VideoPlayer state, which doesn't re-render this component, so
                // they're read fresh at push time rather than captured into statusRef.
                body: JSON.stringify({
                    ...statusRef.current,
                    screen: screenId(),
                    black: screenEffects.black,
                    blur: screenEffects.blur,
                    fullscreen: isRemoteFullscreen(),
                    streamMode: getStreamMode(),
                    tts: getTtsEnabled(), ttsStatus: ttsState.status, ttsPrefs: getTtsPrefs(), ttsLanguage: ttsState.language,
                    subtitles: remoteSubsRef.current.map(x => x.name),
                    speedTest: speedTestState.result,
                }),
            }).catch(() => {}).finally(() => { pushing = false; if (again) { again = false; push(); } });
        };
        pushStatusRef.current = push;
        push();
        const id = setInterval(push, 1200);
        return () => { clearInterval(id); if (pushStatusRef.current === push) pushStatusRef.current = null; };
    }, [videoSrc]);

    // The quick menu's entries (QuickMenu.js), from the player's current state.
    const quickItems = () => {
        const hasFilter = (filterRecords || []).length > 0;
        const filtersOn = hasFilter && !playerConfig?.ignoreFilters;
        const series = quickEps && quickEps.names.length > 1;
        const hasNext = series && quickEps.index < quickEps.names.length - 1;
        const delay = syncConfig.subtitleDelay || 0;
        const sizeAt = nearestSize(fontConfig.size || 40);
        const setSize = (i) => setSubtitleStyle({ size: SUB_SIZES[Math.min(SUB_SIZES.length - 1, Math.max(0, i))].size });
        const currentSub = (quickSubs || []).find(x => x.url === subtitleName);
        return [
            { key: 'mute', icon: volume === 0 ? <MdVolumeOff /> : <MdVolumeUp />, label: 'Mute', value: volume === 0 ? 'On' : 'Off', run: toggleRemoteMute },
            {
                key: 'blur', icon: quickBlur ? <MdBlurOn /> : <MdBlurOff />, label: 'Blur', value: quickBlur ? 'On' : 'Off',
                run: () => { window.dispatchEvent(new CustomEvent(SCREEN_EFFECT_EVENT, { detail: { effect: 'blur' } })); setQuickBlur(b => !b); },
            },
            {
                key: 'black', icon: <MdBrightness1 />, label: 'Black screen', value: quickBlack ? 'On' : 'Off',
                run: () => { window.dispatchEvent(new CustomEvent(SCREEN_EFFECT_EVENT, { detail: { effect: 'black' } })); setQuickBlack(b => !b); },
            },
            {
                key: 'filters', icon: filtersOn ? <MdFilterAlt /> : <MdFilterAltOff />, label: 'Scene filters',
                value: !hasFilter ? 'None' : filtersOn ? 'On' : 'Off', disabled: !hasFilter,
                run: () => dispatch(setPlayerConfig({ ignoreFilters: filtersOn })),
            },
            ...(hasNext ? [{
                key: 'next', icon: <MdSkipNext />, label: 'Next episode', value: `${quickEps.index + 2} / ${quickEps.names.length}`,
                run: () => { setQuickMenuOpen(false); openEpisodeAt(quickEps.list, quickEps.index + 1); },
            }] : []),
            ...(series ? [{ key: 'episodes', icon: <MdVideoLibrary />, label: 'Episodes', value: `${quickEps.index + 1} / ${quickEps.names.length}`, list: 'episodes' }] : []),
            {
                key: 'subtitles', icon: <MdSubtitles />, label: 'Subtitles', list: 'subtitles',
                value: !subtitleName ? 'Off' : subtitleLanguage(currentSub ? currentSub.name : subtitleName),
            },
            {
                key: 'timing', icon: <MdTimer />, label: 'Subtitle timing', value: delayLabel(delay), disabled: !subtitleName,
                adjust: (dir) => shiftSubtitles(dir * 0.5),
            },
            {
                key: 'size', icon: <MdFormatSize />, label: 'Subtitle size', value: SUB_SIZES[sizeAt].label,
                adjust: (dir) => setSize(nearestSize(latestRef.current.fontConfig.size || 40) + dir),
            },
        ];
    };
    // Auto-play: when an episode of a series ends, count down to the next one (NextEpisode.js).
    // The 'ended' event doesn't bubble, so it's caught on its way down.
    const [upNext, setUpNext] = useState(null); // { list, index, name } while the countdown shows
    useEffect(() => {
        const onEnded = (e) => {
            if (e.target?.tagName !== 'VIDEO' || !videoSrcRef.current) return;
            const src = videoSrcRef.current;
            currentEpisodeList().then(found => {
                if (!found || videoSrcRef.current !== src) return;
                const next = found.index + 1;
                if (next >= found.list.videos.length) return;
                const file = String(libraryPath(found.list.videos[next]) || found.list.videos[next]).split('/').pop().replace(/\.[^.]+$/, '');
                let name = file;
                try { name = decodeURIComponent(file); } catch {}
                setQuickMenuOpen(false);
                setUpNext({ list: found.list, index: next, name });
            }).catch(() => {});
        };
        document.addEventListener('ended', onEnded, true);
        return () => document.removeEventListener('ended', onEnded, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // Another video opened (or this one replayed) — the countdown no longer applies.
    useEffect(() => { setUpNext(null); }, [videoSrc]);
    useEffect(() => { if (upNext && playerState === 'play' && time < duration - 1) setUpNext(null); }, [upNext, playerState, time, duration]);
    const upNextCard = upNext && (
        <NextEpisode
            key={upNext.index}
            name={upNext.name}
            onPlay={() => { const u = upNext; setUpNext(null); openEpisodeAt(u.list, u.index); }}
            onCancel={() => setUpNext(null)}
        />
    );

    const quickMenu = quickMenuOpen && videoSrc && (
        <QuickMenu
            items={quickItems()}
            onClose={() => setQuickMenuOpen(false)}
            episodes={quickEps}
            onPickEpisode={(i) => openEpisodeAt(quickEps?.list, i)}
            subtitles={quickSubs}
            currentSubtitle={subtitleName}
            onPickSubtitle={(sub) => {
                if (!sub) { dispatch(setSubtitle([])); dispatch(setSubtitleName('')); return; }
                SrtClass.ReadFile(sub.url).then(records => { dispatch(setSubtitle(records)); dispatch(setSubtitleName(sub.url)); });
            }}
        />
    );

    // Nothing loaded: just the play button (it opens the current list's first item) — a seekbar,
    // skip buttons and volume for no content are only noise.
    const hasContent = !!videoSrc;

    const player_controls = !hasContent ? (
        <div className='main-controls'>
            <PlayIcon
                id="btn_play"
                alt='error'
                style={{ ...styleButton, color: 'white' }}
                onClick={onPlayClick}
                onPointerEnter={(e) => { mousein("Button"); e.stopPropagation(); }}
                onPointerLeave={(e) => { mouseout("Button"); e.stopPropagation(); }}
            />
        </div>
    ) : (
        <div className='main-controls'>
            {/* <MdReplay30 className='controls left' onClick={()=>{setTime(time-30)}} /> */}
            <MdSkipPrevious  className='controls left' onClick={(event) => { openItemFromList(-1); event.stopPropagation(); }} />
            <MdReplay10 className='controls left' onClick={(event) => { setTime(time - 10); event.stopPropagation(); }} />
            <MdReplay5 className='controls left' onClick={(event) => { setTime(time - 5); event.stopPropagation(); }} />
            <PlayIcon
                id="btn_play"
                // src={
                //     (playerState === 'pause') ?
                //         playicon : pauseicon
                // }
                alt='error'
                style={{ ...styleButton, color: 'white' }}
                onClick={onPlayClick}
                onPointerEnter={(e) => {
                    mousein("Button");
                    e.stopPropagation();
                }}
                onPointerLeave={(e) => {
                    mouseout("Button");
                    e.stopPropagation();
                }}
            />
            <MdForward5 className='controls right' onClick={(event) => { setTime(time + 5); event.stopPropagation(); }} />
            <MdForward10 className='controls right' onClick={(event) => { setTime(time + 10); event.stopPropagation(); }} />
            <MdSkipNext  className='controls right' onClick={(event) => { openItemFromList(1); event.stopPropagation(); }} />
            {/* <MdForward30 className='controls right' onClick={()=>{setTime(time+30)}} /> */}
        </div>
    );
    return (

        <div ref={ref}>
            {quickMenu}
            {upNextCard}
            <div style={style}>
                {onSpeedChange && videoSrc && (
                    <div className="speed-presets" onClick={e => e.stopPropagation()}>
                        {SPEED_PRESETS.map(s => (
                            <button
                                key={s}
                                className={`speed-btn${speedMulti === s ? ' speed-btn--active' : ''}`}
                                onClick={(e) => { onSpeedChange(s); e.stopPropagation(); }}
                            >
                                {s}x
                            </button>
                        ))}
                    </div>
                )}
                {hasContent && <>
                <div className='seekbar' style={seekbarStyle} ref={seekbar} onPointerDown={mousedown} onPointerUp={cleanDocEvents} onClick={e => e.stopPropagation()}>
                    {editorOpen && duration > 0 && (filterRecords || []).map((r, i) => (
                        <div key={i}
                            className={`seekbar-scene seekbar-scene--${r.Type}${r.Intensity === 'Uncertain' ? ' seekbar-scene--uncertain' : ''}${selectedFilter === r ? ' is-selected' : ''}`}
                            style={{ left: `${(r._from / duration) * 100}%`, width: `${Math.max(0, ((r._to - r._from) / duration) * 100)}%` }}
                            title={`${r.Type}${r.Intensity === 'Uncertain' ? ' (uncertain)' : ''}${Math.floor(r._from / 60)}:${String(Math.floor(r._from % 60)).padStart(2, '0')}–${Math.floor(r._to / 60)}:${String(Math.floor(r._to % 60)).padStart(2, '0')} — click to edit`}
                            onPointerDown={e => { e.stopPropagation(); pickFilterRecord(r); }}
                            onClick={e => e.stopPropagation()}
                        />
                    ))}
                    <div style={{ ...styleProgress, width: (progress * 100) + '%' }}>
                        <div style={styleHandle}
                            ref={seekbutton}
                            onPointerEnter={() => { mousein("Handle") }}
                            onPointerLeave={() => { mouseout("Handle") }}
                            onPointerDown={(e) => {
                                document.onpointermove = mouseMove;
                                document.onpointerup = cleanDocEvents;
                                document.onclick = e => e.stopPropagation()
                                e.stopPropagation();
                            }}
                            onClick={(e) => {
                                e.stopPropagation();
                            }}
                        />
                    </div>
                </div>
                <p ref={timeLabel} className='controltime' />
                </>}
                {player_controls}
                {hasContent && <>
                <MdSubtitles
                    id="subtitle-picker-toggle"
                    alt='error'
                    style={{
                        ...styleButton,
                        width: '38px',
                        height: '38px',
                        bottom: '14px',
                        position: 'absolute',
                        right: '50px',
                        color: showSubtitlePicker || subtitleName ? '#6c63ff' : 'white',
                        paintOrder: 'stroke fill',
                        strokeWidth: '20px',
                        stroke: 'black'
                    }}
                    onClick={toggleSubtitlePicker}
                    onPointerEnter={() => { mousein("Button") }}
                    onPointerLeave={() => { mouseout("Button") }}
                />
                {fullscreen && (
                    <MdTune
                        id="quick-menu-toggle"
                        title="Quick menu (↓)"
                        style={{
                            ...styleButton,
                            width: '38px',
                            height: '38px',
                            bottom: '14px',
                            position: 'absolute',
                            right: '100px',
                            color: quickMenuOpen ? '#6c63ff' : 'white',
                            paintOrder: 'stroke fill',
                            strokeWidth: '20px',
                            stroke: 'black'
                        }}
                        onClick={(e) => { e.stopPropagation(); setShowSubtitlePicker(false); if (quickMenuOpen) setQuickMenuOpen(false); else openQuickMenu(); }}
                        onPointerEnter={() => { mousein("Button") }}
                        onPointerLeave={() => { mouseout("Button") }}
                    />
                )}
                {showSubtitlePicker && (
                    <div className="subtitle-picker" onClick={e => e.stopPropagation()}>
                        {loadingSubs && <div className="subtitle-picker-item">Loading…</div>}
                        {!loadingSubs && (
                            <div className="subtitle-picker-item" onClick={clearSubtitleOption}>
                                Off
                            </div>
                        )}
                        {!loadingSubs && subtitleOptions.length === 0 && (
                            <div className="subtitle-picker-item subtitle-picker-item--empty">No subtitles found</div>
                        )}
                        {!loadingSubs && subtitleOptions.map(sub => (
                            <div
                                key={sub.url}
                                className={`subtitle-picker-item${subtitleName === sub.url ? ' subtitle-picker-item--active' : ''}`}
                                onClick={() => selectSubtitleOption(sub.url)}
                            >
                                {sub.name}
                            </div>
                        ))}
                    </div>
                )}
                <GiExpand
                    id="full-screen"
                    alt='error'
                    style={{
                        ...styleButton,
                        width: '38px',
                        height: '38px',
                        bottom: '14px',
                        position: 'absolute',
                        right: '0',
                        color: 'white',
                        paintOrder: 'stroke fill',
                        strokeWidth: '20px',
                        stroke: 'black'
                    }}
                    onClick={(e) => {
                        onFullscreen();
                        e.stopPropagation();
                    }}
                    onPointerEnter={() => { mousein("Button") }}
                    onPointerLeave={() => { mouseout("Button") }}
                />
                </>}
            </div>
            {hasContent && <div className='controls-volume' style={styleAudio}>
                <Slider
                    value={volume * 100}
                    mute={isMute}
                    setValue={
                        (v) => {
                            setVolume(v);
                        }
                    } />
            </div>}
        </div>
    );
}

const mapStateToProps = state => {
    return {
        time: selectTime(state),
        duration: selectDuration(state),
        playerState: selectPlayerState(state),
        volume: selectVolume(state),
        isMute: selectMute(state),
        modalOpen: selectModalOpen(state),
        videoName: selectVideoName(state),
    };
};

export default connect(mapStateToProps, { setTime, setPlayerState, setPlayerState, setVolume })(VideoControls);
