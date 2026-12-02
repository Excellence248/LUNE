import { defineHandler } from 'nitro';
import { getViewer } from '../../../utils/auth';
import { DIRECT_VIDEO_MAX, SERVER_UPLOAD_MAX, blobEnabled } from '../../../utils/media';

// What uploads the app allows right now. `direct` is true once a Blob store is connected: videos up to
// maxVideoBytes can then go straight from the phone to Blob. `prefix` is where the signed-in member's own
// large videos must be stored.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'no-store');
  const direct = await blobEnabled();
  const viewer = direct ? await getViewer(event).catch(() => null) : null;
  return {
    direct: direct && !!viewer,
    maxVideoBytes: direct && viewer ? DIRECT_VIDEO_MAX : SERVER_UPLOAD_MAX,
    prefix: direct && viewer ? `videos/${viewer.profile.id}/` : null,
  };
});
