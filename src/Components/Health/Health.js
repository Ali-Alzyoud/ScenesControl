// "Server health" (admin, from the menu): the library drives, the Cloudflare tunnel, the GPU, the
// background jobs and the server itself, from RemoteConnection's /api/v1/health. Warnings for
// anything that needs attention come first. Refreshes itself while open.
import { useCallback, useEffect, useState } from 'react'
import { MdClose, MdSync, MdStorage, MdCloud, MdMemory, MdWork, MdDns, MdWarning, MdCheckCircle, MdBackup, MdPause } from 'react-icons/md'
import { authFetch } from '../../common/auth'
import './style.css'

const REFRESH_MS = 15000;
const REFRESH_BACKUP_MS = 4000; // while a backup runs

const bytes = (n) => {
    if (n == null) return '—';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};
const duration = (s) => {
    s = Math.floor(s || 0);
    const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
    return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const pct = (f) => `${Math.round((f || 0) * 100)}%`;
const when = (t) => {
    if (!t) return '—';
    const d = new Date(t);
    const mins = Math.round((t - Date.now()) / 60000);
    if (mins > 0 && mins < 60) return `in ${mins} min`;
    if (mins <= 0 && mins > -60) return mins === 0 ? 'just now' : `${-mins} min ago`;
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay ? `today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};
const TAB_STATUS = { waiting: 'waiting', copying: 'copying', done: '✓', skipped: 'skipped', error: '✕ failed', stopped: 'stopped' };

function BackupSection({ b, onRun, onStop, busy }) {
    const run = b.running;
    const last = b.lastRun;
    const ok = b.connected && !run && last?.ok;
    return (
        <Section icon={<MdBackup />} title="Backup" ok={run ? null : ok}>
            {!b.connected && <div className="health-row-sub is-bad">The backup drive isn't connected ({b.drive}).</div>}
            {run ? (
                <>
                    <div className="health-kv">
                        <span>Status</span>
                        <b>{run.paused ? <><MdPause className="health-inline-icon" /> Paused — a video is playing</> : `Backing up${run.step && run.step !== 'starting' && run.step !== 'data' ? ` ${run.step}` : '…'}`}</b>
                    </div>
                    <div className="health-kv"><span>Started</span><b>{when(run.startedAt)}{run.trigger === 'manual' ? ' (by hand)' : ''}</b></div>
                    {run.tabs.map(t => (
                        <div key={t.name} className="health-job">
                            <span>{t.name} — {t.status === 'copying' ? `${pct(t.percent)}${t.copied ? ` · ${bytes(t.copied)} copied` : ''}${t.speed && !run.paused ? ` · ${t.speed}` : ''}` : TAB_STATUS[t.status] || t.status}</span>
                            {t.status === 'copying' && <Bar fraction={t.percent} warnAt={2} />}
                        </div>
                    ))}
                    {run.paused && <div className="health-note">It carries on by itself 2 minutes after playback stops.</div>}
                </>
            ) : (
                <>
                    <div className="health-kv"><span>Last backup</span><b className={last && !last.ok ? 'is-bad' : ''}>{last ? `${when(last.finishedAt)} · ${last.ok ? 'finished' : 'did not finish'}` : 'never'}</b></div>
                    {last && !last.ok && last.errors?.length > 0 && <div className="health-job is-bad">✕ {last.errors.join(' · ')}</div>}
                    {last?.ok === false && b.lastSuccessAt && <div className="health-kv"><span>Last good backup</span><b>{when(b.lastSuccessAt)}</b></div>}
                    <div className="health-kv"><span>Next check</span><b>{b.nextRunAt ? when(b.nextRunAt) : 'soon'}</b></div>
                    <div className="health-note">Runs all the time: 10 minutes after anything in the library changes, and every {b.checkEveryMin || 60} minutes anyway. It pauses while a video plays.</div>
                </>
            )}
            {b.space && (
                <div className="health-row">
                    <div className="health-row-top"><span className="health-name">{b.drive}</span><span className="health-muted">ScenesBackup/</span></div>
                    <Bar fraction={1 - b.space.free / b.space.size} />
                    <div className="health-row-sub">{bytes(b.space.free)} free of {bytes(b.space.size)} · deleted files kept {b.keepDeletedDays} days</div>
                </div>
            )}
            <div className="health-actions">
                {run
                    ? <button className="health-btn" onClick={onStop} disabled={busy}>Stop backup</button>
                    : <button className="health-btn is-primary" onClick={onRun} disabled={busy || !b.connected}>Back up now</button>}
            </div>
        </Section>
    );
}

function Bar({ fraction, warnAt = 0.9 }) {
    const f = Math.max(0, Math.min(1, fraction || 0));
    return (
        <div className="health-bar">
            <div className={`health-bar-fill${f >= warnAt ? ' is-warn' : ''}`} style={{ width: `${Math.max(1, f * 100)}%` }} />
        </div>
    );
}

function Section({ icon, title, ok, children }) {
    return (
        <section className="health-section">
            <h3>{icon} {title} {ok != null && <span className={`health-dot ${ok ? 'is-ok' : 'is-bad'}`} />}</h3>
            {children}
        </section>
    );
}

export default function Health({ close }) {
    const [report, setReport] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const domain = localStorage.getItem('domain');

    const load = useCallback(async () => {
        if (!domain) return;
        setLoading(true);
        try {
            const res = await authFetch(`${domain}/api/v1/health`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
            setReport(data);
            setError('');
        } catch (e) {
            setError(e.message === 'Failed to fetch' ? 'Can\'t reach the server' : e.message);
        } finally {
            setLoading(false);
        }
    }, [domain]);

    const backupRunning = !!report?.backup?.running;
    useEffect(() => {
        load();
        const id = setInterval(load, backupRunning ? REFRESH_BACKUP_MS : REFRESH_MS);
        return () => clearInterval(id);
    }, [load, backupRunning]);

    const [busy, setBusy] = useState(false);
    const backupAction = async (action) => {
        if (action === 'stop' && !window.confirm('Stop the backup? What was copied so far is kept; the next one carries on from there.')) return;
        setBusy(true);
        try {
            const res = await authFetch(`${domain}/api/v1/backup/${action}`, { method: 'POST' });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server error (${res.status})`);
            await load();
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
    };

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [close]);

    // Tabs on the same drive share one bar.
    const disks = [];
    for (const d of report?.drives || []) {
        if (!d.connected) continue;
        const key = d.device || d.mountPoint;
        let disk = disks.find(x => x.key === key);
        if (!disk) disks.push(disk = { key, mountPoint: d.mountPoint, device: d.device, fsType: d.fsType, space: d.space, tabs: [] });
        disk.tabs.push(d);
    }
    const missing = (report?.drives || []).filter(d => !d.connected);
    const r = report;
    const jobGroups = r ? [['AI filters', r.jobs.filters], ['Subtitles', r.jobs.subtitles], ['MKV → MP4', r.jobs.convert]] : [];

    return (
        <div className="health-overlay" onClick={close}>
            <div className="health-modal" onClick={e => e.stopPropagation()}>
                <div className="health-header">
                    <span className="health-title">Server health</span>
                    {r && <span className="health-checked">checked {new Date(r.checkedAt).toLocaleTimeString()}</span>}
                    <button className="health-icon-btn" onClick={load} title="Check again" disabled={loading}><MdSync className={loading ? 'is-spinning' : ''} /></button>
                    <button className="health-icon-btn" onClick={close} title="Close"><MdClose /></button>
                </div>
                <div className="health-body">
                    {error && <div className="health-error">{error}</div>}
                    {!r && !error && <div className="health-empty">Checking…</div>}
                    {r && (
                        <>
                            {r.warnings.length ? (
                                <ul className="health-warnings">
                                    {r.warnings.map(w => <li key={w}><MdWarning /> {w}</li>)}
                                </ul>
                            ) : (
                                <div className="health-allgood"><MdCheckCircle /> Everything looks fine</div>
                            )}

                            {r.backup && <BackupSection b={r.backup} busy={busy} onRun={() => backupAction('run')} onStop={() => backupAction('stop')} />}

                            <Section icon={<MdStorage />} title="Library drives" ok={!missing.length && disks.every(d => (d.space?.fraction || 0) < 0.9)}>
                                {disks.map(d => (
                                    <div key={d.key} className="health-row">
                                        <div className="health-row-top">
                                            <span className="health-name">{d.mountPoint}</span>
                                            <span className="health-muted">{d.device} · {d.fsType}</span>
                                        </div>
                                        <Bar fraction={d.space?.fraction} />
                                        <div className="health-row-sub">
                                            {bytes(d.space?.free)} free of {bytes(d.space?.size)} ({pct(d.space?.fraction)} used)
                                            <span className="health-tabs">{d.tabs.map(t => `${t.name}${t.items != null ? ` (${t.items})` : ''}`).join(' · ')}</span>
                                        </div>
                                    </div>
                                ))}
                                {missing.map(d => (
                                    <div key={d.name} className="health-row is-bad">
                                        <div className="health-row-top">
                                            <span className="health-name">{d.name}</span>
                                            <span className="health-badge-bad">Not connected</span>
                                        </div>
                                        <div className="health-row-sub">{d.target}</div>
                                    </div>
                                ))}
                                {r.system?.space && (
                                    <div className="health-row">
                                        <div className="health-row-top"><span className="health-name">System disk</span><span className="health-muted">also holds data/</span></div>
                                        <Bar fraction={r.system.space.fraction} />
                                        <div className="health-row-sub">{bytes(r.system.space.free)} free of {bytes(r.system.space.size)}</div>
                                    </div>
                                )}
                            </Section>

                            <Section icon={<MdCloud />} title="Cloudflare tunnel" ok={r.tunnel.reachable && r.tunnel.service === 'active'}>
                                <div className="health-kv"><span>Service</span><b>{r.tunnel.service}</b></div>
                                <div className="health-kv"><span>Public address</span><b>{r.tunnel.url.replace(/^https?:\/\//, '')}</b></div>
                                <div className="health-kv"><span>Reachable from outside</span><b>{r.tunnel.reachable ? `Yes · ${r.tunnel.ms} ms` : `No${r.tunnel.error ? ` (${r.tunnel.error})` : ''}`}</b></div>
                            </Section>

                            {r.gpu && (
                                <Section icon={<MdMemory />} title="GPU" ok={r.gpu.temperature < 85}>
                                    <div className="health-kv"><span>Card</span><b>{r.gpu.name.replace(/^NVIDIA /, '')}</b></div>
                                    <div className="health-kv"><span>Temperature</span><b>{r.gpu.temperature}°C</b></div>
                                    <div className="health-kv"><span>In use</span><b>{pct(r.gpu.utilization)}{r.gpu.busy ? ' · AI job running' : ''}</b></div>
                                    <div className="health-kv"><span>Memory</span><b>{bytes(r.gpu.memoryUsed)} of {bytes(r.gpu.memoryTotal)}</b></div>
                                </Section>
                            )}

                            <Section icon={<MdWork />} title="Background jobs" ok={jobGroups.every(([, g]) => !g.failed.length)}>
                                {jobGroups.map(([label, g]) => (
                                    <div key={label} className="health-kv">
                                        <span>{label}</span>
                                        <b>{g.running.length ? `${g.running.length} running` : 'idle'}{g.queued ? ` · ${g.queued} waiting` : ''}{g.failed.length ? ` · ${g.failed.length} failed` : ''}</b>
                                    </div>
                                ))}
                                {jobGroups.flatMap(([label, g]) => g.running.map(j => (
                                    <div key={label + j.video} className="health-job">
                                        <span title={j.video}>{j.video.split('/').pop()}</span>
                                        <Bar fraction={j.progress} warnAt={2} />
                                    </div>
                                )))}
                                {jobGroups.flatMap(([label, g]) => g.failed.map(j => (
                                    <div key={'f' + label + j.video} className="health-job is-bad" title={j.message}>
                                        ✕ {j.video.split('/').pop()} — {j.message}
                                    </div>
                                )))}
                            </Section>

                            <Section icon={<MdDns />} title="Server">
                                <div className="health-kv"><span>Machine</span><b>{r.server.hostname} · up {duration(r.server.hostUptime)}</b></div>
                                <div className="health-kv"><span>App server</span><b>up {duration(r.server.uptime)} · {bytes(r.server.memory.process)} · Node {r.server.node}</b></div>
                                <div className="health-kv"><span>Load (1 / 5 / 15 min)</span><b>{r.server.load.map(l => l.toFixed(2)).join(' / ')} on {r.server.cpus} cores</b></div>
                                <div className="health-kv"><span>Memory</span><b>{bytes(r.server.memory.total - r.server.memory.free)} used of {bytes(r.server.memory.total)}</b></div>
                            </Section>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
