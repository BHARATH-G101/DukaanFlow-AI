# DukaanFlow: AI business copilot for small merchants

DukaanFlow tells a kirana or small-shop owner what matters every morning: **how much cash is safe to spend**, **how much is safe to order** (and exactly what), **what is expiring**, **what sells fastest**, **who to collect from**, and **whether the month is making a profit**. It records sales, places orders with sellers from a cart, and lets shops borrow single items from nearby shops. The app is an installable PWA (Android APK via PWABuilder) with Google sign-in, multiple shops, an admin console, store locations on a map, phone alerts, and an AI advisor in five Indian languages.

## Features

| Area | What it does |
|---|---|
| **Today** | Safe to spend and **safe to order** today, profit or loss so far this month with a month-end projection, a cash-split bar, an alerts strip, an AI morning brief with one-tap actions, a business health score, expiring items, fast sellers, overdue customers, balance and a 4-week chart |
| **Sell** | Billing screen: grocery-style product grid, category filters, search or barcode (scanner types the code + Enter), bill with quantity steppers, discount, payment by UPI / cash / khata, optional WhatsApp bill. Every bill updates stock (oldest expiry first), cash or khata, and sales speed |
| **Stock** | Cards or list view; reorder point per product (sales speed × (delivery days + 2)), days of stock left, stock-out date, expiry tags, filters (reorder / running low / expiring / slow / healthy) |
| **Product page** | Grocery-style detail page: brand, pack size, MRP vs your price, margin, description, 14-day sales chart, batches with expiry and write-off, seller price comparison, add to cart from any seller, ask nearby shops |
| **Buy stock** | **Safe order plan** that spends today's safe budget on the most urgent items first (partial quantities when cash is short), a seller catalog, and a cart grouped by seller with a budget bar. Checkout places one purchase order per seller and prepares a WhatsApp message for each |
| **Orders** | Draft → placed (added to the seller's dues) → received (quantity + expiry date create a stock batch), message the seller again, cancel |
| **Profit & cash** | Month-by-month profit & loss (sales, cost of goods, gross profit, rent, salaries, utilities, wastage, net profit or loss), balance (cash, receivables, payables, net position), cash in vs out by channel, 6-month profit chart, "Can I spend ₹X?" slider, cash book with categories |
| **Reports** | Monthly report with an AI-written summary (what went well, what to fix, plan for next month), best sellers, stock to watch, expiry and wastage, khata; print / save as PDF and CSV download |
| **Shop network** | Search nearby DukaanFlow shops for one item; you see only that item and how many they can spare after a week of their own sales, never anyone's full stock. Send a request, call or WhatsApp them, mark as received (stock moves between the two shops). Incoming requests can be accepted or declined |
| **Alerts** | Bell with a count: out of stock, reorder point reached, expired or expiring batches (with units that may not sell in time), supplier dues, high-risk khata, requests from other shops. Optional phone notifications |
| **Khata** | Customer credit, risk tags, record payments, add credit, and AI reminders in English, Hindi, Kannada, Tamil or Telugu, shared via WhatsApp (never sent automatically) |
| **Suppliers** | Margin-leak finder (cheaper quotes × monthly volume), one-tap switch, supplier payments, distance from the shop, a map, and price quotes |
| **Ask DukaanFlow** | Chat over your own numbers, with voice input, five languages and a source label (Groq, Gemini or offline rules) |
| **Import** | CSV import for bank/UPI statements, stock counts and khata balances, with preview and validation |
| **Store & location** | Shop details, a GPS "use my location" button, a draggable map pin, a UPI ID added to reminders, install-app help and data reset |
| **Admin console** | Every shop sorted by health, a map of all shops, open any shop's dashboard, promote/demote admins, block/unblock users |

## Tech stack

- **Frontend:** plain HTML, CSS and ES modules. There is no framework and no build step, so the app downloads very little and starts fast. A service worker caches the app shell, and the last dashboard is shown instantly from cache while fresh data loads.
- **Backend:** Node.js 20+ and Express 5 with gzip compression, a strict Content-Security-Policy and per-user AI rate limiting.
- **Database:** Supabase Postgres. Without Supabase settings the server falls back to `backend/data/local-db.json` for local development.
- **AI:** Groq (`llama-3.3-70b-versatile`) for chat, and Google Gemini (`gemini-2.5-flash`) for the morning brief and reminders. Each one backs up the other, and built-in rules answer when neither key is set.
- **Auth:** Google Identity Services. The server verifies the Google ID token and issues an httpOnly signed session cookie. Roles are `merchant` and `admin`.
- **Maps:** Leaflet with OpenStreetMap tiles. No map API key or billing is needed, and the map loads only on screens that show one.

## 1. Clone and run on any computer

You need [Node.js](https://nodejs.org) 20 or newer and Git.

```powershell
git clone https://github.com/BHARATH-G101/DukaanFlow-AI.git
cd DukaanFlow-AI/backend
npm install
npm run dev
```

Open http://localhost:4173 and use **demo sign-in** (no Google needed locally). Sign in as `admin@dukaanflow.local` to get the admin console. Tick **Start with sample data** when you create your shop to get a demo kirana store.

### Where settings and keys go

| File | Pushed to GitHub? | Use it for |
|---|---|---|
| `backend/.env` | **Yes** (readable by anyone with repo access) | Shared defaults only: port, model names, admin emails, Google client ID. **Never a real key.** |
| `backend/.env.local` | **No** (git-ignored) | Your private keys on this computer. Values here override `backend/.env`. |
| Render dashboard → Environment | No | Keys for the hosted app. These override both files. |

Create `backend/.env.local` on each computer you work on, for example:

```
GROQ_API_KEY=your-groq-key
GEMINI_API_KEY=your-gemini-key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SESSION_SECRET=any-long-random-text
```

If a key is ever pushed by mistake, revoke it at the provider and create a new one: deleting the file does not remove it from git history.

## 2. Supabase

1. Create a project at supabase.com.
2. Open **SQL Editor → New query**, paste [`backend/supabase/schema.sql`](backend/supabase/schema.sql) and click **Run**. It is safe to run again after an update; it only adds what is missing.
3. Open **Project Settings → API** and copy the **Project URL** into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY`, in `backend/.env.local` (and in Render's Environment for the hosted app).

Row Level Security is turned on with no public policies, so only the server can read the tables. Never put the service_role key in frontend code.

## 3. Google sign-in

1. In Google Cloud Console, go to **APIs & Services → Credentials** and open your **OAuth 2.0 Client ID** (type *Web application*).
2. Under **Authorized JavaScript origins**, add `http://localhost:4173`, `http://localhost` and your Render URL, for example `https://dukaanflow.onrender.com`.
3. Put the client ID in `GOOGLE_CLIENT_ID` in `backend/.env` (a client ID is not secret) and in Render's Environment. No client secret is needed.
4. Put your own email in `ADMIN_EMAILS` to become an admin on first sign-in.

## 4. AI keys

- Groq: https://console.groq.com/keys → `GROQ_API_KEY`
- Gemini: https://aistudio.google.com/apikey → `GEMINI_API_KEY`

Put both in `backend/.env.local` and in Render's Environment, never in `backend/.env`.

The model names can be changed with `GROQ_MODEL` and `GEMINI_MODEL` if a provider retires one.

## 5. Deploy on Render

1. The code is in https://github.com/BHARATH-G101/DukaanFlow-AI. `backend/.env.local`, `backend/data/` and `node_modules/` are git-ignored; Render installs packages itself.
2. In Render, go to **New → Blueprint**, pick the repository, and Render reads [`render.yaml`](render.yaml), which builds and starts the app from the `backend` folder; the server also serves the `frontend` folder.
3. Fill in the secret values: `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY` and `GEMINI_API_KEY`. `SESSION_SECRET` is generated for you.
4. Add the Render URL to the Google OAuth **Authorized JavaScript origins**.

> Render's free plan sleeps after 15 minutes without traffic, and the first visit after that takes about 30–50 seconds. The installed app still opens instantly from its cache. Use a paid instance for a live demo.
> Always use Supabase on Render: the local JSON file is wiped on every deploy.

## 6. Android app (APK)

DukaanFlow is a Progressive Web App (manifest, service worker, maskable icons), so it can be wrapped as an Android **Trusted Web Activity**:

1. Deploy to Render first (an HTTPS URL is required).
2. Go to https://www.pwabuilder.com, enter your Render URL and click **Package for stores → Android**.
3. Download the package. It contains a signed `.apk` for direct install and an `.aab` for the Play Store, plus `assetlinks.json`.
4. Put `assetlinks.json` in `frontend/.well-known/assetlinks.json` and redeploy. This removes the browser address bar inside the app.

A Trusted Web Activity runs in real Chrome, so Google sign-in, location and the mic all work inside the APK. Users can also install directly from Chrome (**⋮ → Install app**).

## Project layout

```
DUkaanFlow/
├── frontend/                 Everything the browser loads (served by the backend)
│   ├── index.html, sw.js, manifest.webmanifest
│   ├── css/app.css
│   ├── icons/                App icons (PNG + SVG)
│   └── js/
│       ├── app.js            Shell, sign-in, onboarding, routing, alerts and notifications
│       ├── lib.js            State, API client, modals, toasts, maps, icons
│       ├── ui.js             Shared components: product cards, charts, cash bar
│       ├── views.js          Gathers the screens from v/
│       ├── v/                today, sell, stock, buy, orders, money, people, network, assistant, settings
│       └── art.js            Doodle product illustrations (paused)
├── backend/
│   ├── src/
│   │   ├── index.js          Express app: routes, validation, caching, security headers, demo neighbour shops
│   │   ├── env.js            Loads backend/.env
│   │   ├── auth.js           Google token verification, signed sessions, roles
│   │   ├── logic.js          Business rules: sales speed, reorder points, expiry risk, safe order plan, profit & loss, alerts, health score
│   │   ├── ai.js             Groq + Gemini clients, prompts, rule-based fallback
│   │   ├── store.js          Data layer: Supabase (paged) or local JSON
│   │   └── seed.json         Sample kirana store and 3 demo neighbour shops
│   ├── supabase/schema.sql   Tables, indexes and row-level security (safe to re-run)
│   ├── scripts/              make-icons.js (npm run icons), smoke-test.js (npm run check)
│   ├── data/                 Local database file when Supabase is not set (git-ignored)
│   ├── package.json
│   ├── .env                  Shared settings, pushed (no secrets)
│   └── .env.local            Your private keys, never pushed (you create it)
├── render.yaml               Render blueprint (builds from backend/)
└── README.md
```

## Checking that everything works

With the app running locally (`npm run dev` in `backend`), run the end-to-end API check in a second terminal, also inside `backend`:

```powershell
npm run check
```

It signs in with demo sign-in, creates a sample shop, records bills, checks out a cart, receives an order with an expiry date, writes off expired stock, borrows an item from a demo neighbour shop, and asks the AI. It ends with `All checks passed`.

## Product images

Product images are switched off for now: products show a coloured category tile. Two ways to add images later:

- **Your own official images**: upload one per product (any product's `image_url` field takes an image link or an uploaded JPEG/PNG/WebP under 300 KB).
- **Doodle illustrations**: `frontend/js/art.js` draws a doodle for each product type. To turn them on, make `productThumb()` in `frontend/js/ui.js` return `productArt(p)`. The files `frontend/_art.html` and `frontend/_art.js` preview all doodles at `/_art.html`.

## How the numbers are worked out

- **Safe to spend** = cash in hand − supplier dues within 7 days − bills this week − safety buffer − draft orders.
- **Sales speed** = units sold over the last 14 complete days ÷ 14 (from your bills); before you have bills it uses your own estimate.
- **Reorder point** = sales speed × (seller's delivery days + 2). Status: out (0 left), reorder (at or below the reorder point), running low (7 days or less), slow (over 30 days of stock and under 1.5 sold a day), otherwise healthy.
- **Suggested order** = sales speed × days to stock for − stock − units already on order, rounded up to 5.
- **Safe order plan**: most urgent first (out, reorder, running low; then fewest days left); each item is bought in full if the safe budget allows, partly if at least 2 days of sales fit, otherwise it waits.
- **Expiry risk**: batches are sold oldest expiry first; units that will not sell before their expiry at the current speed are "may not sell".
- **Profit & loss** = sales − cost of goods sold − running costs (rent, salaries, utilities, wastage, other) + other income. Payments to suppliers buy stock, so they are not counted twice; cost of goods is counted when goods sell.
- **Margin leak** = (current cost − cheapest saved quote) × units sold per month.
- **Health score** = 30% cash room + 25% stock + 20% collections + 25% last month's profit.
