import { defineHandler } from 'nitro';
import { newsReady } from '../../utils/ready';
import { translateReady } from '../../utils/translate';

// Which newer features this site has switched on, so the app only shows buttons that work.
export default defineHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'public, max-age=60');
  const news = await newsReady();
  return { news, translate: news && translateReady() };
});
