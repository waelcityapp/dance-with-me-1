import { marketingLink } from '../../../shared/adReporting.js';
import { sendUnavailableLink } from '../adTrackingLinks.js';
import { admin, getAdminDb } from '../firebaseAdmin.js';
import { SITE_URL } from '../publicSeo.js';

const clickParameters = [
  'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'ttclid', 'twclid', 'li_fat_id',
  'sccid', 'utm_id', 'utm_content', 'utm_term',
];

function decodeCampaignCode(code) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(code)) return null;
  const id = Buffer.from(code, 'base64url');
  return id.length === 16 && id.toString('base64url') === code ? id.toString('hex') : null;
}

export function createMarketingRedirectHandler(getDb = getAdminDb) {
  return async function marketingRedirect(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).end();
    }

    const campaignId = decodeCampaignCode(req.params?.code ?? req.query?.code);
    if (!campaignId) return sendUnavailableLink(res, 404);

    try {
      const field = new admin.firestore.FieldPath('campaigns', campaignId);
      const createdAt = new admin.firestore.FieldPath('campaigns', campaignId, 'createdAt');
      const snapshot = await getDb().collection('ad_reports').where(createdAt, '>', 0).select(field).limit(2).get();
      if (snapshot.size !== 1) return sendUnavailableLink(res, 404);
      const [report] = snapshot.docs;
      const stored = report.get(field);
      if (stored?.deleting) return sendUnavailableLink(res, 404);
      const campaign = { ...stored, id: campaignId };
      const url = new URL(marketingLink(SITE_URL, report.id, campaign));
      for (const key of clickParameters) {
        const value = req.query?.[key];
        if (typeof value === 'string' && value && value.length <= 512) url.searchParams.set(key, value);
      }
      // A relative destination keeps production and preview on their own host.
      res.setHeader('Location', url.pathname + url.search);
      return res.status(302).end();
    } catch (error) {
      console.error('Marketing link lookup failed:', error.message);
      return res.status(503).send('تعذّر فتح الرابط مؤقتًا · Link temporarily unavailable');
    }
  };
}

export default createMarketingRedirectHandler();
