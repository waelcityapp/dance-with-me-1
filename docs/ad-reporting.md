# CityEve ad reporting

CityEve records views and click attempts in its existing `POST /api/ad-report` endpoint. Each record increments one general source and, when applicable, one campaign or sharing detail. Reports combine the same daily aggregates over 7 or 30 Cairo calendar days. A click may be recorded before sign-in or before a call, WhatsApp message or booking is completed.

## Attribution

- Tracked links apply to the event in the URL. Once validated, the most recent tracked link for that event takes precedence in the browser tab. A link without tracking does not clear it. A well-formed campaign ID absent from the event and a disabled sharing method cannot record visits or clicks. A tab that receives `410` stops reporting for that tracking link without counting it under another source.
- A manual campaign opening counts when its landing page becomes visible in the foreground, independently of card filters and scroll position. Other visits require at least 15% of the ad card or weekly promo banner to be visible in a foreground tab. Historical campaign counts reflect the previous card visibility rule. Campaign openings continue to contribute to their source totals. Within that tab session the same event and attribution count once across multiple render surfaces and reloads. A different valid campaign or sharing method may count a separate view. A brief local reservation covers reloads while a request is in flight. Clicks count per action, independently from views and from whether the action completes.
- The tab stores only event IDs and source, campaign, sharing, or deduplication state in session storage. There are no persistent visitor identifiers. If storage is blocked, deduplication applies only to the current page. The counts can differ from unique visitors.
- WhatsApp, copied links and other apps use fixed parameters. The X button uses the same group as the native share sheet. The copy fallback uses the displayed copy link. Sharing or copying does not send a reporting request.
- A manually forwarded campaign URL retains its campaign attribution. The sharing buttons start from the clean public event URL. A platform may strip tags, and the native share sheet and clipboard do not reveal where links are posted. Use distinct campaign links for paid and organic distribution.

## Storage and permissions

- Existing fields and governorate counts in `ad_reports/{eventId}/days/{CairoDate}` stay readable. New `campaignCounts` and `shareCounts` fields are incremented atomically alongside the original dimensions. Older records have no new attribution assigned to them.
- Campaign definitions live in the event's parent `ad_reports/{eventId}` document. Creation requires existing report admin access. A transaction deduplicates normalized platform, source, medium and campaign name, then saves the creation language for consistent copies. Each ad can hold 60 campaigns. The source and campaign names are limited to 80 characters and custom platforms to 40.
- An administrator can delete a campaign from its ad report. Both published URL forms stop serving the ad, and the campaign is removed from the campaign list and frees a slot. Recreating it generates a fresh ID and leaves the deleted URLs inactive. The server revokes the URL first, deletes the campaign's counts across daily documents, and subtracts those counts from the corresponding source totals. Its per-campaign regional counts are removed and subtracted when present. Older regional totals that lack a campaign breakdown are preserved. If processing is interrupted, the same delete action resumes from its last committed page. An administrator can also disable a sharing method for that ad. Each method uses the same URL across shares, so disabling it applies to every copy of that URL and keeps its historical counts visible.
- The short redirect is temporary and both URL forms use `no-store` when tracked. The event route checks availability before loading the event and can reject even a destination from an old cached short redirect. The service worker bypasses these URLs. The ordinary event URL keeps its existing indexing and caching behavior.
- The public endpoint checks the event, validates campaign membership on the server, accepts a fixed set of actions and sharing sources, and skips known crawler and prefetch requests. Firestore rules deny direct browser access. This limits abuse and duplicate views within ordinary browser use. New browser requests carry a random ID for that HTTP request only. A bounded in-memory cache rejects reuse for up to 60 seconds on the same server instance before any Firestore operation. Older open tabs can continue sending the previous payload. Neither user identity nor device identifiers are retained, and the cache adds no database operations. The 60-link cap applies only to manual campaign creation. Headless and prefetch checks and replay rejection do not stop automation that sends fresh, browser-like requests or replays across different server instances.
- Preview can read reports after admin authorization. Hosted preview blocks campaign creation and counter writes because it shares the production Firebase project. The legacy Firestore view and analytics writers run only on CityEve's public hostnames. Use the demo emulators to test the full write flow.

## Diagnosing recording requests

