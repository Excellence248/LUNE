/** Client for this site's own /api. Cookies identify the signed-in member; nothing else is sent. */

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export const api = async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.message || `Request failed (${res.status})`, res.status, data?.code);
  return data as T;
};

const SMALL_UPLOAD = 4 * 1024 * 1024;

/** A video over 4 MB goes straight from the phone to Blob storage, then is registered with the server. */
const uploadLargeVideo = async (file: File): Promise<string> => {
  const { getMediaConfig } = await import('./mediaConfig');
  const config = await getMediaConfig();
  if (!config.direct || !config.prefix) throw new ApiError('Videos must be 4 MB or smaller.', 413);
  if (file.size > config.maxVideoBytes) throw new ApiError(`Videos can be up to ${Math.round(config.maxVideoBytes / 1048576)} MB.`, 413);
  const { upload } = await import('@vercel/blob/client');
  const extension = file.type === 'video/webm' ? 'webm' : file.type === 'video/quicktime' ? 'mov' : 'mp4';
  let blob: { url: string };
  try {
    blob = await upload(`${config.prefix}${crypto.randomUUID()}.${extension}`, file, {
      access: 'public', handleUploadUrl: '/api/media/direct', contentType: file.type, clientPayload: JSON.stringify({ size: file.size }),
      multipart: file.size > 10 * 1024 * 1024,
    });
  } catch (error) {
    throw new ApiError(error instanceof Error && error.message ? error.message : 'Your video could not be uploaded. Check your connection and try again.', 0);
  }
  return (await api<{ url: string }>('/api/media/finish', { method: 'POST', body: { url: blob.url } })).url;
};

/** Uploads a picture or video and returns its address, for a post, reply or profile. */
export const uploadImage = async (file: File) => {
  if (file.size > SMALL_UPLOAD && file.type.startsWith('video/')) return uploadLargeVideo(file);
  const res = await fetch('/api/media', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type }, body: file }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) throw new ApiError(data?.message || 'Your upload failed. Check your connection and try again.', res?.status ?? 0);
  return (data as { url: string }).url;
};

/** Runs `request` and returns null instead of throwing when the server answers 404. */
export const orNull = async <T>(request: Promise<T>) => {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
};

/** Sends a picture to a member (or, with base '/api/groups', to a group), with an optional caption. Returns the new message. */
export const uploadChatImage = async <T>(memberId: string, file: File, caption: string, replyTo?: string | null, base = '/api/messages'): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${base}/${memberId}/image`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type, ...(caption ? { 'X-Caption': encodeURIComponent(caption) } : {}), ...(replyTo ? { 'X-Reply-To': replyTo } : {}) },
      body: file,
    });
  } catch {
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.message || 'Your picture could not be sent. Please try again.', res.status, data?.code);
  return data as T;
};

/** Sends a recorded voice note to a member. Returns the new message (with its waveform and length). */
export const uploadVoice = async <T>(memberId: string, blob: Blob, durationMs: number, peaks: number[], replyTo?: string | null, base = '/api/messages'): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${base}/${memberId}/voice`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': blob.type || 'audio/webm', 'X-Duration-Ms': String(Math.round(durationMs)), 'X-Peaks': peaks.join(','), ...(replyTo ? { 'X-Reply-To': replyTo } : {}) },
      body: blob,
    });
  } catch {
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.message || 'Your voice message could not be sent. Please try again.', res.status, data?.code);
  return data as T;
};
