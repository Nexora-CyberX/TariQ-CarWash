# TariQ CarWash — Project Plan

## Purpose

Build a professional, full-stack booking application and a responsive website for TariQ CarWash.

## Customer-facing scope

The current site includes:

- Home
- Car/van and motorcycle service categories, with dedicated before-and-after galleries for all twelve services
- Vehicle-based pricing, packages and individual services
- Booking requests
- Contact details and direct phone/WhatsApp links

There is no separate About section or published business location. Payment collection is not part of the current booking flow; requests require staff confirmation.

## Confirmed services

- Body wash
- Engine wash
- Vacuum cleaning
- Polishing and buffing
- Carpet cleaning
- Leather cleaning

Motorcycle / Sport Bike services also include body wash, engine exterior cleaning, rim and wheel detailing, chain cleaning and lubrication, polishing and buffing, and seat cleaning. Cars/vans and motorcycles each have three packages and share configured physical bays.

## Development phases

### Phase 1 — Project foundation
- **Complete.** GitHub repository, application structure and local development setup are in place.

### Phase 2 — Semantic HTML
- **Complete for the current pages.** Customer and staff pages use semantic structure, labeled controls and accessible navigation.

### Phase 3 — CSS and responsive design
- **Implemented.** Customer pages, galleries and the staff dashboard have responsive styling. Recheck at target devices as part of pre-deployment acceptance testing.

### Phase 4 — Browser JavaScript
- **Complete for current workflows.** Includes navigation, pricing and package matching, booking validation, status feedback and staff interactions.

### Phase 5 — Backend
- **Implemented.** Express APIs validate booking requests, calculate estimates from server-side rates, prevent duplicate submissions, and support staff authentication and booking operations. Secrets are configured outside public files.

### Phase 6 — Database
- **Implemented.** PostgreSQL stores booking requests, rates, bays, staff accounts and sessions. Database migrations and an isolated HTTP booking integration test are provided.

### Phase 7 — Administration, testing and deployment
- **Implemented:** authenticated staff access, booking management and search, status updates, bay scheduling, customer history, revenue analytics, rate settings and manual WhatsApp/call completion contact and staff-confirmed history.
- **Verified locally:** unit tests cover booking validation, pricing, package matching, phone search and manual notification link and confirmation behavior. Browser checks cover responsive customer and staff workflows; API-dependent browser checks used mocked APIs.
- **Still to verify:** run `npm run test:db` and repeat the booking and staff workflows against a configured PostgreSQL database. Verify manual WhatsApp and phone actions on real staff devices and confirm contact history persists.
- **Deployment is deferred.** Hosting, production configuration and production acceptance testing have not been completed.

## Project rules

- Build and understand one small feature at a time.
- Keep HTML, CSS and browser JavaScript separate.
- Do not add frameworks without a clear project need.
- Do not invent business prices, contact details, location or opening hours.
- Never put secrets in browser code or public files.
- Never connect the browser directly to PostgreSQL.
- Validate all incoming booking data on the server.
- Collect only the customer information needed for booking.

## Current application state

The customer can view service galleries, compare vehicle-based prices, and submit a booking request. An exact match to a defined package receives that package's discounted rate whether chosen through the package card or by selecting its services individually; unmatched extra services keep their regular prices. The API validates and prices requests using server-side rates, then stores them as pending. A pending request is not a confirmed appointment.

Staff can sign in at `/admin.html` to review requests, search bookings and customers, manage booking statuses, assign bays and time slots, view schedules and revenue analytics, edit prices, and contact customers manually, copy completion messages and record staff-confirmed notification history. Cancelling a booking retains its record and releases its bay/time assignment. Cancellation does not automatically notify the customer, and the current status endpoint permits later status changes; confirm the desired cancellation policy before deployment.

The database schema is in `src/db/schema.sql`; setup and test instructions are in the README. The next milestone is database-backed acceptance testing and any resulting workflow fixes. Production deployment remains intentionally deferred.

For a resale or independent client installation, follow [the buyer handover guide](buyer-handover.md). A proposed deposit/full-payment workflow is described in [the payment integration plan](payment-integration-plan.md); it is not currently implemented.
