# Udhaar Copilot

An AI business partner for small Paytm merchants (kirana stores). It is built for the hackathon prompt *"Build the AI business partner for every Paytm merchant."*

| Feature | What the merchant gets |
|---|---|
| **Udhaar ledger + Credit Score** | A record of every buy-now-pay-later purchase. Each customer gets a 300–900 score (modelled on CIBIL, but our own) with the reason behind it. A red warning and a Telegram alert fire when you give udhaar to someone below *your* threshold. The score warns but never blocks. |
| **Interest (optional)** | 0% by default. The merchant can set a monthly rate per customer; the app suggests one from the score (750+ → 0%, good → 1%, watch → 1.5%, risky → 2%). Simple interest, only after the due date, never charged backwards ([ADR 0003](docs/adr/0003-interest-is-simple-and-locked-in.md)). |
| **Customers and transactions** | Full customer profiles (mobile with call/WhatsApp, address, lifetime spend, udhaar taken and repaid), numbered invoices and receipts, and a Transactions view across all customers. |
| **Voice + text billing** | Hold the mic and say "do kilo chawal, ek Parle-G, Ramesh ke udhaar mein". ElevenLabs transcribes it, a Groq tool-calling agent builds a **draft** bill, and ElevenLabs speaks the reply back. Nothing is saved until you tap Confirm. |
| **Pooled stock orders** | Join or start a pool with shops within 5 km. The combined quantity unlocks the supplier's bulk tier for everyone, and delivery is split by quantity. Each merchant sees only their own Share; the supplier sees the whole order. Every participant's phone number is one tap away. |
| **Nearby shops map** | A Leaflet/OpenStreetMap map and list of shops within 5 km showing the *categories* they stock (never their prices or quantities), their contact number, and their open pools. |
| **Stock editing** | Merchants edit or remove any item. Suppliers keep stock on hand per product; accepting a pooled order needs enough stock and reserves it. |
| **Ask your shop (AI Q&A)** | A chat that answers questions and analyses the shop's own data: sales, udhaar, customers, stock, pools. English, हिंदी or मराठी; the merchant chooses to type or speak, and to get replies as text, voice or both. Off-topic questions get a polite refusal ([ADR 0004](docs/adr/0004-assistant-reads-only-and-refuses-outside-the-shop.md)). |
| **Analytics + export** | Charts for any period (sales by payment mode, udhaar flow, best sellers, categories, weekdays, hours, udhaar ageing, credit bands) with table views, and downloads as Excel, PDF or CSV. |
| **Telegram notifications** | Customers (`@udhaar_customer_bot`) get an invoice after every bill, a receipt after every payment, `/balance`, and dues reminders where they **choose how much to repay**: they send an amount, get a UPI QR for it, and press "I've paid". Merchants (`@udhaar_merchant_bot`) get every udhaar and payment update, "Received / Not received" buttons for those claims, low-stock alerts with a "join this pool, save ₹X" nudge, pool updates, and weekly/monthly reports written by Groq. |

## Run it

Requires Node 22.5+ (it uses the built-in `node:sqlite`; developed on Node 26).

```bash
npm install
cp .env.example .env      # then fill in the keys
npm run seed              # wipes and reseeds the demo neighbourhood
npm run dev               # API on :4000, web on http://localhost:5173
npm test                  # shared + server test suites
```

### Demo logins

Every account uses OTP **1234** (no SMS is sent). The login screen has one-tap buttons, or use a direct link:

- Merchant (demo shop): http://localhost:5173/api/auth/demo/9000000001?next=/m
- Supplier: http://localhost:5173/api/auth/demo/9100000001?next=/s
- Other shops: `9000000002` to `9000000008`. `9000000009` is Patel Stores in Whitefield, deliberately outside the 5 km radius. Second supplier: `9100000002`.

### Connecting Telegram

1. **Merchant:** go to Settings, scan the QR (or tap Open Telegram), then press Start in `@udhaar_merchant_bot`.
2. **Customer:** open the customer's page in Udhaar and have them scan the QR, which opens `@udhaar_customer_bot`.
3. Press **Send now** in Settings to fire any scheduled message straight away.

The bots use long polling, so no public URL is needed. Only one server process may poll a bot token at a time.

## Five-minute demo script

