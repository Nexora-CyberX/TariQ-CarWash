# TariQ CarWash Website

A responsive website and booking-request application for TariQ CarWash.

## Maintenance and buyer handover

- [Source documentation audit and buyer handover checklist](docs/buyer-handover.md): every application/test source file, business-specific settings, rebranding locations, ownership transfer and acceptance testing.
- [Deposit and full-payment integration plan](docs/payment-integration-plan.md): proposed checkout, database ledger, provider verification, client/admin changes and test plan. **Payment processing is not implemented yet.** Existing revenue figures represent estimated booking values, not money collected.
- [Project plan](docs/project-plan.md): current scope, development milestones and deployment work remaining.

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

## Motorcycle / Sport Bike bookings

Motorcycles are a fourth vehicle type and share the existing physical washing bays. Customers can choose from dedicated motorcycle services, and car-only services are hidden and rejected by the API for motorcycles. Changing between vehicle categories removes only incompatible selections.

| Service | Initial rate (KES) |
| --- | ---: |
| Motorcycle Body Wash | 250 |
| Engine Exterior Cleaning | 300 |
| Rim & Wheel Detailing | 150 |
| Chain Cleaning & Lubrication | 300 |
| Motorcycle Polishing & Buffing | 500 |
| Motorcycle Seat Cleaning | 150 |

Initial packages are Quick Bike Wash (body + wheels, KES 350), Full Bike Clean (body + wheels + engine + chain, KES 850), and Showroom Bike Finish (all six, KES 1,350). The discounts are 12%, 15%, and 18% with the existing nearest-KES-50 rounding, so the initial actual savings are KES 50, 150 and 300 respectively. Staff can edit service rates and package discounts under Settings & pricing.

**Existing installations:** Stop the existing Node server, run `npm run seed:rates` from the project folder, then run `npm start` and refresh the customer and admin pages. The rate seed only inserts missing values; it does not overwrite existing prices or change existing bookings. A new database still needs `npm run migrate`.

Motorcycle service cards display the supplied service photographs, and all six motorcycle galleries use the matching before-and-after photo pairs in `public/images/gallery/Motocycle before and after images`. Each gallery supports a draggable comparison slider, side-by-side views and full-size photos. The homepage and gallery navigation bars use an icon-only telephone link to the existing business number.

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

The customer site includes a premium responsive homepage, mobile navigation drawer, service cards with current starting prices, dedicated before-and-after galleries, a four-step vehicle/service/details/review booking configurator, a live price and savings summary, a saved-request receipt, optional WhatsApp follow-up, direct contact links, opening-hours status and FAQs. Gallery pages offer side-by-side and full-size views, plus a draggable comparison slider when the supplied photo pair is suitable. Booking requests are validated by the Express API and saved in PostgreSQL. Staff can manage bookings, bays and rates through the authenticated admin page. A business location has not been published because no confirmed location was provided.

The hero photograph is stored locally at `public/images/hero1.jpg`. The project continues to use plain HTML, CSS and browser JavaScript without a frontend framework.

## Local development

Install dependencies with `npm install`. Create a PostgreSQL database, copy `.env.example` to `.env`, and set `DATABASE_URL` to the connection string for that database. Run `npm run migrate` and then run `npm start` and open `http://localhost:3000`. Use `/api/health` and `/api/db-health` to check the server and database connections. Run `npm test` for booking validation tests.

For phone testing on your trusted private Wi-Fi, keep the server running in development (`NODE_ENV=development`, the default) and use `http://<laptop Wi-Fi IPv4 address>:3000` on the phone. Run `ipconfig` on the laptop to find the current Wi-Fi IPv4 address. Restart the server after changing the security configuration, then open a fresh tab on the phone. Development keeps Helmet's other security headers but does not upgrade HTTP resources to HTTPS. Public deployment must use HTTPS and `NODE_ENV=production`. HTTP on the LAN is unencrypted: use dummy customer data, avoid staff logins and do not expose the development port to the internet.

## Project structure

```text
server.js
public/
  index.html
  gallery.html
  admin.html
  css/
    style.css
    admin.css
    gallery-detail.css
  images/
    gallery/
  icons/
  js/
    admin.js
    site-nav.js
    booking-calculator.js
    script.js
    gallery-detail.js
src/
  accounts.js
  admin.js
  booking.js
  phone.js
  rates.js
  security.js
  config/
    database.js
  db/
    migrate.js
    seed-rates.js
    schema.sql
test/
  admin-ui.test.js
  booking.test.js
  client-ui.test.js
  database.test.js
  notifications.test.js
  phone-search.test.js
  security.test.js
docs/
  project-plan.md
  buyer-handover.md
  payment-integration-plan.md
```

## Important notes

- Confirmed business details: TariQ CarWash; prices shown in the calculator; Monday to Saturday, 7:00 AM–5:00 PM Kenya time; Sunday closed; WhatsApp `0792750254`.
- Do not commit passwords, API keys, database credentials or customer information.
- Booking requests are stored with `pending` status. Saving a request does not confirm or reserve an appointment. The saved-request receipt includes the booking reference and an optional WhatsApp follow-up link; customers must send the prefilled message themselves if they choose to use it.
- Customers can optionally consent to WhatsApp booking-status updates. Completing a booking adds it to the manual contact queue; staff may open WhatsApp for an opted-in customer, call them or copy a personalized message. Staff confirm contact separately. No API message is sent.
- The server calculates prices from its own catalog and does not trust totals sent by the browser.
- Selecting individual services that exactly match a package applies that package's price automatically. Services beyond a package match are charged at their regular rate.

## Manual completion notifications

