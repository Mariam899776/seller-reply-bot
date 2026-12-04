# بوت ردود لبائعي إنستجرام وفيسبوك (Seller Reply Bot)

Egyptian Arabic chatbot for small online sellers. It answers price, size, color, delivery, payment and return questions from the shop's own data, takes orders step by step, validates the phone number, and saves confirmed orders to `orders.csv` (opens in Excel). Anything it does not know is handed to the owner instead of guessed.

No dependencies. Needs Node 18+.

## Run
    npm test          # 7 tests
    npm run chat      # try it in the terminal
    npm start         # web demo at http://localhost:3000

## Customize for a client
Edit `data/shop.json` only: name, products, prices, sizes, stock, delivery fees per city, payment, returns.

## Connect to Instagram / Messenger
`POST/GET /webhook` follows Meta's webhook format. Set `VERIFY_TOKEN` and `PAGE_ACCESS_TOKEN`, deploy (Railway/Render), and add the URL in a Meta app. Only connect a client's page with their permission.

## Files
- `src/bot.js` intent matching + order flow
- `src/arabic.js` text normalization (spelling variants)
- `src/orders.js` CSV logging
- `src/server.js` web demo, API, Meta webhook

## Next steps to sell it
Add an LLM fallback for unknown questions, an owner dashboard, WhatsApp Business API support.