1. Log in as **Sharma Kirana Store**. Home shows today's sales, two risky customers, and three low items. Two of those items carry a "join the pool, save ₹…" suggestion.
2. **Bill** tab: hold the mic and say *"do kilo chawal aur ek tel, Ramesh ke udhaar mein"*. The draft fills in, Ramesh's red score plate appears, and the confirm button turns into "Give udhaar anyway". Confirm, and a Telegram alert arrives if the shop is linked.
3. Say *"Anita ne 300 rupaye diye"* and the agent switches to a payment draft. Confirm, and Anita gets a receipt on Telegram.
4. **Udhaar** tab, then Ramesh: the score reasons, full details, the ledger with overdue entries, and the Telegram QR. Under **Interest**, tap *Use 2%* on the suggestion. Open **Suresh** to see interest already building at 2%. Switch the Udhaar tab to **Transactions** for every customer's invoices and receipts.
5. With a customer linked on Telegram, press *Send dues reminder now*. On the phone, tap **✏️ Kam amount dena hai** (pay a smaller amount), send `200`, scan the QR, press **✅ Maine ₹200 pay kar diye**. The merchant bot shows **Mil gaye / Nahi mile** (Home shows *Received*); confirm, and the customer gets Receipt #… with the new balance.
6. **Pools** tab: join the Parle-G pool with 130 packs. The total crosses 500 and everyone gets 10% off. Your Share and savings update. **Nearby shops** shows the map.
7. Log in as **Shree Balaji Distributors**: check stock on the **Catalogue** tab, then accept the waiting Sunflower Oil order, then dispatch and deliver it. On delivery the stock lands in each shop's inventory.
8. **Ask your shop** (Home, or the ? in the header): pick मराठी, Speak, Both. Hold the mic and ask *"या महिन्यात सर्वात जास्त काय विकले?"*; the answer appears and is read out. Then ask something off-topic ("who won the match?") to see the refusal.
9. **Analytics** (chart icon): switch between 7 days, 30 days and a custom range; tap the table icon on any chart; download the Excel and PDF reports.
10. **Settings**: add your mobile number (Home prompts for it), then *Weekly AI report*, then **Send now**: Groq writes a Hinglish summary from the real numbers.

## Architecture

```
packages/shared   pure domain logic: creditScore, computeShares (pool math), haversine, FIFO payment allocation, zod schemas
apps/server       Express 5 + node:sqlite
  agent/          Groq tool-calling loop over an in-memory draft (never writes the DB — ADR 0002)
  assistant/      read-only Q&A agent over the shop's data, 3 languages, fixed refusal (ADR 0004)
  services/analytics.ts, exports.ts   period KPIs and breakdowns; Excel (exceljs), PDF (pdfkit), CSV
  integrations/   groq (model failover on rate limits), elevenlabs STT/TTS (+ Groq Whisper fallback), telegram (long polling)
  notify/         notify() → notifications table + Telegram; jobs (dues, low stock, AI summaries); bot command handlers; event wiring
  jobs/           node-cron schedule (Asia/Kolkata): 10:00 dues, Mon 09:00 weekly, 1st 09:00 monthly, every 5 min close due pools
apps/web          Vite + React 19, TanStack Query, React Router, Leaflet
```

- Docs: [design spec](docs/superpowers/specs/2026-11-29-udhaar-copilot-design.md), [implementation plan](docs/superpowers/plans/2026-11-29-udhaar-copilot.md), [glossary](GLOSSARY.md), [ADRs](docs/adr/), and product/design notes in [`apps/web/PRODUCT.md`](apps/web/PRODUCT.md) and `apps/web/DESIGN.md`.
- Money is stored as integer paise everywhere.
- **Credit score:** starts at 650. On-time repayment ratio ±150. Days overdue up to −200. Credit use −80 to +20. Tenure up to +60. Recent missed due dates up to −100. The result is clamped to 300–900.

## Notes and limits

- The data is synthetic: 9 shops in Indiranagar, Bengaluru, 2 suppliers and about 22 customers with 4 months of history. UPI IDs are `@demo` placeholders; set a real one in Settings before sending reminders.
- Groq's free tier allows 8k tokens per minute per model. The agent falls back across `gpt-oss-120b` → `gpt-oss-20b` → `qwen3.8-27b` instead of waiting.
- The demo login link and fixed OTP are for the hackathon only.
