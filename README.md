# TariQ CarWash Website

A responsive website and booking-request application for TariQ CarWash.

## Project goals

- Introduce the carwash business and its services.
- Present confirmed service and pricing information.
- Display a gallery of carwash work.
- Let customers submit appointment requests.
- Provide contact information.
- Manage booking requests through the protected staff page.

## Services

- Body wash
- Engine wash
- Vacuum cleaning
- Polishing and buffing
- Carpet cleaning
- Leather cleaning

## Technology

The project uses:

1. HTML5
2. CSS3
3. Browser JavaScript
4. Git and GitHub
5. Node.js and Express.js
6. PostgreSQL through the Node.js `pg` package

The frontend is built first. Backend and database folders will be introduced when those stages begin.

## Current status

The frontend includes a responsive navigation menu, service cards, vehicle-based price calculator, booking form, WhatsApp follow-up link, M-Pesa till-number copy button, opening-hours status and back-to-top control. Booking requests are validated and saved by the Express API in PostgreSQL.

The hero photograph is stored locally at `public/images/hero1.jpg`. The project continues to use plain HTML, CSS and browser JavaScript without a frontend framework.

## Local development

Install dependencies with `npm install`. Create a PostgreSQL database, copy `.env.example` to `.env`, and set `DATABASE_URL` to the connection string for that database. Run `npm run migrate` and then run `npm start` and open `http://localhost:3000`. Use `/api/health` and `/api/db-health` to check the server and database connections. Run `npm test` for booking validation tests.

## Project structure

```text
public/
  css/
  images/
    hero1.jpg
  icons/
  js/
src/
  booking.js
  config/
  db/
    schema.sql
docs/
```

## Important notes

- Confirmed business details: TariQ CarWash; prices shown in the calculator; Monday to Saturday, 7:00 AM–5:00 PM Kenya time; Sunday closed; WhatsApp `0792282547`; M-Pesa Buy Goods and Services till `8085704`.
- Do not commit passwords, API keys, database credentials or customer information.
- Booking requests are stored with `pending` status. Saving a request does not confirm or reserve an appointment; the customer can also open a prefilled WhatsApp follow-up.
- The server calculates prices from its own catalog and does not trust totals sent by the browser.

## Staff access and booking workflow

Run npm run migrate before starting the upgraded application. The migration seeds missing prices and discounts without replacing existing rates. It imports ADMIN_PASSWORD as the initial admin password only when the staff table is empty. Changing .env later does not reset an account.

Run npm run staff:add -- mary to create an individual staff login. Save the generated password privately. All staff have the same permissions. Staff passwords use salted scrypt hashes. Eight-hour sessions persist in PostgreSQL across restarts. Use HTTPS and NODE_ENV=production for public deployment. Keep .env private.

Open /admin.html. In Bay setup and pricing, register each physical bay once by number. Leave the list empty to disable confirmation. Choose a bay and a start and finish time in Kenya time on the requested day for confirmed or in-progress appointments. Overlapping active appointments in one bay are blocked. Completing or cancelling releases the bay. Notify customers manually.

Use the same panel to edit a service price in KES or a package discount in whole percent. Package totals round to the nearest KES 50 with a minimum of KES 50. Existing estimates stay unchanged. Customers should refresh for updated prices.

GET /api/catalog supplies PostgreSQL rates and service definitions from src/booking.js. POST /api/bookings requires an Idempotency-Key header containing a new UUID v4 per request. Reuse that key on retries. A replay returns 200 and the original ID. Changed details with the same key return 409. Use localhost or HTTPS for browser cryptography. The form reuses keys for identical pending submissions for 24 hours and successful submissions for one minute in the same browser. Blocked storage limits reuse to the open page.

Run npm test for unit tests and npm run test:db for HTTP integration tests using an isolated temporary copy of the migrated PostgreSQL table.
