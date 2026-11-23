import React, { useCallback, useState, useRef, useEffect } from 'react'
import { FaSave, FaPlus, FaMinus, FaMendeley, FaChair, Fa500Px, FaSubscript, FaCloudUploadAlt, FaFolderOpen } from 'react-icons/fa'
import { connect, useDispatch, useSelector } from "react-redux";
import SrtClass from '../../common/SrtClass';
import { setSettings_syncConfig, setSubtitle, setSubtitleName } from '../../redux/actions';
import { getSyncConfig, selectSubtitle, selectSubtitleName, selectSubtitleSync, selectVideoName, selectVideoSrc } from '../../redux/selectors';
import { authFetch, getUser } from '../../common/auth';
import store from '../../redux/store';
import { libraryPath } from '../../common/episodes';
import { TRANSLATE_EVENT } from '../AutoFilter/translateJobs';

import './style.css'
import SubtitleRecord from './SubtitleRecord';
import SubtitleFiles from './SubtitleFiles';

const TRANSLATE_JOB_KEY = 'subtitleTranslateJob';

function SubtitleEditor(props) {
    const {
        subtitle,
        subtitleSync,
        subtitleName,
        setSubtitle,
        setSubtitleName
    } = props;

    const syncConfig = useSelector(getSyncConfig)
    const dispatch = useDispatch();
    const videoName = useSelector(selectVideoName);
    const videoSrc = useSelector(selectVideoSrc);
    const [reRender, setReRender] = useState(false);
    const checkBox = useRef(null);
    const [sourceLang, setSourceLang] = useState('en');
    const [targetLang, setTargetLang] = useState('ar');
    const [languages, setLanguages] = useState([{ code: 'en', name: 'English' }, { code: 'ar', name: 'Arabic' }]);
    const [saveToServer, setSaveToServer] = useState(false);
    const [savingTranslation, setSavingTranslation] = useState(false);

    useEffect(() => {
        const domain = localStorage.getItem('domain');
        if (!domain) return;
        authFetch(`${domain}/api/v1/translate/languages`)
            .then(res => res.ok ? res.json() : null)
            .then(data => { if (data?.languages?.length) setLanguages(data.languages); })
            .catch(() => {});
    }, []);

    // The delay/slope live only in syncConfig and are applied at render time, so the in-memory
    // records are still the original timings — bake the shift in (same mapping the editor rows
    // show: from * slope + delay) before writing, or a saved file comes out unshifted.
    const applySync = (records) => {
        const { subtitleDelay = 0, subtitleSlope = 1 } = syncConfig;
        const map = (t) => Math.max(0, Math.round(t * subtitleSlope + subtitleDelay * 1000));
        return records.map(r => ({ ...r, from: map(r.from), to: map(r.to) }));
    };

    const saveRemote = async () => {
        const domain = localStorage.getItem('domain');
        if (!domain) return;
        let filePath = null;
        // Overwrite the subtitle that's actually loaded — saving next to the video under its name
        // left the original untouched, so reopening the video loaded the old, unshifted file.
        // libraryPath accepts any address of the backend (LAN or Tailscale), not just this
        // device's domain, and drops the ?token=... query.
        if (subtitleName?.toLowerCase().startsWith('http')) {
            const rel = libraryPath(subtitleName, domain);
            if (rel) filePath = '/' + rel;
        }
        if (!filePath && videoSrc) {
            const rel = libraryPath(videoSrc, domain);
            if (rel) filePath = '/' + rel.replace(/\.[^/.]+$/, '.srt');
        }
        if (!filePath) {
            const input = window.prompt('Enter server path to save subtitle:', `/${videoName}.srt`);
            if (!input) return;
            filePath = input.startsWith('/') ? input : '/' + input;
        }
        const shifted = applySync(subtitle);
        const content = SrtClass.ToString(shifted);
        try {
            const res = await authFetch(`${domain}/api/v1/files/save`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filePath, content }),
            });
            if (res.ok) {
                // The shift now lives in the records themselves; keep it in syncConfig too and
                // it gets applied twice.
                setSubtitle(shifted);
                dispatch(setSettings_syncConfig({ ...syncConfig, subtitleDelay: 0, subtitleSlope: 1 }));
                if (inputSlopRef.current) inputSlopRef.current.value = (1).toFixed(5);
            }
            alert(res.ok ? 'Saved to server' : 'Save failed');
        } catch { alert('Save failed'); }
    };

    const saveItems = () => {
        const element = document.createElement("a");
        const file = new Blob([SrtClass.ToString(applySync(subtitle))], { type: 'text/plain' });
        element.href = URL.createObjectURL(file);

        const filename = videoName ? videoName.split('.').slice(0, -1).join('.') : "untitled";
        element.download = filename + ".srt";
        document.body.appendChild(element); // Required for this to work in FireFox
        element.click();
    }

    const sync = () => {
        if (subtitleRecords1.length == 1 && subtitleRecords2.length == 1) {
            const recordSrc = subtitleRecords1[0];
            const recordDst = subtitleRecords2[0];
            const time = (recordDst.from - recordSrc.from);
            dispatch(setSettings_syncConfig({
                ...syncConfig,
                subtitleDelay: time / 1000,
                subtitleSlope: 1,
            }));
            if (inputSlopRef.current) {
                inputSlopRef.current.value = syncConfig.subtitleSlope.toFixed(5);
            }
        } else if (subtitleRecords1.length == 2 && subtitleRecords2.length == 2) {
            const recordSrc1From = Math.min(subtitleRecords1[0].from, subtitleRecords1[1].from);
            const recordSrc2From = Math.max(subtitleRecords1[0].from, subtitleRecords1[1].from);
            const recordDst1From = Math.min(subtitleRecords2[0].from, subtitleRecords2[1].from);
            const recordDst2From = Math.max(subtitleRecords2[0].from, subtitleRecords2[1].from);
            const timeDurationSrc = Math.abs(recordSrc1From - recordSrc2From);
            const timeDurationDst = Math.abs(recordDst1From - recordDst2From);
            const slope = timeDurationDst / timeDurationSrc;
            const delay = recordDst1From - slope * recordSrc1From;
            dispatch(setSettings_syncConfig({
                ...syncConfig,
                subtitleDelay: delay / 1000,
                subtitleSlope: slope,
            }));
            if (inputSlopRef.current) {
                inputSlopRef.current.value = slope.toFixed(5);
            }
        } else {
            alert("Select 1 or 2 records to sync them")
        }
    }

    const slopeInc = () => {
        const slope = syncConfig.subtitleSlope + 0.05
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleSlope: slope,
            }
        ))
        if (inputSlopRef.current) {
            inputSlopRef.current.value = slope.toFixed(5);
        }
    }

    const slopeDec = () => {
        const slope = syncConfig.subtitleSlope - 0.01
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleSlope: slope,
            }
        ))
        if (inputSlopRef.current) {
            inputSlopRef.current.value = slope.toFixed(5);
        }
    }

    const slopeDecSmall = () => {
        const slope = syncConfig.subtitleSlope - 0.001
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleSlope: slope,
            }
        ))
        if (inputSlopRef.current) {
            inputSlopRef.current.value = slope.toFixed(5);
        }
    }

    const slopeDecSmallExtr = () => {
        const slope = syncConfig.subtitleSlope - 0.0001
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleSlope: slope,
            }
        ))
        if (inputSlopRef.current) {
            inputSlopRef.current.value = slope.toFixed(5);
        }
        
    }

    const [ratio, setRatio] = useState("1/1");
    
    const slopeChange = () => {
        let newRatio;
        let newSlope;
        if (ratio === "1/1") {
            newRatio = "24/25";
            newSlope = 24 / 25;
        } else if (ratio === "24/25") {
            newRatio = "25/24";
            newSlope = 25 / 24;
        } else {
            newRatio = "1/1";
            newSlope = 1;
        }
        setRatio(newRatio);
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleSlope: newSlope,
            }
        ))
        if (inputSlopRef.current) {
            inputSlopRef.current.value = newSlope.toFixed(5);
        }

    }

    const delayInc = () => {
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleDelay: syncConfig.subtitleDelay + 0.5,
            }
        ))
    }

    const delayDec = () => {
        dispatch(setSettings_syncConfig(
            {
                ...syncConfig,
                subtitleDelay: syncConfig.subtitleDelay - 0.5,
            }
        ))
    }

    const hasSyncSubtitleFile = !!(subtitleSync && subtitleSync.length > 0);
    const [subtitleRecords1, setSubtitleRecords1] = useState([]);
    const [subtitleRecords2, setSubtitleRecords2] = useState([]);
    const [showSubtitle, setShowSubtitle] = useState(false);
    const [showFiles, setShowFiles] = useState(false);


    const onCheckSubtitle1 = useCallback((record, checked) => {
        if (checked) {
            setSubtitleRecords1(prev => [...prev, record])
        } else {
            setSubtitleRecords1(subtitleRecords1.filter((item) => {
                return item.from != record.from
            }));
        }
    }, []);

    // Runs the batch translation over the current subtitle, reporting progress via onProgress.
    // Returns the translated records, or null if translation failed (an alert is shown either way).
    const runTranslate = async (onProgress) => {
        const domain = localStorage.getItem('domain');
        if (!domain) { alert('Set a domain in the menu before translating'); return null; }

        const newSubtitle = [...subtitle];
        // Large batches with the lines around them: the server translates with context, so a
        // sentence split across lines comes out right (and a film is ~15 requests, not ~75).
        const SIZE = 100;
        const CONTEXT = 6;
        // Taken up front: the records themselves get the translations as the loop goes.
        const original = subtitle.map((item) => item?.content?.join?.('\n') || '');
        for (let i = 0; i < subtitle.length; i += SIZE) {
            const items = subtitle.slice(i, i + SIZE);
            const texts = original.slice(i, i + SIZE);

            let translations;
            try {
                const res = await authFetch(`${domain}/api/v1/translate/batch`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        items: texts, source: sourceLang, target: targetLang,
                        before: original.slice(Math.max(0, i - CONTEXT), i),
                        after: original.slice(i + SIZE, i + SIZE + CONTEXT),
                    }),
                });
                if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Request failed (${res.status})`);
                ({ translations } = await res.json());
            } catch (error) {
                alert('Translate failed: ' + error.message);
                return null;
            }

            for (let it = 0; it < translations.length; it++) {
                const record = newSubtitle[i + it];
                const text = translations[it];
                if (checkBox.current.checked) {
                    record.content = [record.content?.join?.('\n'), text];
                } else {
                    record.content = [text];
                }
            }
            onProgress?.(newSubtitle, (i + items.length) / subtitle.length);
        }
        return newSubtitle;
    }

    // Translate + "Save" runs as a server job (RemoteConnection routes/translate.js): it carries on
    // and saves the file even if this browser is closed. The job is remembered here so a reopened
    // editor picks its progress back up, and loads the result if it's still on the same video.
    const [translateJob, setTranslateJob] = useState(() => {
        try { return JSON.parse(localStorage.getItem(TRANSLATE_JOB_KEY)) || null; } catch { return null; }
    });
    const rememberJob = (job) => {
        setTranslateJob(job);
        try {
            if (job) localStorage.setItem(TRANSLATE_JOB_KEY, JSON.stringify(job));
            else localStorage.removeItem(TRANSLATE_JOB_KEY);
        } catch {}
    };
    const videoSrcRef = useRef(videoSrc);
    videoSrcRef.current = videoSrc;

    useEffect(() => {
        if (!translateJob?.id) return;
        const domain = localStorage.getItem('domain');
        if (!domain) return;
        let stopped = false;
        let timer;
        setSavingTranslation(true);
        const poll = async () => {
            try {
                const res = await authFetch(`${domain}/api/v1/translate/jobs/${translateJob.id}`);
                if (stopped) return;
                if (res.status === 404) {
                    // Gone from the server (restarted, or finished long ago).
                    rememberJob(null);
                    setSavingTranslation(false);
                    return;
                }
                const job = res.ok ? await res.json() : null;
                if (job?.status === 'running') {
                    setReRender(job.progress);
                    timer = setTimeout(poll, 2000);
                    return;
                }
                if (job?.status === 'done') {
                    // Only shown here if this editor is still on the video it was started for.
                    if (job.records && libraryPath(videoSrcRef.current || '') === translateJob.video) {
                        store.dispatch(setSubtitle(job.records));
                        setSubtitleName(domain + '/static' + job.filePath);
                    }
                } else if (job) {
                    alert(job.message || 'Translate failed');
                }
                rememberJob(null);
                setSavingTranslation(false);
            } catch {
                if (!stopped) timer = setTimeout(poll, 5000);
            }
        };
        poll();
        return () => { stopped = true; clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [translateJob?.id]);

    const translate = async () => {
        const domain = localStorage.getItem('domain');
        if (saveToServer && !domain) { alert('Set a domain in the menu before translating'); return; }
        if (translateJob) return; // one at a time; its progress is on the button

        if (!saveToServer) {
            // Just for watching now: translated in place here, nothing saved.
            await runTranslate((newSubtitle, progress) => {
                store.dispatch(setSubtitle(newSubtitle));
                setReRender(progress);
            });
            return;
        }

        // Saved next to the loaded subtitle (else the video) as a new file for the target language —
        // "Movie.en.srt" -> "Movie.ar.srt" — never over the subtitle that was translated.
        // libraryPath decodes the path ("Stranger%20on%20the%20run" -> "Stranger on the run"; the
        // raw URL path once created a folder by that name) and accepts any address of the backend.
        const translatedPath = (rel) => '/' + rel.replace(/\.[^/.]+$/, '').replace(/\.[a-z]{2,3}$/i, '') + `.${targetLang}.srt`;
        let filePath = null;
        if (subtitleName?.toLowerCase().startsWith('http')) {
            const rel = libraryPath(subtitleName, domain);
            if (rel) filePath = translatedPath(rel);
        }
        if (!filePath && videoSrc) {
            const rel = libraryPath(videoSrc, domain);
            if (rel) filePath = translatedPath(rel);
        }
        if (!filePath) {
            const input = window.prompt('Enter server path to save subtitle:', `/${videoName}.srt`);
            if (!input) return;
            filePath = input.startsWith('/') ? input : '/' + input;
        }

        setSavingTranslation(true);
        setReRender(0);
        try {
            const res = await authFetch(`${domain}/api/v1/translate/jobs`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    records: subtitle.map(r => ({ from: r.from, to: r.to, content: r.content })),
                    source: sourceLang,
                    target: targetLang,
                    keepOriginal: !!checkBox.current?.checked,
                    filePath,
                }),
            });
            const job = await res.json().catch(() => null);
            if (!res.ok || !job?.id) throw new Error(job?.error || `Request failed (${res.status})`);
            rememberJob({ id: job.id, filePath, video: libraryPath(videoSrc || '') });
            window.dispatchEvent(new Event(TRANSLATE_EVENT)); // the Store's AI jobs panel lists it
        } catch (error) {
            alert('Translate failed: ' + error.message);
            setSavingTranslation(false);
        }
    }



    const onCheckSubtitle2 = useCallback(
        (record, checked) => {
            if (checked) {
                setSubtitleRecords2(prev => [...prev, record])
            } else {
                setSubtitleRecords2(subtitleRecords2.filter((item) => {
                    return item.from != record.from
                }));
            }
        },
        [],
    )

    const updateSlope = (event) => {
        try {
            const target = event.target;
            const value = eval(target.value);
            const num = Number(value);
            if(num > 0 && num < 10)
            dispatch(setSettings_syncConfig(
                {
                    ...syncConfig,
                    subtitleSlope: Number(num),
                }
            ))   
        } catch (error) {
            
        }
    }

    const inputSlopRef = useRef();
    useEffect(()=>{
        if (inputSlopRef.current) {
            inputSlopRef.current.value = syncConfig.subtitleSlope.toFixed(5);
        }
    },[])

    // Files: every subtitle next to the playing video (SubtitleFiles), not just the one it opened with.
    const showSubtitleFiles = () => setShowFiles(on => !on);

    const LoadSubtitle = (url) => {
       if (url.toLowerCase().startsWith('http')) {
        SrtClass.ReadFile(url).then((records) => {
          setSubtitle(records)
          setSubtitleName(url);
        });
      } else {
        setSubtitle([]);
        setSubtitleName("")
      }
    }


    const fileInputRef = useRef(null);
    const openLocalFile = (e) => {
        if (!e.target.files.length) return;
        SrtClass.ReadFile(URL.createObjectURL(e.target.files[0])).then((records) => {
            setSubtitle(records);
            setSubtitleName(e.target.files[0].name);
        });
        e.target.value = '';
    };

    return (
        <div className='editor-container'>
            <input ref={fileInputRef} type='file' accept='.srt,.ass,.ssa' style={{ display: 'none' }} onChange={openLocalFile} />
            <div className='container' onClick={() => fileInputRef.current.click()}>
                <FaFolderOpen className='middle' />
            </div>
            <div className='container' onClick={saveItems}>
                <FaSave className='middle' />
            </div>
            {getUser()?.role === 'admin' && (
                <div className='container' onClick={saveRemote}>
                    <FaCloudUploadAlt className='middle' />
                </div>
            )}
            <div className='container rect' onClick={()=>setShowSubtitle(!showSubtitle)}>
                <span className='middle'>{showSubtitle ? "Hide" : "Show"}</span>
            </div>
            <div className='container rect' onClick={showSubtitleFiles}>
                <span className='middle'>Files</span>
            </div>
            <br /><br />
            <div className='container small' onClick={delayInc}>
                <FaPlus className='middle' />
            </div>
            <span className='middle-text'>Delay {String(syncConfig.subtitleDelay.toFixed(2)).padStart(5, 0)}</span>
            <div className='container small' onClick={delayDec}>
                <FaMinus className='middle' />
            </div>
            <div className='container small' onClick={slopeInc}>
                <FaPlus className='middle' />
            </div>
            <span className='middle-text'>Slope</span>
            <input className='middle-text slope' onInput={updateSlope} ref={inputSlopRef}/>
            <div className='container small' onClick={slopeDec}>
                <FaMinus className='middle' />
            </div>
            <div className='container small' onClick={slopeDecSmall}>
                <FaMinus className='middle' />
            </div>
            <div className='container small' onClick={slopeDecSmallExtr}>
                <FaMinus className='middle' />
            </div>
            <div className='container small' onClick={slopeChange}>
                {ratio}
            </div>
                   <br /><br />
            <div className='container rect' onClick={sync}>
                <span className='middle'>Sync</span>
            </div>
            <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                {languages.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
            <span className='middle-text'>{'->'}</span>
            <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                {languages.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
            {getUser()?.role === 'admin' && (
                <>
                    <input type='checkbox' checked={saveToServer} onChange={(e) => setSaveToServer(e.target.checked)} />
                    <span className='middle-text'>Save</span>
                </>
            )}
            <div className='container rect' onClick={translate}>
                <span className='middle'>{savingTranslation ? `Translating…${(reRender * 100).toFixed(0)}%${translateJob ? ' (on the server)' : ''}` : 'Translate'}</span>
            </div>
            <br/>
            <br/>
            <input type='checkbox' ref={checkBox}/><span>Keep original subtitle when translate</span>
            <br/>
            <br/>
            {showFiles && (
                <SubtitleFiles
                    videoSrc={videoSrc}
                    videoName={decodeURIComponent(String(videoName || '').split('?')[0])}
                    subtitleName={subtitleName}
                    onLoad={(url) => LoadSubtitle(url)}
                    onUnload={() => { setSubtitle([]); setSubtitleName(''); }}
                    onClose={() => setShowFiles(false)}
                />
            )}
            {showSubtitle ? 
            <div className='table-container'>
                <table style={{ float: hasSyncSubtitleFile ? 'left' : 'unset', marginRight: '20px' }}>
                    <tr>
                        <th>From</th>
                        <th>To</th>
                        <th>Content</th>
                    </tr>
                    {
                        subtitle.map((record, index) => {
                            return <SubtitleRecord key={`${index}_${reRender}`} record={record} onCheck={onCheckSubtitle1} />
                        })
                    }
                </table>
                {hasSyncSubtitleFile &&
                    <table style={{ float: 'right' }}>
                        <tr>
                            <th>From</th>
                            <th>To</th>
                            <th>Content</th>
                        </tr>
                        {
                            subtitleSync.map((record, index) => {
                                return <SubtitleRecord record={record} dontChange={true} onCheck={onCheckSubtitle2} />
                            })
                        }
                    </table>}
            </div> : null}
        </div>
    )
}


const mapStateToProps = state => {
    const subtitle = selectSubtitle(state);
    const subtitleSync = selectSubtitleSync(state);
    const subtitleName = selectSubtitleName(state);
    return { subtitle, subtitleSync, subtitleName };
};

export default connect(mapStateToProps,
    {
        setSubtitle, setSubtitleName
    })(SubtitleEditor);
