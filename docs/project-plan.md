# TariQ CarWash — Project Plan

## Purpose

Build a professional, responsive website for TariQ CarWash and later extend it into a full-stack booking application.

## Planned customer-facing sections

1. Home
2. About
3. Services
4. Pricing
5. Gallery
6. Booking
7. Contact

A protected Admin area is a later milestone.

## Confirmed services

- Body wash
- Engine wash
- Vacuum cleaning
- Polishing and buffing
- Carpet cleaning
- Leather cleaning

## Development phases

### Phase 1 — Project foundation
- Create the GitHub repository.
- Establish the initial frontend folder structure.
- Preserve and review the existing HTML work.
- Configure local development and Git checkpoints.

### Phase 2 — Semantic HTML
- Complete the page structure.
- Use semantic elements and accessible form labels.
- Check heading order and navigation links.

### Phase 3 — CSS and responsive design
- Establish the visual system.
- Style all page sections.
- Test mobile, tablet and desktop layouts.

### Phase 4 — Browser JavaScript
- Add navigation and interactive behaviour.
- Validate the booking form in the browser.
- Provide clear success and error feedback.

### Phase 5 — Backend
- Introduce Node.js and Express.js.
- Design and validate booking API endpoints.
- Keep secrets outside public files.

### Phase 6 — Database
- Introduce PostgreSQL.
- Design booking and service data.
- Use safe database access and appropriate constraints.

### Phase 7 — Administration, testing and deployment
- Add secure administrator authentication and authorization.
- Test normal, invalid and edge-case inputs.
- Review accessibility, privacy and security.
- Choose hosting and deploy when the application is ready.

## Project rules

- Build and understand one small feature at a time.
- Keep HTML, CSS and browser JavaScript separate.
- Do not add frameworks without a clear project need.
- Do not invent business prices, contact details, location or opening hours.
- Never put secrets in browser code or public files.
- Never connect the browser directly to PostgreSQL.
- Validate all incoming booking data on the server.
- Collect only the customer information needed for booking.

## Current milestone

The customer-facing sections, including service-specific galleries with before-and-after photos and direct phone/WhatsApp contact links, are implemented. Service cards open the matching gallery page with its service description and photo pair. Exact matches between selected individual services and a package automatically receive that package's price. The booking form submits to the Express API, which validates the request, calculates the estimate from server-side prices and stores it in PostgreSQL as pending. The database schema is in `src/db/schema.sql`; local setup and test instructions are in the README. Staff can search and update requests at /admin.html. Next, verify customer and staff browser workflows, accessibility, and responsive layouts. Deployment is intentionally deferred.
