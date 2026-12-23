# TariQ CarWash - Project Plan

## Project outcome

TariQ CarWash is a full-stack booking-request application built with plain HTML, CSS, browser JavaScript, Node.js, Express, and PostgreSQL. The public site presents the business and services, calculates estimates from database-backed rates, accepts appointment requests, and opens WhatsApp for customer follow-up. The protected staff dashboard manages booking status, physical bays, and prices.

The application is implemented. Remaining work is focused on operational verification, deployment, and the customer-facing gaps identified below.

## System overview

```text
Browser
  |-- public/index.html: customer site and booking form
  |-- public/admin.html: staff dashboard
  |-- public/js/script.js: calculator, validation, booking submission
  `-- public/js/admin.js: staff session and administration UI

Express server
  |-- server.js: middleware, public routes, health endpoints, booking API
  |-- src/booking.js: business validation and server-side estimates
  |-- src/rates.js: PostgreSQL-backed service and package rates
  |-- src/admin.js: staff authentication and administration APIs
  |-- src/accounts.js: staff account and password handling
  `-- src/whatsapp.js: WhatsApp Cloud API integration

PostgreSQL
  |-- booking_requests
  |-- staff
  |-- staff_sessions
  |-- rates
  `-- bays
```

## Implemented features

### Customer-facing website

- Responsive navigation and mobile menu.
- Business open/closed status using Kenya time and Monday-Saturday, 7:00 AM-5:00 PM hours.
- Service cards for body wash, engine wash, vacuum cleaning, polishing and buffing, carpet cleaning, and leather cleaning.
- Vehicle-aware price calculator for saloon/hatchback, SUV/pickup, and van/matatu vehicles.
- Quick Clean, Full Clean, and Showroom Finish packages with package discounts.
- Database-backed catalog and prices loaded through `GET /api/catalog`.
- Browser validation for service selection, customer details, dates, times, and notes.
- Optional WhatsApp update consent on the booking form.
- M-Pesa Buy Goods and Services till-number copy control.
- Back-to-top control and active-section navigation.

### Booking requests

- `POST /api/bookings` validates all input on the server.
- Kenyan phone numbers are normalized to international digits beginning with `254`.
- The server calculates estimates and never trusts browser totals.
- Requests reject past dates, Sundays, invalid times, duplicate services, invalid vehicle/package combinations, and overlapping package extras.
- PostgreSQL stores the request as `pending`.
- Submission requires a valid UUID v4 `Idempotency-Key`.
- Replaying identical details returns the original booking.
- Reusing a key for changed details returns HTTP 409.
- A browser key remains reusable for 24 hours while pending and for one minute after a successful submission, subject to Web Lock and local-storage availability.
- A successful submission opens WhatsApp with a prefilled follow-up message. Saving a request does not confirm or reserve an appointment.

### Booking administration

- Staff access is protected by a username and salted scrypt password hash.
- Staff sessions are random 32-byte tokens hashed in PostgreSQL and expire after eight hours.
- Staff can search by customer name, phone, or booking ID.
- Staff can filter by requested date and status and paginate results.
- The dashboard presents all-time counts for all statuses independently of list filters.
- Supported statuses are `pending`, `contacted`, `confirmed`, `in_progress`, `completed`, and `cancelled`.
- Staff can register physical bay numbers.
- Confirmed and in-progress bookings require a bay and valid Kenya working-time slot.
- Database exclusion constraints prevent overlapping active appointments in the same bay.
- Completing or cancelling a booking releases the bay.
- Staff can update service prices and package discounts while existing estimates remain unchanged.
- Package totals round to the nearest KES 50, with a minimum of KES 50.

### WhatsApp completion notifications

- Customers may opt in to booking status updates.
- Completing an opted-in booking can send a Meta WhatsApp template message.
- The template receives the customer name and booking ID.
- Notification status, API error, message ID, and notification time are stored.
- The dashboard reports delivery attempt state and provides retry controls for failed or stale in-progress sends.
- The integration uses Meta WhatsApp Cloud API environment variables and does not expose credentials in the browser.

## Technology and dependencies

- HTML5, CSS3, and browser JavaScript.
- Node.js and Express 5.
- PostgreSQL through the `pg` package.
- Helmet for HTTP security headers.
- `dotenv` for private environment configuration.
- Nodemon for local server reload.
- Node's built-in test runner.
- No frontend framework or separate build step.

## Data model

### `booking_requests`

Stores customer, vehicle, package, service, schedule, estimate, status, bay, WhatsApp consent, and notification state for each booking. It includes a unique idempotency key and constraints for status, valid working-hour slots, and bay overlap.

### `staff`

Stores staff usernames and salted scrypt password hashes.

### `staff_sessions`

Stores SHA-256 hashes of staff session tokens with expiration timestamps and username ownership.

### `rates`

Stores editable service prices by vehicle and package discounts. Migration seeds missing rates from the application catalog without replacing existing values.

### `bays`

Stores physical bay numbers, which are optional and may be left empty until staff registers bays.

## API surface

### Public API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Verify server availability |
| `GET` | `/api/db-health` | Verify PostgreSQL connectivity |
| `GET` | `/api/catalog` | Load vehicles, services, packages, and current rates |
| `POST` | `/api/bookings` | Create or replay an idempotent booking request |

### Staff API

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/admin/login` | Authenticate staff |
| `POST` | `/api/admin/logout` | Revoke the current staff session |
| `GET` | `/api/admin/settings` | Load configured bays and rates |
| `GET` | `/api/admin/statistics` | Load all-time status totals |
| `PATCH` | `/api/admin/rates` | Update a service price or package discount |
| `POST` | `/api/admin/bays` | Register a physical bay |
| `GET` | `/api/admin/bookings` | Search, filter, and paginate booking requests |
| `PATCH` | `/api/admin/bookings/:id/status` | Validate and change a booking status |
| `POST` | `/api/admin/bookings/:id/notify-completed` | Retry a completion notification |

