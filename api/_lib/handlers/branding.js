import { getAdminDb } from '../firebaseAdmin.js';
import { LOGO } from '../publicSeo.js';

let cached;
let expires = 0;
let pending;
export function validBrandingUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
export function sizedIcon(value, size) {
  const url = new URL(validBrandingUrl(value) || LOGO);
  if (url.hostname === 'res.cloudinary.com' && url.pathname.includes('/image/upload/')) {
    url.pathname = url.pathname.replace('/image/upload/', '/image/upload/c_pad,b_transparent,w_' + size + ',h_' + size + ',f_png/');
  }
  return url.href;
}
export async function readBranding(getDb = getAdminDb) {
  if (cached && Date.now() < expires) return cached;
  if (!pending) pending = Promise.resolve().then(async () => {
    try {
      const snapshot = await getDb().collection('app_assets').doc('current_branding').get();
      const assets = snapshot.data();
      const icon = validBrandingUrl(assets?.app_icon_url) || LOGO;
      const headerIcon = validBrandingUrl(assets?.app_header_icon_url) || icon;
      cached = { icon, headerIcon };
      expires = Date.now() + 60_000;
      return cached;
    } catch (error) {
      console.warn('Branding read unavailable:', error.message);
      return cached || { icon: LOGO, headerIcon: LOGO };
    }
  }).finally(() => { pending = undefined; });
  return pending;
}
export async function brandingIcon(req, res) {
  if (!['GET','HEAD'].includes(req.method)) return res.status(405).end();
  const size = [32, 180, 192, 512].includes(Number(req.query?.size)) ? Number(req.query.size) : 512;
  const { icon, headerIcon } = await readBranding();
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, must-revalidate');
  res.setHeader('Location', sizedIcon(size === 32 ? headerIcon : icon, size));
  return res.status(302).end();
}
export async function brandingManifest(req, res) {
  if (!['GET','HEAD'].includes(req.method)) return res.status(405).end();
  const { icon } = await readBranding();
  const manifest = {
    name: 'CityEve | سيتي إيف', short_name: 'CityEve',
    description: 'أهم تطبيق لجميع أنواع الحفلات في مصر، دليلك لحفلات لاتيني وكورسات الرقص',
    start_url: '/', scope: '/', display: 'standalone',
    share_target: {
      action: '/share-receipt', method: 'POST', enctype: 'multipart/form-data',
      params: { files: [{ name: 'receipt', accept: ['image/jpeg', 'image/png', 'image/webp'] }] }
    },
    background_color: '#0a0a0a', theme_color: '#f59e0b', orientation: 'portrait-primary',
    icons: [192,512].map(size => ({src: sizedIcon(icon,size), sizes: size+'x'+size, type:'image/png', purpose:'any'})),
    categories: ['entertainment','lifestyle','music','events']
  };
  res.setHeader('Cache-Control','public, max-age=0, s-maxage=60, must-revalidate');
  res.setHeader('Content-Type','application/manifest+json; charset=utf-8');
  return res.status(200).send(JSON.stringify(manifest));
}
