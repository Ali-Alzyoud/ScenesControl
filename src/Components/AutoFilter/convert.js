// Client side of the MKV → MP4 converter (RemoteConnection utils/convert.js): turns an .mkv (or
// .avi/.mov) into an .mp4 next to it and removes the original once the new file is checked.
import { authFetch } from '../../common/auth';
import { useJobList } from './autoFilter';

export const CONVERT_EVENT = 'sc:convert-started';
export const isConvertible = (name) => /\.(mkv|avi|mov)$/i.test(String(name || ''));

// Starts converting one video (path under the library). Returns the job, or null when an .mp4
// of that name is already next to it.
export async function startConvert(domain, video) {
    const res = await authFetch(`${domain}/api/v1/files/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) return null;
    if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
    window.dispatchEvent(new Event(CONVERT_EVENT));
    return data;
}

export const cancelConvert = (domain, id) => authFetch(`${domain}/api/v1/files/convert/${id}`, { method: 'DELETE' });

export const useConvertJobs = (domain, options) => useJobList(domain, 'convert', CONVERT_EVENT, options);

export const CONVERT_STAGE_LABELS = {
    queued: 'Waiting for its turn',
    preparing: 'Reading the video',
    subtitles: 'Saving its subtitles',
    copying: 'Copying into MP4',
    encoding: 'Re-encoding to H.264',
    checking: 'Checking the new file',
};