## Repository structure

```text
server.js                 Express entry point and public API
src/booking.js            Catalog definitions and booking validation
src/rates.js              Database-backed rate loading and seeding
src/accounts.js           Staff password and account CLI
src/admin.js              Staff routes and notification orchestration
src/whatsapp.js           WhatsApp Cloud API client
src/config/database.js    PostgreSQL connection pool
src/db/schema.sql         PostgreSQL schema and constraints
src/db/migrate.js         Idempotent schema migration and seed runner
public/index.html         Customer-facing website
public/admin.html         Staff dashboard
public/css/               Customer and staff styles
public/js/script.js       Customer interactions and booking submission
public/js/admin.js        Staff dashboard client
test/                     Booking, database, and WhatsApp tests
docs/project-plan.md      This implementation and delivery plan
```

## Delivery phases

### Completed: Project foundation and customer site

- Repository, static frontend, responsive layout, and local assets.
- Semantic HTML, CSS, navigation, service content, and browser interactions.
- Business details, opening hours, M-Pesa till, and booking follow-up.

### Completed: Server and database booking flow

- Express server and health endpoints.
- PostgreSQL schema and migration.
- Server-side booking validation and estimate calculation.
- Idempotent booking creation and replay protection.

### Completed: Staff operations

- Staff account creation and password hashing.
- PostgreSQL-backed authenticated sessions.
- Booking search, filters, pagination, status counts, and status updates.
- Bay registration and overlap protection.
- Editable service and package rates.

### Completed: Automated WhatsApp follow-up

- WhatsApp update consent capture.
- Approved-template submission through Meta WhatsApp Cloud API.
- Notification state, failure details, and retry support.

### Next: Deployment readiness

1. Provision a PostgreSQL database and HTTPS hosting environment.
2. Set `DATABASE_URL`, `PORT`, `NODE_ENV`, and an initial `ADMIN_PASSWORD`.
3. Run `npm run migrate`.
4. Use `npm run staff:add -- <username>` to create individual staff accounts.
5. Configure and verify WhatsApp Cloud API variables against an approved Meta template.
6. Verify public booking, staff login, status transitions, and WhatsApp behavior in staging.
7. Review logs and database health endpoints after deployment.
8. Configure HTTPS-only hosting, database backups, and an operational update process.

### Next: Quality and security review

- Run unit and database integration tests in isolated environments.
- Add coverage for HTTP validation, session expiration, concurrent submissions, and migration upgrades.
- Add an automated repeatable CI workflow for tests and schema checks.
- Review rate-limiting needs beyond staff login attempts.
- Review privacy, data retention, and staff-account lifecycle.
- Confirm that customer and staff requests are served only over HTTPS in production.
- Verify CSP and Helmet behavior against the plain JavaScript application.
- Add monitoring and alerting for database, WhatsApp, and booking failures.

### Remaining product gaps

- A dedicated gallery section with locally hosted project photography.
- A visible direct phone or WhatsApp contact link.
- A confirmed public business location and map link.
- Operational confirmation of a production hosting and backup provider.
- Production evidence for WhatsApp template approval and final message delivery.

## Local setup

1. Run `npm install`.
2. Create a PostgreSQL database.
3. Copy `.env.example` to `.env`.
4. Set `DATABASE_URL`; set `ADMIN_PASSWORD` for initial bootstrap only.
5. Run `npm run migrate`.
6. Run `npm start` and open `http://localhost:3000`.
7. Open `/admin.html` for staff operations.

Staff passwords are generated by `npm run staff:add -- <username>` and must be stored privately.

## Verification

- `npm test` runs booking validation, WhatsApp configuration, and other unit tests.
- `npm run test:db` runs the PostgreSQL HTTP workflow test. It requires a PostgreSQL database and uses temporary copies of the application tables.
- `/api/health` verifies the server process.
- `/api/db-health` verifies the PostgreSQL connection.

## Project rules

- Keep server-side validation and price calculation authoritative.
- Never place database credentials or API tokens in browser code or public files.
- Never connect the browser directly to PostgreSQL.
- Preserve package and service price source definitions in one maintainable catalog.
- Do not replace existing database rates during ordinary migrations.
- Keep existing estimates unchanged when staff update rates.
- Require staff confirmation and bay capacity before active appointment states.
- Do not imply that a request is confirmed until staff marks it confirmed.
- Collect only the customer information required for the booking workflow.
