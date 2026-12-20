# Seller Reply Bot — reply bot for Instagram and Facebook sellers

Egyptian Arabic chatbot for small online sellers. It answers price, size, color, delivery, payment and return questions from the shop's own data, takes orders step by step, validates the phone number, and saves confirmed orders in Postgres. Anything it does not know is handed to the owner instead of guessed.

Needs Node 18+ and a Postgres database. One dependency: `pg`.

## Run

    cp .env.example .env        # then set DATABASE_URL
    npm install
    npm run db:init             # creates the tables and seeds the demo shop from data/shop.json
    npm start                   # web demo at http://localhost:3000, dashboard at /admin
    npm test                    # 15 tests, against the same database in a separate schema

The first password typed in `/admin` on your own machine becomes the owner password. On a
deployment, the first password is only accepted together with `ADMIN_SETUP_TOKEN`, so the
first visitor cannot claim the dashboard.

## Where the data lives

Everything is in Postgres, nothing on disk:

| table | what it holds |
| --- | --- |
| `shop` | shop name, currency, hours, location, payment, returns, delivery fees |
| `products` | name, aliases, price, sizes, colours, stock per size |
| `orders` | one row per confirmed order, with a status |
| `admin_user` | the owner password, PBKDF2-SHA256 with a random salt |
| `handoffs` | questions the bot could not answer, for the owner to read |

Because there is no local state, the app runs on a serverless host: `api/index.js` hands each
request to the same Node server, and `vercel.json` sends every path to it. A restart or a
redeploy loses nothing.

The tests use the same server in their own schema (`SRB_SCHEMA`, default `srb_test`), so a
test run can never see or delete the shop's real orders.

## Customize for a client

Edit the shop in `/admin` - products, prices, delivery fees per city, hours, payment, returns.
The bot reads the same rows, so a new price is answered on the next message, with no restart.
`data/shop.json` is only the starting content for a database that has no shop yet.

## Connect to Instagram / Messenger

`POST/GET /webhook` follows Meta's webhook format: it answers the verification handshake,
verifies `X-Hub-Signature-256` when `META_APP_SECRET` is set, and replies through the Graph
API when `PAGE_ACCESS_TOKEN` is set.

**What is proven here and what is not.** The webhook accepts and verifies Meta-format
payloads - you can exercise it with a signed POST and see the bot answer. Connecting a real
Instagram or Facebook page is a separate step that needs a Meta app, a page you administer,
and that page's token; it is not part of this deployment. Nothing here claims a live
Instagram connection.

## Owner dashboard (`/admin`)

The seller runs the shop from a browser: no code, no file editing.

- **Demo chat** - `/api/chat` needs a short-lived token that the demo page fetches on load, and each address is limited to 20 messages per 5 minutes, so the demo cannot be used as a free reply engine.
- **Login** - the owner password is stored as PBKDF2-SHA256 with a random salt in the `admin_user` table. Session cookie is `HttpOnly` + `SameSite=Strict`, signed, 12 hours, and every `/api/admin/*` route except login/state checks it server-side. Ten wrong passwords per IP per 5 minutes and the login stops answering. The rate limit is per process, so a multi-instance host counts per instance.
- **Overview** - new orders, today's orders, total orders, revenue, best-selling products, latest orders.
- **Orders** - filter by status (new / confirmed / shipped / done / cancelled), search by name, phone, city or order number, move an order to the next status, cancel, delete, and download everything as a CSV that opens in Excel.
- **Products and prices** - add, edit and delete products: name, price, sizes, colours, stock per size. Saving writes the `shop` and `products` tables, which is what the bot reads.
- **Shop settings** - shop name, currency, hours, location, payment methods, returns policy, delivery fee and days per governorate.
- **Questions needing an answer** - every question the bot could not answer is kept here.
- **Account** - change the owner password.

## Files

- `src/db.js` - connection pool, schema, seeding
- `src/bot.js` intent matching + order flow
- `src/arabic.js` text normalization (spelling variants)
- `src/orders.js` orders: ids, statuses, stats, CSV
- `src/shop-store.js` products/settings with validation (the admin writes here)
- `src/admin.js` owner login, signed sessions, password hashing
- `src/handoffs.js` questions the bot could not answer
- `src/server.js` web demo, chat API, Meta webhook, owner dashboard API
- `api/index.js` + `vercel.json` - the serverless entry point
- `public/admin.html`, `public/admin.js`, `public/admin.css` the dashboard (Arabic RTL, mobile first)
- `test/bot.test.js`, `test/admin.test.js`, `test/chat.test.js`

## Next steps to sell it

Add an LLM fallback for unknown questions, WhatsApp Business API support, and a second staff login if the client has a team.
