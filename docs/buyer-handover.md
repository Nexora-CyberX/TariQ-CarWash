# TariQ CarWash — buyer handover and maintenance guide

This guide is for a buyer acquiring an independent installation of the application. It is not a multi-tenant product. Direct M-PESA payment code is implemented but must be configured and validated in the owner's sandbox before live collection. See [the current implementation and recovery guide](mpesa-and-recovery.md). The Business Profile in Admin Settings now centralizes identity, contact details, opening hours, accent colors and the default deposit percentage; the older source-level handover checklist below identifies remaining brand-specific copy and assets.

## 1. Source documentation audit

Before this documentation pass, some files had useful inline comments or section headings, but none of the JavaScript modules consistently documented all named functions using JSDoc. Test descriptions were generally informative, and the README and existing project plan already provided useful setup and architecture context. The documentation pass adds purpose, parameters, return values and relevant error conditions to named helpers and significant handlers; short mapping callbacks and event bindings are explained through their surrounding sections. HTML comments identify major sections and form groups; CSS comments identify layout components, overrides and responsive breakpoints; SQL comments describe records, keys, relationships and constraints.

| File | Before this pass | Documentation added / purpose |
| --- | --- | --- |
| `server.js` | Partial inline comments | Express setup, security, public APIs, validation, idempotency and startup. |
| `src/accounts.js` | Sparse | Password hashes, authentication, staff provisioning. |
| `src/admin.js` | Partial | Staff access, booking lifecycle, slot reservations, analytics, manual notification history and settings. |
| `src/booking.js` | Partial | Catalog defaults, package math, Kenyan dates, validation and authoritative estimate. |
| `src/phone.js` | Sparse | Normalization for Kenyan phone search. |
| `src/rates.js` | Sparse | Database rates, catalog assembly, seed rules. |
| `src/security.js` | Useful existing explanation | Helmet middleware and local HTTP versus production HTTPS. |
| `src/whatsapp.js` | Retired | Removed when manual completion contact replaced Cloud API sending. |
| `src/config/database.js` | Sparse | PostgreSQL pool configuration and connectivity. |
| `src/db/migrate.js` | Sparse | Applying schema and initial setup. |
| `src/db/seed-rates.js` | Partial | Non-destructive seed command. |
| `src/db/schema.sql` | Partial | Tables, IDs, staff/session relationship, rates, status checks, notification statuses and bay overlap exclusion. |
| `public/index.html` | Sparse | Landing page, service categories, packages, booking steps, consent, receipt and contact. |
| `public/admin.html` | Sparse | Login, navigation, overview, booking controls, schedule, analytics, customers, notifications and settings. |
| `public/gallery.html` | Sparse | Gallery header, comparison controls, photo display and related content. |
| `public/css/style.css` | Partial | Public theme, navigation, hero, services, booking components and responsive layouts. |
| `public/css/admin.css` | Useful existing section comments | Dashboard theme, navigation, data views, overlays and breakpoint refinements. |
| `public/css/gallery-detail.css` | Sparse | Gallery layouts, comparison, lightbox and responsive rules. |
| `public/js/script.js` | Partial | Client state, catalog loading, four-step booking, retries, receipt, services and opening status. |
| `public/js/booking-calculator.js` | Partial | Pure pricing, eligibility, input checking, booking keys and formatting. |
| `public/js/site-nav.js` | Partial | Shared navigation, mobile drawer, keyboard focus and section tracking. |
| `public/js/gallery-detail.js` | Partial | Service metadata, image comparison, lightbox and rates. |
| `public/js/admin.js` | Sparse | Staff UI rendering, API requests, filters, charts, scheduling, pricing and navigation. |
| `test/admin-ui.test.js` | Descriptive tests | Mock DOM setup and staff UI scenarios. |
| `test/booking.test.js` | Descriptive tests | Server pricing and validation cases. |
| `test/client-ui.test.js` | Descriptive tests | Public page, calculator and gallery regression cases. |
| `test/database.test.js` | Descriptive tests | Isolated PostgreSQL HTTP integration and manual completion-contact recording. |
| `test/notifications.test.js` | New | Manual notification route validation, authenticated attribution and history filters with a stubbed database. |
| `test/phone-search.test.js` | Descriptive tests | Phone normalization cases. |
| `test/security.test.js` | Descriptive tests | Development and production HTTP headers. |
| `test/whatsapp.test.js` | Retired | Replaced by manual contact scenarios in dashboard and database tests. |

