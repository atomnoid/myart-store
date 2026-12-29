# Clouddrift.h

Use Node 24, npm ci, then npm run dev. Open http://localhost:3000. Append /?preview=1 for labeled illustrative statistics. The preview uses the same checkout as the main page.

## Payment setup

Copy .env.example to .env.local if missing. Set SITE_ORIGIN to the exact public HTTPS origin without a trailing slash. Use http://localhost:3000 for local development. Use matching Razorpay test Key ID and Key Secret first. Set RAZORPAY_WEBHOOK_SECRET to an independent long random secret and use that same value when configuring the Dashboard webhook. Never prefix secrets with NEXT_PUBLIC_.

Enable automatic capture. Subscribe to payment.captured, order.paid and refund.processed at https://YOUR-DOMAIN/api/shop?webhook=1. Use a publicly reachable HTTPS staging host for testing callbacks. Restart after changing environment variables. Test a purchase, a closed-tab checkout, repeat downloads, ratings and a refund before using live keys and a live webhook.

## Hosting

Run npm run build then npm start on one persistent Node server behind HTTPS. Limit request bodies and traffic at the reverse proxy. Do not cache /api/shop. Serve only through Next.js. Never expose the project directory or mount private files under public. Set STORE_DIR to a persistent absolute directory readable and writable only by the server account. Default is ./private. Upload these ignored files separately from Git.

- All-3.zip containing the three archives below
- ASCII-Bloom.zip
- December-Snow.zip
- Night-Wings.zip

Back up the SQLite database with a SQLite-aware backup tool. Test and live databases are separate. Ephemeral serverless filesystems and independent replicas are unsupported. Never distribute the database with product files.

Purchases are tied to a 400-day browser cookie. Clearing cookies or switching devices loses access. There is no email recovery. Buyers should save files immediately. Counts represent distinct purchasing browser sessions per listing. A bundle unlocks all archives but counts and accepts ratings only on the bundle. Refunds including partial refunds revoke access. Downloaded copies cannot be revoked.

Set the Night Wings demo in lib/products.ts. Run node tests/shop.cjs for offline payment checks. No real provider credentials are used by that test.

