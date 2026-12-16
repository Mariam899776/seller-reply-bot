# بوت ردود لبائعي إنستجرام وفيسبوك (Seller Reply Bot)

Egyptian Arabic chatbot for small online sellers. It answers price, size, color, delivery, payment and return questions from the shop's own data, takes orders step by step, validates the phone number, and saves confirmed orders to `orders.csv` (opens in Excel). Anything it does not know is handed to the owner instead of guessed.

No dependencies. Needs Node 18+.

## Run
    npm test          # 13 tests
    npm run chat      # try it in the terminal
    npm start         # web demo at http://localhost:3000
    # then open http://localhost:3000/admin for the owner dashboard

## Customize for a client
Edit `data/shop.json` only: name, products, prices, sizes, stock, delivery fees per city, payment, returns.

## Connect to Instagram / Messenger
`POST/GET /webhook` follows Meta's webhook format. Set `VERIFY_TOKEN` and `PAGE_ACCESS_TOKEN`, deploy (Railway/Render), and add the URL in a Meta app. Only connect a client's page with their permission.

## Owner dashboard (`/admin`)

The seller runs the shop from a browser: no code, no CSV editing.

- **Demo chat** - `/api/chat` needs a short-lived token that the demo page fetches on load, and each address is limited to 20 messages per 5 minutes, so the demo cannot be used as a free reply engine.
- **Login** - the first password typed in `/admin` becomes the owner password, and on a fresh deployment it is only accepted together with the `ADMIN_SETUP_TOKEN` environment variable, unless the request comes from the machine itself (a clone run locally). It is stored as PBKDF2-SHA256 with a random salt in `data/admin.json`. Later visits ask for it. Session cookie is `HttpOnly` + `SameSite=Strict`, 12 hours, and every `/api/admin/*` route except login/state checks it server-side. Ten wrong passwords per IP per 5 minutes and the login stops answering.
- **Overview** - new orders, today's orders, total orders, revenue, best-selling products, latest orders.
- **Orders** - filter by status (new / confirmed / shipped / delivered / cancelled), search by name, phone, city or order number, move an order to the next status, cancel, delete, and download everything as a CSV that opens in Excel.
- **Products and prices** - add, edit and delete products: name, price, sizes, colours, stock per size. Saving rewrites `data/shop.json`, which is the same file the bot reads, so the bot answers with the new prices immediately - no restart.
- **Shop settings** - shop name, currency, hours, location, payment methods, returns policy, delivery fee and days per governorate.
- **Questions needing an answer** - every question the bot could not answer is kept here (instead of only in the console), so the owner can add the missing product or info.
- **Account** - change the owner password.

Optional environment variables: `ADMIN_PASSWORD` (fix the password from the host instead of `data/admin.json`),
`DATA_DIR`, `ORDERS_FILE`, `SHOP_FILE`, `HANDOFFS_FILE` (where the JSON/CSV files live).

`orders.csv`, `data/admin.json` and `data/handoffs.json` are git-ignored on purpose: they hold customers' phone numbers and the owner password hash.

## Files
- `src/bot.js` intent matching + order flow
- `src/arabic.js` text normalization (spelling variants)
- `src/orders.js` orders CSV: ids, statuses, stats, safe CSV parsing
- `src/shop-store.js` products/settings with validation (the admin writes here)
- `src/admin.js` owner login, sessions, password hashing
- `src/handoffs.js` questions the bot could not answer
- `src/server.js` web demo, chat API, Meta webhook, owner dashboard API
- `public/admin.html`, `public/admin.js`, `public/admin.css` the dashboard (Arabic RTL, mobile first)
- `test/bot.test.js`, `test/admin.test.js`

## Next steps to sell it
Add an LLM fallback for unknown questions, WhatsApp Business API support, and a second staff login if the client has a team.

## Tests

```bash
npm test
```

Covers the bot's replies and the admin routes.

## How this was built

I chose the idea, wrote the requirements and decided what shipped.
An AI assistant wrote a large part of the code with me, including most of the first drafts.
I reviewed every file, ran the app and the tests, and fixed what broke.
When something did not match what I wanted, I changed it or had it redone.
The limits above are things I ran into while testing, not guesses.
