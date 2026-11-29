# Udhaar Copilot — Design

Status: approved by the user, 2026-11-29 (all twelve grilling decisions accepted).
Vocabulary: see `/GLOSSARY.md`. Use those terms in code and UI.

## Intent

A hackathon entry for the Paytm problem statement *"Build the AI business partner for every Paytm merchant."*
Success = a judge watches a live, end-to-end demo in which all five requested features work on real data, and AI visibly does work for the merchant (voice billing, risk warnings, savings suggestions, written summaries).

## Goals

1. **Udhaar ledger + Credit Score** with merchant-set warning threshold.
2. **Billing** by text and by voice (Hindi / English / Hinglish).
3. **Pooled Orders** with nearby merchants: tiered bulk discount + shared delivery; a **Supplier dashboard** showing the whole order, merchants seeing only their **Share**.
4. **Nearby merchants map** showing stock categories, used to find/join pools.
5. **Telegram notifications**: customers (dues reminders), merchants (low stock, score warnings, weekly/monthly AI summaries, pool events).

## Non-goals

- Real Paytm payment integration, real CIBIL data, real SMS/OTP.
- Customer web app (customers live entirely in Telegram).
- Multi-language UI (UI English; voice multilingual).
- Production auth, multi-tenant hardening, horizontal scale.

## Anti-goals (fails even if it "works")

- Empty-app demo: must open onto a believable seeded neighbourhood.
- AI that saves anything without the merchant confirming.
- Score that blocks a sale — it only warns, always with a reason.
- Leaking another merchant's quantities/prices on the map (categories only).
- Generic template-looking UI.
- Secrets committed to git.

## Constraints

- TypeScript everywhere. Express server, Vite + React web.
- External services (keys in `.env`, verified working 2026-11-29):
  - Telegram: `@udhaar_merchant_bot`, `@udhaar_customer_bot` (long polling; no public URL).
  - ElevenLabs: speech-to-text (Scribe) and text-to-speech. **Free tier, 10k TTS chars/month** → keep spoken replies short; cache nothing secret.
  - Groq: `openai/gpt-oss-120b` for the tool-calling agent and summaries. `whisper-large-v3-turbo` as STT fallback if ElevenLabs fails.
- Must run on one laptop with `npm install && npm run seed && npm run dev`.

## Approaches considered

| Choice | Picked | Rejected and why |
|---|---|---|
| Data store | **SQLite + Drizzle** (one file, resettable) | Postgres: needs a running DB on demo day for no demo benefit. |
| Repo shape | **npm workspaces**: `apps/server`, `apps/web`, `packages/shared` | Two separate repos: duplicate types; single app: mixes Node and browser code. |
| Notifications transport | **Telegram bots** (user decision) | SMS/WhatsApp: paid + DLT registration. |
| Voice pipeline | **ElevenLabs STT → Groq agent with tools → draft → confirm → ElevenLabs TTS** (user decision on vendors) | Browser Web Speech API: weak Hinglish, no server control. |
| Agent style | **Tool-calling loop that only builds a draft**; commit is a separate user action | Agent writes directly to DB: violates confirm-before-save anti-goal. |
| Map | **Leaflet + OpenStreetMap** | Google Maps: API key + billing. |

## Decisions (from the grilling round)

### Auth & roles
- Roles: `merchant`, `supplier`. Login = phone + fixed demo OTP `1234`. Login screen offers quick-pick buttons for seeded accounts.
- Session = signed JWT in an httpOnly cookie.
- Customers have no login; linked to Telegram via deep link.

### Telegram linking
- Customer: `https://t.me/udhaar_customer_bot?start=c_<linkToken>`; merchant shows it as QR / copy link on the customer page. `/start c_<token>` stores `chat_id` on the Customer. Commands: `/balance`, `/help`.
- Merchant: `https://t.me/udhaar_merchant_bot?start=m_<linkToken>` from Settings. Commands: `/today`, `/lowstock`, `/help`.
- A customer present at several merchants gets one link per merchant (they are separate Customers by glossary).
- All outgoing messages also logged to a `notifications` table so the web app shows a notification feed even if Telegram isn't linked.

### Udhaar & payments
- An **Udhaar entry** is created when a bill is confirmed with payment mode `udhaar`. Default due = +30 days.
- Payments (cash / UPI) apply to oldest open entries first (FIFO); partial payments allowed.
- Each Customer has a **credit limit** (default ₹5,000, editable).
- Reminder messages include a `upi://pay?pa=<merchantUpi>&pn=<shop>&am=<due>&cu=INR` link.

### Credit Score (300–900)
Pure function in `packages/shared` so it's testable and shown identically everywhere.
Start from 650 and adjust (clamped 300–900):
- **On-time ratio** over entries with a known outcome — settled, or unsettled and past due (counted late) — (paid ≤ due date): `+ (ratio − 0.5) × 300` (range −150 … +150). No history → 0.
- **Current max days overdue**: `− min(200, daysOverdue × 3)`.
- **Utilisation** (outstanding ÷ credit limit): `> 0.8 → −80`, `> 0.5 → −40`, `< 0.2 → +20`.
- **Tenure** (days since first entry): `+ min(60, days / 6)`.
- **Recent misses** (entries that went overdue in the last 60 days): `− 25 each`, max −100.
Returns `{ score, band: 'good' | 'watch' | 'risky', reasons: string[] }`; the top reason is shown as the one-liner. Band: `≥ 700 good`, `≥ threshold watch`, `< threshold risky`.
Merchant's **warning threshold** default 600. Confirming an udhaar bill for a risky customer: red warning in UI (doesn't block) + merchant Telegram alert.

