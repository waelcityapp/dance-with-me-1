# CityEve ad reporting

CityEve records views and click attempts in its existing `POST /api/ad-report` endpoint. Each record increments one general source and, when applicable, one campaign or sharing detail. Reports combine the same daily aggregates over 7 or 30 Cairo calendar days. A click may be recorded before sign-in or before a call, WhatsApp message or booking is completed.

## Attribution

- Tracked links apply to the event in the URL. Once validated, the most recent tracked link for that event takes precedence in the browser tab. A link without tracking does not clear it. A campaign ID that cannot be validated for that event leaves the previous attribution in place.
- A view requires at least 15% of the ad card or weekly promo banner to be visible in a foreground tab. Within that tab session the same event and attribution count once across multiple render surfaces and reloads. A different valid campaign or sharing method may count a separate view. A brief local reservation covers reloads while a request is in flight. Clicks count per action, independently from views and from whether the action completes.
- The tab stores only event IDs and source, campaign, sharing, or deduplication state in session storage. There are no persistent visitor identifiers. If storage is blocked, deduplication applies only to the current page. The counts can differ from unique visitors.
- WhatsApp, copied links and other apps use fixed parameters. The X button uses the same group as the native share sheet. The copy fallback uses the displayed copy link. Sharing or copying does not send a reporting request.
- A manually forwarded campaign URL retains its campaign attribution. The sharing buttons start from the clean public event URL. A platform may strip tags, and the native share sheet and clipboard do not reveal where links are posted. Use distinct campaign links for paid and organic distribution.

## Storage and permissions

- Existing fields and governorate counts in `ad_reports/{eventId}/days/{CairoDate}` stay readable. New `campaignCounts` and `shareCounts` fields are incremented atomically alongside the original dimensions. Older records have no new attribution assigned to them.
- Campaign definitions live in the event's parent `ad_reports/{eventId}` document. Creation requires existing report admin access. A transaction deduplicates normalized platform, source, medium and campaign name, then saves the creation language for consistent copies. Each ad can hold 60 campaigns. The source and campaign names are limited to 80 characters and custom platforms to 40.
- The public endpoint checks the event, validates campaign membership on the server, accepts a fixed set of actions and sharing sources, and skips known crawler and prefetch requests. Firestore rules deny direct browser access. This limits abuse and duplicate views within ordinary browser use. New browser requests carry a random ID for that HTTP request only. A bounded in-memory cache rejects reuse for up to 60 seconds on the same server instance before any Firestore operation. Older open tabs can continue sending the previous payload. Neither user identity nor device identifiers are retained, and the cache adds no database operations. The 60-link cap applies only to manual campaign creation. Headless and prefetch checks and replay rejection do not stop automation that sends fresh, browser-like requests or replays across different server instances.
- Preview can read reports after admin authorization. Hosted preview blocks campaign creation and counter writes because it shares the production Firebase project. The legacy Firestore view and analytics writers run only on CityEve's public hostnames. Use the demo emulators to test the full write flow.

## Firebase operations

| Operation | Before | After |
| --- | --- | --- |
| Share or copy a public link | 0 reads, 0 writes | 0 reads, 0 writes |
| General or automatic-share event | 1 event read, 1 aggregate write | 1 event read, 1 aggregate write |
| Event from a manual campaign | 1 event read, 1 aggregate write | 2 reads, 1 aggregate write |
| Load a report | Daily documents and existing admin authorization | Same reads plus 1 campaign-catalog read |
| Create a new campaign | Unavailable | 2 transaction reads, 1 catalog write on a successful first attempt |
| Submit an identical campaign again | Unavailable | 1 catalog read, 0 writes |
| Filter the loaded campaign report or recopy a saved link | Unavailable | 0 reads, 0 writes |

Authentication checks are unchanged in the production report flow. Transaction retries and rejected links followed by fallback attribution can add reads. Old and new detail counts share a daily document. This adds payload and index storage to that write and keeps the Firestore document write count unchanged. Hosting receives one recording request per accepted action in the ordinary flow. The implementation adds no external service.

## Isolated verification

```sh
node --test tests/adReporting.test.mjs
npm exec --yes --package=firebase-tools@14.27.0 -- firebase emulators:exec --config firebase.ad-report-test.json --project demo-cityeve-ad-reports --only firestore,auth 'node --test tests/adReporting.firestore.test.mjs'
npm run build
node --test tests/seo.test.mjs
```
