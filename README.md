# Clouddrift.h

Production runs on the Cloudflare Worker `store`. Use [the PayPal setup guide](PAYPAL.md) for international checkout. The Vercel instructions below are for alternative hosting only.

The project root is myart-store (the directory with package.json). Use Node 24 and npm ci. The server uses Supabase Postgres and private Storage. No STORE_DIR or persistent Vercel disk is needed.

## 1. Set up a dedicated Supabase project

1. Run supabase/setup.sql in the project SQL Editor. Keep the Data API enabled for the public schema. The drift schema stays private. Only service_role can execute public.drift_shop.
2. Copy the project URL and a server-side sb_secret_ key into SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local. Use .env.example as the template on new machines. Never use NEXT_PUBLIC_ for these keys.
3. Place Moonbloom.zip, Fireworks.zip, new year source code.zip, Creative-Coding-Vol-01.zip, ASCII-Bloom.zip, Night-Wings.zip and December-Snow.zip in private/. Run npm run upload to populate the private drift-files bucket. To add just one file to an existing store, use `npm run upload -- Moonbloom.zip`. The uploader skips same-size files and generates lib/archives.json with sizes and checksums. Verify the remote files with `node --env-file=.env.local scripts/check-live.mjs` and commit the updated manifest with the code. Keep the bucket private. Do not grant anonymous read policies.
4. Existing local SQLite records are not imported. Keep backups. The app uses separate test and live records based on the Razorpay key prefix.

Any 3 orders store the three sorted product IDs as one catalog ID. All 6 uses the original all ID. Keep product IDs stable so older orders keep working. The storefront downloads each authorized file separately, checks its size and SHA-256 digest, and offers the complete ZIP only after all files pass. A failed file gets two retries with new signed links. The direct download route checks all upstream responses before sending attachment headers. Individual downloads remain available in the same dialog.

Run `node tests/bundles.cjs` with the private ZIPs and Python 3 before a catalog or download change. It checks All 6 and every Any 3 selection, compares the direct and browser archives, opens the nested ZIPs and verifies each against the originals. If a buyer reports an incomplete download, have them reopen Downloads in the original browser with their purchase cookie and extract the outer ZIP first. They do not need to pay again.

## 2. Deploy

Push the updated repo and import it in Vercel with the Next.js preset, Node 24, default build settings and no custom output directory. Set these server environment variables in the Production scope, then deploy or redeploy after changes.

- SITE_ORIGIN must equal the public HTTPS origin, e.g. https://myart-store.vercel.app with no trailing slash. Redirect aliases to the same canonical domain.
- SUPABASE_URL and SUPABASE_SECRET_KEY as above.
- RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET from the same Razorpay mode. Start with test credentials.
- RAZORPAY_WEBHOOK_SECRET is an independent random secret shared with the webhook in the dashboard.

Keep production secrets out of untrusted preview builds. Use a separate Supabase project for preview environments. Never commit .env.local or private/. The storefront can render without credentials but checkout stays unavailable.

## 3. Verify before taking payments

Enable automatic capture. In Razorpay configure https://YOUR-DOMAIN/api/shop?webhook=1 with payment.captured, order.paid and refund.processed. Ensure the endpoint is reachable without Vercel deployment authentication.

Use npm test for offline Postgres tests with simulated payment and storage APIs. Use npm run build to verify the production build. Test an actual Razorpay test-mode order on the deployed domain. Check the ZIP contents, a repeat visit, rating, refund and a blocked download from a private window. Repeat webhook configuration in live mode and redeploy with the live keys and webhook secret.

After a production build, run `npm run test:offer` to exercise Any 3 in Chromium, Firefox and WebKit. Install the test browsers once with `npx playwright-core install chromium firefox webkit` or set `TEST_BROWSER` to an installed Chromium browser for `npm run test:offer -- chromium`. The suite uses the local build and simulated orders. It checks banner visibility and checkout eligibility separately, including returning buyers, currency selection, restored tabs, blocked storage and an API outage.

The browser cookie lasts up to 400 days. Clearing it or switching browsers loses access. Buyers should save their files. Bundle purchases unlock all archives but count and accept ratings only on the bundle. Refunds including partial refunds revoke future downloads. Previously issued links expire after 90 seconds. Downloaded copies cannot be revoked.

For local development use npm run dev with SITE_ORIGIN=http://localhost:3000 and test credentials. Cards add seller-reported off-site sales to the store count. Creator scores are separate from verified buyer ratings.

