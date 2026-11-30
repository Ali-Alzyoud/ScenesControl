// Share links (RemoteConnection routes/shares.js): https://<server>/s/<token> opens this app in a
// guest mode — just the shared titles in the normal player (components/ShareView), no sign-in. The
// token stands in for one on every file URL (?token=…), and the server only lets it reach the
// shared titles' own files, at the share's quality.
export const SHARE_TOKEN = (/^\/s\/([A-Za-z0-9_-]{16,})\/?$/.exec(window.location.pathname) || [])[1] || null;
export const isShareMode = () => !!SHARE_TOKEN;

let shareInfo = null; // GET /s/<token>/info, once loaded
export const setShareInfo = (info) => { shareInfo = info; };
export const getShareInfo = () => shareInfo;

const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
// A shared file's URL on this server: kind 'video' (the video itself) or 'static' (subtitles, filters, images).
export const shareFileUrl = (kind, path) =>
    path ? `${window.location.origin}/${kind}/${encPath(path)}?token=${SHARE_TOKEN}` : '';

// The subtitles of the shared title a library path belongs to, as the player's subtitle picker
// lists them ({ name, url, path }).
export const shareSubtitlesFor = (rel) => {
    const item = shareInfo?.items.find(i => rel.startsWith(`${i.folder}/`));
    return (item?.files || []).filter(f => f.type === 'SRT')
        .map(f => ({ name: f.name, url: shareFileUrl('static', `${item.folder}/${f.name}`), path: `${item.folder}/${f.name}` }));
};