### Billing
- Inventory products: name, aliases (incl. Hindi/Hinglish e.g. "chawal"), category, unit, price, stock qty, reorder level.
- Bill: customer (optional for cash), lines (product, qty, unit price), total, payment mode `cash | upi | udhaar`.
- Confirm → stock decremented; low-stock check fires.
- **Text and voice share one agent endpoint.** Voice: browser `MediaRecorder` → `POST /api/voice/transcribe` (multipart) → transcript → same `POST /api/agent/bill` as text.
- Agent tools (operate on an in-memory **draft**, never the DB): `search_products`, `add_line`, `remove_line`, `set_quantity`, `find_customer`, `set_customer`, `set_payment_mode`, `get_customer_credit`, `check_stock`. Agent returns `{ draft, reply }`. The draft is sent back by the client on every turn (stateless server).
- Reply text (≤ 120 chars, Hinglish) → `POST /api/voice/speak` → ElevenLabs TTS mp3 played in browser. TTS failure is non-fatal.
- Separate agent intent: "Ramesh ne 500 diye" → proposes a **payment** draft, confirmed the same way.

### Pooled Orders
- Supplier lists **Supplier Products**: name, category, unit, list price, tiers `[{minQty, discountPct}]`, flat delivery fee, service radius.
- Merchant starts a pool for a supplier product with their quantity; **closes at** +48 h (demo: editable). Merchants within 5 km of the creator see it and can join with a quantity (one Share per merchant; can edit until close).
- On close (scheduler or "Close now" by creator/supplier): tier from total qty; each Share: `qty × listPrice × (1 − discount)` + `deliveryFee × qty / totalQty` (rounded to paise, remainder to the largest share).
- Status: `open → closed → accepted → dispatched → delivered` (supplier drives accepted onward; `cancelled` possible from open/closed).
- On `delivered`: each Share's qty is added to the merchant's matching inventory product (matched by name/category; created if missing).
- **Supplier view**: product, total qty, tier reached, gross amount, delivery drop list (merchant name/address) — no per-merchant cost breakdown. **Merchant view**: own Share in detail + other participants' quantities and shop names (anonymised savings comparison "you saved ₹X vs ordering alone").
- Pool events notify participating merchants via Telegram.

### Nearby map
- Merchants have lat/lng. Haversine distance, 5 km radius.
- Map shows pins; popover: shop name, distance, **stock categories** only, open pools by that merchant with a Join button.

### Notifications & scheduler (`node-cron`, Asia/Kolkata)
- Daily 10:00: dues reminders to linked customers with overdue/near-due (≤ 3 days) entries.
- On stock change: low-stock alert when qty ≤ reorder level (de-duped per product per day).
- Monday 09:00 weekly / 1st 09:00 monthly: Groq writes a Hinglish summary from computed stats (sales, udhaar given vs collected, top items, risky customers, savings from pools) + 1–2 suggestions.
- Pool events: joined, closed (with your Share), status changes.
- Each job exposed as `POST /api/notifications/run/:job` behind a **"Send now"** button.

### Copilot nudge
- When a product is low, if an open pool for a matching category/product exists nearby, the low-stock alert and the dashboard card say "Join the open X pool nearby, save ₹Y" (Y computed from current tier vs list price).

### Seed data
- Indiranagar, Bengaluru (~12.97, 77.64). 8 merchants within ~3 km, 2 suppliers, ~30 customers with 4 months of bills/udhaar/payments (mix of reliable, slipping, and 2 bad payers), inventory with several items below reorder level, 2 open pools.
- `npm run seed` wipes and reseeds.

### UI
- Mobile-first web, English. Merchant tabs: **Home** (today stats, alerts, copilot nudges), **Bill** (text box + hold-to-talk mic, draft bill card, confirm), **Udhaar** (customers list sorted by risk, customer detail with ledger, score gauge + reasons, Telegram link QR, record payment), **Stock** (inventory, low stock), **Pools** (my pools, nearby open pools, map), **Settings** (threshold, UPI ID, Telegram link, notification feed + Send now).
- Supplier: **Orders** (pools by status, totals, actions), **Products** (catalogue + tiers).
- Visual direction via frontend-design / impeccable skills: deliberate, not template.

## Architecture

```
packages/shared   zod schemas, types, creditScore(), poolMath(), geo
apps/server       Express: routes → services → drizzle(SQLite)
                  integrations/ telegram, elevenlabs, groq
                  agent/ tool-calling billing agent
                  jobs/ node-cron scheduler
apps/web          Vite + React + React Router + TanStack Query, Leaflet
```

Vite dev server proxies `/api` to Express on :4000.

## Testing

- Vitest. Unit tests (TDD) for `creditScore`, `poolMath`, FIFO payment allocation, geo radius, agent tool handlers against a draft.
- Server route tests with supertest on a temp SQLite DB.
- External APIs mocked in tests; one manual smoke script hits real services.

## Left to the builder

Exact component styling, copy, chart choices, seed names, file-level structure within the above layout, retry/backoff details.
