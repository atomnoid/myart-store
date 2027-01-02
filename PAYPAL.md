# International checkout

Razorpay stays in INR. PayPal collects USD 1.49 per animation, USD 3.49 for Any 3, USD 4.49 for All 6, or USD 7.99 for Volume 01. Prices are stored as integer cents in lib/products.ts. Volume 01 is sold separately. The 16 earlier offline Volume 01 sales affect display only.

## Sandbox on this computer

1. Open [Apps & Credentials](https://developer.paypal.com/dashboard/applications/sandbox) and select the sandbox merchant app. Put its client ID and secret in PAYPAL_SANDBOX_CLIENT_ID and PAYPAL_SANDBOX_CLIENT_SECRET in .env.local. Keep PAYPAL_MODE=off in that file. The test command overrides it only for its process.
2. Run `npm run test:checkout -- --paypal` and visit http://127.0.0.1:3001 in a private window. Use a separate sandbox personal buyer account. The test server binds to loopback. Do not expose it publicly or through a tunnel.
3. Choose USD checkout, approve the sandbox purchase and return in the same browser. Confirm the expected ZIP, repeat download and rating. Test cancellation too. Close the private window between products to use a new session.

The local test uses the browser return and server-side capture. The optional sandbox webhook ID is separate. PayPal cannot deliver external webhooks to loopback. Automated tests simulate webhook signatures and events. Never publish sandbox access to the private files.

## Live on Cloudflare

1. Confirm that your merchant account can receive international payments and accept USD. Select your **live** REST app in the PayPal developer dashboard.
2. Register the following separate endpoint on that app. Leave the Razorpay webhook unchanged.

   https://store.clouddrift-codes.workers.dev/api/shop?webhook=paypal

3. Subscribe to CHECKOUT.ORDER.APPROVED, PAYMENT.CAPTURE.COMPLETED, PAYMENT.CAPTURE.REFUNDED and PAYMENT.CAPTURE.REVERSED. Copy the PayPal webhook ID for this endpoint.
4. In the Cloudflare Worker store, under Settings → Variables and Secrets, set PAYPAL_LIVE_CLIENT_ID, PAYPAL_LIVE_CLIENT_SECRET and PAYPAL_LIVE_WEBHOOK_ID as secrets. Set PAYPAL_MODE to live. Keep SITE_ORIGIN=https://store.clouddrift-codes.workers.dev and the existing live Razorpay and Supabase settings. Deploy. The .env.local file is ignored by Git and does not sync to Cloudflare.
5. Confirm that the USD option opens PayPal for each price. Verify the first completed order against the PayPal dashboard and webhook deliveries before promoting checkout. Keep the live webhook active for refunds and reversals.

Never use NEXT_PUBLIC_ for credentials. Do not send keys in chat, screenshots, Git or logs. If the browser closes before returning, the approved-order webhook can finish capture. Buyers must return in the original browser with their purchase cookie. Currency selection is a display preference only. PayPal determines buyer eligibility.