The original audit covered 23 application source files and seven test files; the automatic WhatsApp module and its obsolete test were subsequently retired. `.env.example` is the documented configuration template; `.gitignore` already has useful section comments. `README.md` and `docs/project-plan.md` describe the system; this guide and `docs/payment-integration-plan.md` extend them. `package.json` and `package-lock.json` must remain valid JSON, so document their use here rather than adding invalid comments. The lockfile is generated by npm. Images and other static assets are not source code; do not modify third-party `node_modules`, Git internals or real `.env` credentials as part of documentation.

## 2. What the buyer must replace

| Buyer information | Current location / change required |
| --- | --- |
| Business name, website title, brand mark, marketing text | `public/index.html`, `public/gallery.html`, `public/admin.html`, `public/js/gallery-detail.js`, server health/startup text in `server.js`, README and repository/package metadata. Replace visible names, titles, accessible labels and inline brand SVGs. |
| Telephone and WhatsApp contact | `public/index.html`, `public/gallery.html` and the fallback number in `public/js/booking-calculator.js` (`whatsappUrl`). Replace all displayed numbers, `tel:` hrefs and `wa.me` links, including mobile and footer links. Staff use WhatsApp on their own device/account for manual completion messages; the public contact links continue to use the business number. |
| Location, directions, business address, social media, legal links and policies | Contact/footer/FAQ in `public/index.html` and relevant footer in `public/gallery.html`. A verified business location has not been supplied; add the buyer's address and map/link rather than inventing one. Add their real privacy and cancellation/refund policies. |
| Brand colours and typography | `public/css/style.css`, `public/css/admin.css`, `public/css/gallery-detail.css`. Theme variables are a useful starting point; inspect hard-coded colours and responsive overrides too. |
| Photographs and logo | `public/images/` and `public/images/gallery/`; hero and card references in `public/index.html` / CSS, and gallery descriptions, photo paths and alt text in `public/js/gallery-detail.js`. Replace with images the buyer is licensed to use, including both car and motorcycle photos. Maintain aspect ratio and test each gallery. |
| Vehicle types, service names, package contents | `src/booking.js` owns canonical IDs and default catalog; `public/index.html`, `public/js/gallery-detail.js`, `public/js/script.js`, `public/js/admin.js` and related CSS contain display content and group-specific presentation. Extend tests and migrate persisted IDs if necessary. Keep existing IDs stable for retained historical bookings. |
| Service prices and package discounts | **Staff dashboard → Settings & pricing** for existing installs. For a fresh install, defaults are in `src/booking.js`; `src/rates.js` and the seed command populate missing rows only. Editing seed defaults will not change prices already in PostgreSQL. Existing booking estimates remain snapshots. |
| Washing bays | **Staff dashboard → Settings**, register actual physical bays. Cars and motorcycles share the same bays. Avoid copying reservations from another business. |
| Operating hours, days, local time zone | Currently Monday–Saturday 07:00–17:00, Sunday closed, Africa/Nairobi. Edit customer copy and inputs in `public/index.html`/`gallery.html`, opening indicator in `public/js/script.js`, date rules in `public/js/booking-calculator.js` and `src/booking.js`, staff scheduler in `public/admin.html`, `public/js/admin.js` and `src/admin.js`, constraints in `src/db/schema.sql`, and relevant test fixtures. SQL scheduling constraints and client/server rules must agree. |
| Currency, currency display and rounding | Currently KES, whole shillings and nearest-KES-50 package rounding. Review `src/booking.js`, `public/js/booking-calculator.js`, `public/js/admin.js`, HTML labels, `src/db/schema.sql` and tests if the buyer wants another currency or pricing policy. |
| Customer phone country format | Kenya's +254 mobile validation/search is in `src/booking.js`, `src/phone.js`, `public/js/booking-calculator.js`, `public/js/admin.js` and the form placeholders/constraints. Review `src/admin.js` and the maximum stored phone length in SQL for international deployment. Keep unchanged for a Kenyan buyer unless their needs differ. |
| Database and staff accounts | New buyer-owned PostgreSQL database and `DATABASE_URL`. Bootstrap buyer staff with `ADMIN_PASSWORD` only for an empty staff table or create accounts using `npm run staff:add -- <username>`. Do not transfer seller password hashes, sessions, test customers or bookings by default. All staff currently have the same permissions. |
| Manual WhatsApp and customer contact | Buyer staff sign into their WhatsApp account on their device or WhatsApp Web. No Meta developer app, access token, sender ID or approved template is required. Update the business name in `completionMessage` in `public/js/admin.js`; preserve customer consent for WhatsApp, and test staff-confirmed contact history. |
| Hosting, domain and secrets | Buyer-owned hosting account, DNS, HTTPS certificate, deployment environment and DB backups. Use `NODE_ENV=production`, a platform-appropriate `PORT`, and the buyer's own secrets. Never send seller `.env`. |
| Repository, license and asset ownership | Transfer or deliver the agreed source repository. Update package metadata, links and release information in `package.json` as appropriate; regenerate lockfile through npm if needed. The current package license label alone does not establish the scope of the sale or rights to photographs and other assets. Confirm these rights in the sale agreement. Internal JS names and stable storage keys (e.g. `TariQBooking`, `tariq-sidebar-collapsed`) can stay unless changed consistently for a rebrand. |
| Payment ownership | Buyer-owned merchant account, settlement bank/mobile account, API keys, payment policy and HTTPS webhook URL. Configure the implemented direct Daraja integration using the current setup guide. |

