import React, { useMemo, useState, useRef, useEffect } from 'react'
import StorageHelper from '../../Helpers/StorageHelper'
import { imdbRating } from '../../common/imdb'
import { FaEye, FaFilter, FaPlayCircle, FaPencilAlt, FaDownload, FaTrash, FaClosedCaptioning } from 'react-icons/fa'
import { MdVideoLibrary, MdFavorite, MdFavoriteBorder, MdAutoAwesome, MdFilterAlt, MdSubtitles, MdTranslate } from 'react-icons/md'


const LONG_PRESS_MS = 500;

// An episode's file name, readable: no folder, extension or dots ("Show.S02E02.Moulin.Rouge.1080p…").
const episodeLabel = (name) => name.split('/').pop().replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim();

function FileRecord({ imgSrc, title, filter, isMultiEpisode, episodeCount, hasProgress: hasProgressProp, video, copy, focused, focusRef, isFavorite, onToggleFavorite, onRename, onDownload, onSearchSubtitle, onDelete, onAskAI, onGenerateFilter, onGenerateSubtitles, onConvert, aiFilterProgress, onImdb, imdbFile, draggable, onDragStart, dropTarget, folderKey, picked, onLongPress, translated, matchedEpisodes }) {
    const [rating, setRating] = useState(null);
    useEffect(() => {
        if (!folderKey) return;
        let alive = true;
        imdbRating(folderKey, imdbFile).then(r => { if (alive) setRating(r?.rating ? r : null); });
        return () => { alive = false; };
    }, [folderKey, imdbFile]);

    const parts = title?.split("/");
    const localTitle = parts?.length > 1 ? parts[parts.length - 1] : title;
    const [editing, setEditing] = useState(false);
    const [editValue, setEditValue] = useState('');
    const inputRef = useRef(null);
    const hasProgress = useMemo(() => {
        if (hasProgressProp) return true;
        if (!video) return false;
        const fileName = video.split('/').reverse()[0];
        return StorageHelper.getContentProgress({ videoName: fileName }) > 0;
    }, [video, hasProgressProp]);

    const startEdit = e => {
        e.stopPropagation();
        setEditValue(localTitle);
        setEditing(true);
        setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
    };

    const commitRename = e => {
        e.stopPropagation();
        const name = editValue.trim();
        setEditing(false);
        if (name && name !== localTitle) onRename?.(name);
    };

    const onKeyDown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') commitRename(e);
        if (e.key === 'Escape') setEditing(false);
    };

    // Long press: selects the card (its buttons show only then; on a remote it's also outlined on
    // the TV) — held still for LONG_PRESS_MS. The click that follows the finger lifting is
    // swallowed, so it doesn't also open the title. Right-click does the same with a mouse.
    const press = useRef(null);
    const longPressed = useRef(false);
    // One long press, once: on a phone the browser also fires contextmenu for it (≈ the same
    // moment as the timer), and both toggling flipped the selection straight back.
    const lastFired = useRef(0);
    const pointerType = useRef('');
    const fire = () => {
        const now = Date.now();
        if (now - lastFired.current < 800) return;
        lastFired.current = now;
        longPressed.current = true;
        navigator.vibrate?.(30);
        onLongPress();
    };
    const endPress = () => { if (press.current) { clearTimeout(press.current.timer); press.current = null; } };
    useEffect(() => endPress, []);
    const pressHandlers = onLongPress ? {
        onPointerDown: (e) => {
            pointerType.current = e.pointerType;
            if (e.button > 0) return;
            endPress();
            longPressed.current = false;
            const timer = setTimeout(() => { press.current = null; fire(); }, LONG_PRESS_MS);
            press.current = { timer, x: e.clientX, y: e.clientY };
        },
        onPointerMove: (e) => {
            const p = press.current;
            if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) endPress(); // scrolling
        },
        onPointerUp: endPress,
        onPointerCancel: endPress,
        onPointerLeave: endPress,
        onContextMenu: (e) => {
            e.preventDefault();
            endPress();
            fire();
            // A mouse's right-click has no click after it to swallow (a finger lifting does).
            if (pointerType.current === 'mouse') longPressed.current = false;
        },
    } : {};
    const onCardClick = (e) => {
        if (longPressed.current) { longPressed.current = false; e.stopPropagation(); return; }
        if (!editing) copy?.(e);
    };

    return (
        <div ref={focusRef} className={`file-record2${focused ? ' file-record2--focused' : ''}${picked ? ' file-record2--picked' : ''}${onLongPress ? ' file-record2--pressable' : ''}${dropTarget ? ' file-record2--drop-target' : ''}`} onClick={onCardClick} draggable={draggable} onDragStart={onDragStart} data-cardfolder={folderKey} {...pressHandlers}>
            <div className="file-record2-image-wrap">
                {imgSrc
                    ? <img src={imgSrc} alt={localTitle} draggable={false} loading="lazy" decoding="async" />
                    : <div className="file-record2-no-image"><FaPlayCircle /></div>
                }
                <button
                    className={`file-record2-star${isFavorite ? ' file-record2-star--active' : ''}`}
                    onClick={e => { e.stopPropagation(); onToggleFavorite?.(); }}
                    title={isFavorite ? 'Unpin' : 'Pin'}
                >
                    {isFavorite ? <MdFavorite /> : <MdFavoriteBorder />}
                </button>
                {rating && (
                    <span className="file-record2-rating" title={`IMDb ${rating.rating.toFixed(1)} (${rating.votes.toLocaleString()} votes)`}>
                        <span className="file-record2-rating-logo">IMDb</span>
                        {rating.rating.toFixed(1)}
                    </span>
                )}
                <div className="file-record2-badges">
                    {filter && (
                        <span className="badge badge-filter" title="Scene filter available">
                            <FaFilter />
                        </span>
                    )}
                    {translated && (
                        <span className="badge badge-translated" title="Arabic subtitles">
                            <MdTranslate />
                        </span>
                    )}
                    {hasProgress && (
                        <span className="badge badge-progress" title="In progress">
                            <FaEye />
                        </span>
                    )}
                    {aiFilterProgress !== undefined && aiFilterProgress !== null && (
                        <span className="badge badge-ai-filter" title="AI is generating the filter">
                            AI {Math.round(aiFilterProgress * 100)}%
                        </span>
                    )}
                    {isMultiEpisode && (
                        <span className="badge badge-episodes" title="Multiple episodes">
                            <MdVideoLibrary />
                            {episodeCount > 0 && <span className="badge-count">{episodeCount}</span>}
                        </span>
                    )}
                </div>
            </div>
            <div className="file-record2-footer">
                {editing ? (
                    <input
                        ref={inputRef}
                        className="file-record2-rename-input"
                        value={editValue}
                        onChange={e => setEditValue(e.target.value)}
                        onKeyDown={onKeyDown}
                        onBlur={commitRename}
                        onClick={e => e.stopPropagation()}
                    />
                ) : (
                    <>
                        <span className="file-record2-title">{localTitle}</span>
                        {matchedEpisodes?.length > 0 && (
                            <span className="file-record2-match" title={matchedEpisodes.map(episodeLabel).join('\n')}>
                                <MdVideoLibrary />
                                <span className="file-record2-match-name">{episodeLabel(matchedEpisodes[0])}</span>
                                {matchedEpisodes.length > 1 && <b> +{matchedEpisodes.length - 1}</b>}
                            </span>
                        )}
                        {(onAskAI || onImdb || onGenerateFilter || onGenerateSubtitles || onConvert || onDownload || onSearchSubtitle || onRename || onDelete) && (
                            <div className="file-record2-actions">
                                {onAskAI && (
                                    <button
                                        className="file-record2-action-btn file-record2-ai-btn"
                                        onClick={e => { e.stopPropagation(); onAskAI(); }}
                                        title="Ask AI about this (subtitles, translation…)"
                                    >
                                        <MdAutoAwesome />
                                    </button>
                                )}
                                {onImdb && (
                                    <button
                                        className="file-record2-action-btn file-record2-imdb-btn"
                                        onClick={e => { e.stopPropagation(); onImdb(); }}
                                        title="Open on IMDb"
                                    >
                                        IMDb
                                    </button>
                                )}
                                {onGenerateFilter && (
                                    <button
                                        className="file-record2-action-btn"
                                        onClick={e => { e.stopPropagation(); onGenerateFilter(); }}
                                        title={isMultiEpisode ? 'Generate filters for all episodes (AI: nudity & sex scenes)' : 'Generate filter (AI: nudity & sex scenes)'}
                                    >
                                        <MdFilterAlt />
                                    </button>
                                )}
                                {onGenerateSubtitles && (
                                    <button
                                        className="file-record2-action-btn"
                                        onClick={e => { e.stopPropagation(); onGenerateSubtitles(); }}
                                        title={isMultiEpisode ? 'Generate subtitles for all episodes (AI speech transcription)' : 'Generate subtitles (AI speech transcription)'}
                                    >
                                        <MdSubtitles />
                                    </button>
                                )}
                                {onConvert && (
                                    <button
                                        className="file-record2-action-btn file-record2-convert-btn"
                                        onClick={e => { e.stopPropagation(); onConvert(); }}
                                        title={isMultiEpisode ? 'Convert the .mkv episodes to MP4' : 'Convert to MP4'}
                                    >
                                        MP4
                                    </button>
                                )}
                                {onDownload && (
                                    <button
                                        className="file-record2-action-btn"
                                        onClick={e => { e.stopPropagation(); onDownload(); }}
                                        title="Download into this folder"
                                    >
                                        <FaDownload />
                                    </button>
                                )}
                                {onSearchSubtitle && (
                                    <button
                                        className="file-record2-action-btn"
                                        onClick={e => { e.stopPropagation(); onSearchSubtitle(); }}
                                        title="Search subtitles"
                                    >
                                        <FaClosedCaptioning />
                                    </button>
                                )}
                                {onRename && (
                                    <button
                                        className="file-record2-action-btn"
                                        onClick={startEdit}
                                        title="Rename"
                                    >
                                        <FaPencilAlt />
                                    </button>
                                )}
                                {onDelete && (
                                    <button
                                        className="file-record2-action-btn file-record2-delete-btn"
                                        onClick={e => { e.stopPropagation(); onDelete(); }}
                                        title="Delete folder"
                                    >
                                        <FaTrash />
                                    </button>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    )
}

export default React.memo(FileRecord);