**Existing installation upgrade:** stop the Node server, run `npm run migrate` to add the new staff-confirmation columns, then run `npm start` and refresh the admin dashboard. The migration retains all bookings, consent, previous API statuses, timestamps and errors. Old failed or unsent completions appear in Awaiting contact; historical API acceptances are listed separately and are not represented as verified delivery.

Open a completed booking's details or the Notifications sidebar. Use **Notify via WhatsApp** to open a personalized message (available only with customer consent), **Call customer** to open the phone dialer, or **Copy completion message** for an agreed alternative channel. Send the message or complete the call yourself, choose the method used and click **Mark as notified**. The server stores the first confirmation timestamp, method and authenticated staff username. Opening a link or copying a message does not mark it notified. The Notifications page offers filters for outstanding contact, confirmed history and previous API acceptance.

Meta Cloud API completion sending, automatic retries and template configuration have been removed. No access token or Meta template is required. Old private WhatsApp environment variables are no longer read; remove them when convenient and revoke unused tokens in Meta. Staff need access to their own WhatsApp account or another contact channel. The public booking receipt's customer-initiated WhatsApp link is unchanged.

## Staff access and booking workflow

Run npm run migrate before starting the upgraded application. The migration seeds missing prices and discounts without replacing existing rates. It imports ADMIN_PASSWORD as the initial admin password only when the staff table is empty. Changing .env later does not reset an account.

Run npm run staff:add -- mary to create an individual staff login. Save the generated password privately. All staff have the same permissions. Staff passwords use salted scrypt hashes. Eight-hour sessions persist in PostgreSQL across restarts. Use HTTPS and NODE_ENV=production for public deployment. Keep .env private.

Open `/admin.html` and sign in with a staff account. The responsive admin workspace opens to an operational overview. The header includes a booking/customer search, notification attention shortcut and staff-account menu. It has seven sections:

The desktop sidebar can collapse to an icon-only rail and remembers that browser preference. On mobile, the menu opens as a slide-out drawer. The navigation badges show pending booking requests and completed bookings awaiting manual contact, not incoming unread WhatsApp conversations. Counts refresh after dashboard actions and periodically while the tab is visible. The Kenya-time clock is displayed in the sidebar.

- **Overview:** View today's requested-service bookings, completed estimated value, pending requests, active bay reservation capacity, seven-day completed booking values, upcoming reservations and notification attention counts. Click attention tasks or reservations to follow up.
- **Bookings:** Choose a compact table or detailed cards, filter by status, and open a booking in a detail drawer. All-time totals are independent of filters. Filter by vehicle type or search by customer name, Kenyan phone number or booking ID; inspect service and appointment details; update booking status. For confirmed or in-progress appointments, choose a physical bay and a start/finish time on the requested date. Overlapping active appointments in a bay are blocked. Completing or cancelling releases the bay.
- **Bay schedule:** Select a date to review active reservations and unreserved intervals within 07:00–17:00 Kenya time. Sundays are closed. Read reservations against a shared hourly calendar, open their editable booking details, and inspect available gaps beneath the calendar. The schedule is not a historical bay-usage report; completed/cancelled bookings release their reservations.
- **Revenue analytics:** Inspect estimated completed and open booking values, average completed estimate, and popular packages and separately selected services for the last 7, 30 or 90 Kenya calendar days, grouped by requested service date, with the preceding equal-length period as a comparison. These figures are booking estimates, not collected payments.
- **Customers:** Search a directory grouped by normalized phone number and open a customer profile, recent booking requests, or exact-phone booking history. A phone number may represent more than one person; the latest recorded name is displayed.
- **Notifications:** Review the manual completion-contact queue, use WhatsApp/call/copy actions, and record the contact method, staff member and timestamp. Filter confirmed contact history separately from previous API acceptance.
- **Settings:** Register each physical bay once by number. Leave the bay list empty to disable confirmation. Search the service and package price catalog (including motorcycle rates), preview the current and proposed rate, and edit service prices in KES or package discounts in whole percent. Package totals round to the nearest KES 50 with a minimum of KES 50. Existing estimates stay unchanged. Customers should refresh for updated prices.

Run `npm run migrate` before starting the manual notification upgrade; restart the Node server, then reload the admin page. `npm test` exercises booking and admin rendering logic; `npm run test:db` additionally checks the authenticated API against the configured PostgreSQL database using isolated temporary tables; completion tests reject outbound provider requests.

GET /api/catalog supplies PostgreSQL rates and service definitions from src/booking.js. POST /api/bookings requires an Idempotency-Key header containing a new UUID v4 per request. Reuse that key on retries. A replay returns 200 and the original ID. Changed details with the same key return 409. On localhost or HTTPS, browser cryptography hashes the request fingerprint and the form reuses keys for identical pending submissions for 24 hours and successful submissions for one minute in the same browser. On HTTP LAN origins, IDs are still cryptographically random but the retry key is held only in page memory, so refreshing the page or closing the tab may lose retry protection. Blocked storage also limits reuse to the open page.

Run npm test for unit tests and npm run test:db for HTTP integration tests using an isolated temporary copy of the migrated PostgreSQL table.

## Business ownership, M-PESA and recovery

Business identity, contact details, opening hours and the default 30% deposit are managed in Admin → Settings → Business profile. Direct M-PESA STK Express is sandbox-only by default and requires the owner's Daraja credentials and public HTTPS origin. Payments are initiated only after staff confirmation using an expiring customer link. Verify payment separately from estimated booking revenue. See [the setup and recovery guide](docs/mpesa-and-recovery.md) before enabling payments or migrating an existing database. Run `npm run backup:db` for a checked private database archive and follow the separate-empty-database restoration instructions in the guide.