## 3. Is it easy to hand over?

The code has good separation: HTML/CSS/JS are distinct, Express handles requests, PostgreSQL stores operational data, and prices and bays are editable through the existing admin dashboard. Secrets are already environment-based. A buyer can take control of pricing, bays, staff and provider credentials without rewriting core logic. However, comprehensive rebranding is **not yet a one-screen operation**. Identity, public contact details, business hours, locale, gallery presentation and some service metadata are duplicated across layers. Changing them inconsistently can lead to conflicting customer and staff behavior.

Recommended next enhancement (not implemented in this documentation pass): create a validated singleton `business_settings` record or `src/config/business.js` for each installation and a safe read-only public business-config API. Put name, contact, location, display colors, hours and enabled features in a dedicated admin Business Profile page. Share hours/time-zone validation between browser, backend and scheduling constraints; migrate SQL constraints deliberately rather than trusting only the UI. Retain secret provider keys exclusively in the hosting environment. For multiple buyers, provide one independent deployment/database each until tenant isolation and authorization have been explicitly designed and tested.

## 4. Buyer setup and acceptance checklist

1. Agree sale scope (source or license, domain, hosting, image rights, support, payment setup and data ownership). Provide a clean release and confirm what is transferred.
2. Replace identity, contacts, images, business location and business policies using the table above. Search the repository for remaining `TariQ`, the old public phone in all formats, `Africa/Nairobi`, old URLs and any seller-specific details. Review the results manually; internal IDs need not all be renamed.
3. Provision a fresh PostgreSQL database under the buyer's account. Run `npm ci`, copy `.env.example` into a new private `.env` for local setup (or set variables in the host), configure `DATABASE_URL`, and run `npm run migrate`. The migration seeds missing rates; don't copy the seller's database. Use a dedicated restricted database account and review production permissions.
4. Provision the buyer's staff accounts. If a bootstrap password was used, remove it from deployment configuration after account creation. `ADMIN_PASSWORD` changes do not reset existing passwords. Use `npm run staff:add -- <username>` to create additional individual accounts; deliver generated credentials privately. Revoke old access and rotate all secrets.
5. Start with `npm start`; open the customer page and `/admin.html`. Set bays, service prices and discounts. `npm run seed:rates` is only for missing catalog rows. `npm run dev` is the local watch/restart workflow, not production hosting.
6. Sign in to the buyer's WhatsApp on the staff device, use consenting test recipients, send a manual completion message, and confirm the date, staff member and method appear in history.
7. Run `npm test` and, against a dedicated test database, `npm run test:db`. Perform manual desktop and phone tests: all four vehicle types, package discounts, selection and review, duplicate submissions, staff login/logout, overlapping bay prevention, cancellation, price changes, and opt-in notifications. Confirm actual customer contact separately from opening a link.
8. Deploy behind HTTPS, with production settings, monitored logs, backup and restore procedure, secret rotation, access/account recovery procedures and a documented upgrade process. Test production availability, privacy, session security and the public/administrative flows. Review account roles and the exposure of administrative endpoints before accepting public traffic.
9. Do not ship `.env`, API tokens, customer information, private logs or database dumps. `.gitignore` protects environment files from ordinary commits, but does not remove already committed history. Review Git history and release contents for secrets and rotate any that were exposed. Transfer domain, repository, hosting, database, backup and vendor account administration to the buyer; revoke seller access as agreed.
10. Configure Daraja and complete sandbox and buyer acceptance tests before describing the product as live-payment-enabled. Estimated booking values and verified live collections are separately labelled.
