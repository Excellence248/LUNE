import { defineHandler } from 'nitro';
import { requireAdultViewer } from '../../../utils/auth';
import { iceServers } from '../../../utils/spaces';

// ICE servers for a one-to-one call: short-lived Cloudflare TURN credentials when the server has its
// TURN key (so calls connect on mobile data and strict Wi-Fi), else STUN only.
export default defineHandler(async (event) => {
  await requireAdultViewer(event);
  event.res.headers.set('Cache-Control', 'no-store');
  return { iceServers: await iceServers() };
});