- A recording request returns `204` only after the daily counters commit. Disallowed origins and automated requests return `403`, revoked links return `410`, and disabled writes or a backend failure return `503`. These responses do not mark a view as recorded in the tab.
- Browsers without Fetch Metadata must supply a matching `Origin`. Explicit cross-site or same-site metadata, mismatched origins, navigation modes and nonempty destinations are rejected.
- Signed-in browsers attach their Firebase ID token. The API excludes admin claims and the configured owner before accessing Firestore. The UI still excludes admin profiles as before. Guests can record without a token.
- In Vercel Runtime Logs, search for `[ad-report]` and correlate with the request timestamp or Vercel request ID. Entries provide the action and rejection reason or backend error code. The log payload omits the URL, event ID, token and visitor identity. Check the project's retention window when investigating older requests.

## Firebase operations for link removal

| Operation | Before removal support | With removal support |
| --- | --- | --- |
| Share or copy a public link, or filter a loaded report | 0 reads, 0 writes | 0 reads, 0 writes |
| Open a tracked ad URL | Existing event page lookup, and short-code lookup when applicable | 1 additional catalog read on the event route |
| Open a deleted campaign or disabled sharing URL | Unavailable | 1 lookup, 0 writes, and no event lookup |
| Record a general visit or click | 1 event read, 1 aggregate write | Same |
| Record an automatic-share visit or click | 1 event read, 1 aggregate write | 2 transaction reads, 1 aggregate write |
| Record a manual campaign visit or click | 2 reads, 1 aggregate write | 2 transaction reads, 1 aggregate write |
| Load a report or create a campaign | Existing report reads, or 2 reads and 1 write to create a new campaign | Same |
| Delete a campaign or disable a sharing method | Unavailable | 1 catalog read and at most 1 write for a campaign, or 1 catalog write for a sharing method |

The table excludes existing authorization reads and possible transaction retries. Tracked recording checks link availability and updates the daily counters in the same transaction so it cannot write against an earlier catalog snapshot after deletion. Disabled-link lookups need a read to verify their status. The implementation adds no external service.

## Permanent archive cleanup

The production-only archive job authenticates with the existing cron secret and uses the server's Firebase Admin connection. The published event supplies the trusted expiration or archive date and identifies its submission. Existing records without a verifiable link or lifecycle date are preserved for manual review. On permanent removal, the job pauses the event, deletes its published media and recursively removes campaign and daily report documents, then deletes the event and submission. Booking documents with receipt URLs are retained because the job cannot verify ownership of receipt assets. The job does not scan previously deleted events. For production rollout, deploy the updated Firestore rules and verify existing admin assignments before setting `ARCHIVE_PURGE_ENABLED=true` in the Vercel production environment.

## Isolated verification

```sh
node --test tests/adReporting.test.mjs
npm exec --yes --package=firebase-tools@14.27.0 -- firebase emulators:exec --config firebase.ad-report-test.json --project demo-cityeve-ad-reports --only firestore,auth 'node --test tests/adReporting.firestore.test.mjs'
npm run build
node --test tests/seo.test.mjs
```

## Public eye counter (3.1)

The historical baseline is the unmodified event field `viewsCount`. The public total adds the independent `delta` at `ad_reports/{eventId}/public/views`. Never save the displayed sum to the event or seed the delta with the old count. Existing tabs running the previous release may continue increasing the baseline. Both components remain additive. A rollback to the previous UI would only display the baseline.

Before deploying the new reader/writer to production, publish and verify the narrow public/views rule in the active Firestore ruleset. The preview deployment alone does not publish rules. Do not replace unrelated live rules. Hosted previews deliberately skip eye writes against the shared database. Run the write tests against local emulators. The eye is a public impression counter, not verified unique reach.

A normal online impression commits a single atomic increment directly to Firestore. Its response supplies the total delta. The first creation checks that the event exists, which can incur a rules read. Tracked campaign landings only fetch the delta and do not increment the eye. An offline SDK write reads the delta once after reconnection. A failed or ambiguous online response does not trigger a second increment. No polling or public delta listener runs. The number shown can lag concurrent impressions until a fresh page load.

Advertiser reports retain their own visibility, session, attribution and click rules. They never aggregate the eye document. Existing recursive ad cleanup removes it together with the report.
