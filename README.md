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

The application is full-stack: Express serves the customer and staff pages and their APIs, while PostgreSQL stores bookings, rates, bays and staff sessions. The browser client uses plain JavaScript without a frontend framework.

## Current status

The customer site includes a responsive navigation menu, service cards linking to dedicated service gallery pages, a vehicle-based price calculator, a booking form, WhatsApp follow-up, direct phone and WhatsApp contact links, opening-hours status and back-to-top control. Each service gallery displays its supplied before-and-after photo pair and a service description. Booking requests are validated by the Express API and saved in PostgreSQL. Staff can manage bookings, bays and rates through the authenticated admin page. A business location has not been published because no confirmed location was provided.

The hero photograph is stored locally at `public/images/hero1.jpg`. The project continues to use plain HTML, CSS and browser JavaScript without a frontend framework.

## Local development

Install dependencies with `npm install`. Create a PostgreSQL database, copy `.env.example` to `.env`, and set `DATABASE_URL` to the connection string for that database. Run `npm run migrate` and then run `npm start` and open `http://localhost:3000`. Use `/api/health` and `/api/db-health` to check the server and database connections. Run `npm test` for booking validation tests.

## Project structure

```text
server.js
public/
  index.html
  gallery.html
  admin.html
  css/
    gallery-detail.css
  images/
    gallery/
  icons/
  js/
    gallery-detail.js
src/
  accounts.js
  admin.js
  booking.js
  rates.js
  whatsapp.js
  config/
    database.js
  db/
    migrate.js
    schema.sql
test/
  booking.test.js
  database.test.js
  whatsapp.test.js
docs/
  project-plan.md
```

## Important notes

- Confirmed business details: TariQ CarWash; prices shown in the calculator; Monday to Saturday, 7:00 AM–5:00 PM Kenya time; Sunday closed; WhatsApp `0792750254`.
- Do not commit passwords, API keys, database credentials or customer information.
- Booking requests are stored with `pending` status. Saving a request does not confirm or reserve an appointment; after saving, WhatsApp opens with a prefilled follow-up that the customer must send.
- Customers can optionally consent to WhatsApp booking-status updates. When an opted-in booking is marked `completed`, the server submits a WhatsApp Business Platform template message. WhatsApp must accept it; this app does not receive final delivery/read receipts.
- The server calculates prices from its own catalog and does not trust totals sent by the browser.
- Selecting individual services that exactly match a package applies that package's price automatically. Services beyond a package match are charged at their regular rate.

## WhatsApp completion notifications

Create a Meta app with the WhatsApp product, register a dedicated business sender number, and create and get approval for a utility template named `tariq_booking_completed`. Its body must contain two text parameters in this order: customer name, then booking ID. Suggested body: `Hello {{1}}, your car wash booking request #{{2}} is complete. Thank you for choosing TariQ CarWash.`

Set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_API_VERSION`, `WHATSAPP_COMPLETION_TEMPLATE`, and `WHATSAPP_COMPLETION_LANGUAGE` in the deployment environment (or private `.env` for local development). The language and template name must match the approved Meta template. Never commit or share the access token. Customers who did not opt in will not receive a message. If a send fails, the admin page shows the failure and offers a retry button.

## Staff access and booking workflow

Run npm run migrate before starting the upgraded application. The migration seeds missing prices and discounts without replacing existing rates. It imports ADMIN_PASSWORD as the initial admin password only when the staff table is empty. Changing .env later does not reset an account.

Run npm run staff:add -- mary to create an individual staff login. Save the generated password privately. All staff have the same permissions. Staff passwords use salted scrypt hashes. Eight-hour sessions persist in PostgreSQL across restarts. Use HTTPS and NODE_ENV=production for public deployment. Keep .env private.

Open /admin.html. The dashboard shows all-time booking totals by status, independent of the list filters. Search by customer name, Kenyan phone number or booking ID. In Bay setup and pricing, register each physical bay once by number. Leave the list empty to disable confirmation. Choose a bay and a start and finish time in Kenya time on the requested day for confirmed or in-progress appointments. Overlapping active appointments in one bay are blocked. Completing or cancelling releases the bay. When a booking is marked completed, an opted-in customer receives the configured WhatsApp template notification.

Use the same panel to edit a service price in KES or a package discount in whole percent. Package totals round to the nearest KES 50 with a minimum of KES 50. Existing estimates stay unchanged. Customers should refresh for updated prices.

GET /api/catalog supplies PostgreSQL rates and service definitions from src/booking.js. POST /api/bookings requires an Idempotency-Key header containing a new UUID v4 per request. Reuse that key on retries. A replay returns 200 and the original ID. Changed details with the same key return 409. Use localhost or HTTPS for browser cryptography. The form reuses keys for identical pending submissions for 24 hours and successful submissions for one minute in the same browser. Blocked storage limits reuse to the open page.

Run npm test for unit tests and npm run test:db for HTTP integration tests using an isolated temporary copy of the migrated PostgreSQL table.
