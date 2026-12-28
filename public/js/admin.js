/**
 * @file Staff dashboard rendering and interaction. Authenticated PostgreSQL-backed APIs remain authoritative.
 */
/**
 * Find a staff element by ID.
 * @param {string} id - Stable identifier or HTML element ID.
 * @returns {HTMLElement|null}
 */
const el = id => document.getElementById(id);
/**
 * Convert an underscored identifier to readable text.
 * @param {string} s - Identifier or label.
 * @returns {string}
 */
const label = s => String(s || '').replaceAll('_', ' ');
/**
 * Capitalize words in a readable label.
 * @param {string} s - Identifier or label.
 * @returns {string}
 */
const title = s => label(s).replace(/\b\w/g, c => c.toUpperCase());
/**
 * Format numeric values for the Kenyan locale.
 * @param {number} n - Numeric value or fixture node.
 * @returns {string}
 */
const number = n => Number(n || 0).toLocaleString('en-KE');
/**
 * Format a KES estimated value, not collected revenue.
 * @param {number} n - Numeric value or fixture node.
 * @returns {string}
 */
const money = n => 'KES ' + number(n);
// Display names mirror stable backend catalog IDs; update consistently when changing services.
const serviceNames = { body: 'Body Wash', engine: 'Engine Wash', vacuum: 'Vacuum Cleaning', polish: 'Polishing & Buffing', carpet: 'Carpet Cleaning', leather: 'Leather Cleaning', bike_body: 'Motorcycle Body Wash', bike_engine: 'Engine Exterior Cleaning', bike_rims: 'Rim & Wheel Detailing', bike_chain: 'Chain Cleaning & Lubrication', bike_polish: 'Motorcycle Polishing & Buffing', bike_seat: 'Motorcycle Seat Cleaning' };
const packageNames = { quick: 'Quick Clean', full: 'Full Clean', showroom: 'Showroom Finish', bike_quick: 'Quick Bike Wash', bike_full: 'Full Bike Clean', bike_showroom: 'Showroom Bike Finish' };
const vehicleNames = { saloon: 'Saloon / hatchback', suv: 'SUV / pickup', van: 'Van / matatu', motorcycle: 'Motorcycle / Sport Bike' };
/**
 * Resolve the vehicle display label or readable fallback.
 * @param {string} id - Stable identifier or HTML element ID.
 * @returns {string}
 */
const vehicleLabel = id => vehicleNames[id] || title(id);
/**
 * Resolve vehicle or package-discount display label.
 * @param {Object} rate - Current database rate row.
 * @returns {string}
 */
const rateVehicleLabel = rate => rate.vehicle === 'discount' ? (rate.item.startsWith('bike_') ? 'Motorcycle package discount' : 'Car / van package discount') : vehicleLabel(rate.vehicle);
/**
 * Combine package and individual service names into a booking description.
 * @param {Object} b - Booking record.
 * @returns {string}
 */
const serviceLabel = b => [b.package_id && (packageNames[b.package_id] || title(b.package_id)) + ' package', ...(b.service_ids || []).map(s => serviceNames[s] || title(s))].filter(Boolean).join(' + ') || 'Service not specified';
const businessProfile = () => globalThis.TariQBusiness?.current() || { name:'TariQ CarWash', open:'07:00',close:'17:00',days:[1,2,3,4,5,6] };
const statusNames = { awaiting_contact: 'Awaiting contact', notified: 'Notified', legacy_accepted: 'Previously accepted by WhatsApp' };
const contactMethodNames = { whatsapp: 'WhatsApp', call: 'Phone call', other: 'Other channel' };
// Navigation, pagination, pending drawer and refresh revisions are browser-only state.
let view = 'overview';
const viewNames = { overview: 'Overview', bookings: 'Bookings', schedule: 'Bay schedule', analytics: 'Revenue analytics', customers: 'Customers', notifications: 'Notifications', settings: 'Settings & pricing' };
let bookingMode = 'table', bookingData = null, detailRevision = 0;
let scheduleDay = '', scheduleMarkers = [];
let revision = 0;
let page = 0, customerPage = 0, notificationPage = 0;
let customerPhone = '', bookingId = '';
let rates = [];
let sidebarMedia, drawerOpen = false, navigationRevision = 0;

/**
 * Create a DOM element using safe textContent.
 * @param {string} tag - HTML tag name.
 * @param {string} cls - CSS class name.
 * @param {string} text - Visible display text.
 * @returns {HTMLElement}
 */
function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
/**
 * Create a button whose action uses centralized error handling.
 * @param {string} text - Visible display text.
 * @param {string} cls - CSS class name.
 * @param {Function} fn - Action callback.
 * @returns {HTMLButtonElement}
 */
function button(text, cls, fn) {
    const b = node('button', cls, text); b.type = 'button'; b.onclick = action(fn); return b;
}
/**
 * Create a call link for a validated Kenyan mobile number.
 * @param {string} phone - Normalized or user-entered phone number.
 * @returns {HTMLAnchorElement}
 */
function phoneLink(phone) {
    const a = node('a', 'phone-link', '+' + phone);
    if (/^254[17]\d{8}$/.test(phone)) a.href = 'tel:+' + phone;
    return a;
}
/**
 * Build a status badge and state attribute.
 * @param {string} status - Allowed booking or notification status.
 * @param {string} [text] - Visible display text.
 * @returns {HTMLElement}
 */
function badge(status, text = title(status)) {
    const b = node('span', 'status-badge', text); b.dataset.state = status; return b;
}
/**
 * Render an empty state in the supplied container.
 * @param {HTMLElement} container - Target element.
 * @param {string} text - Visible display text.
 * @returns {void}
 */
function empty(container, text) { container.replaceChildren(node('p', 'empty-state', text)); }
/**
 * Format the Nairobi calendar date.
 * @param {Date|string} [date] - Calendar date or reference instant.
 * @returns {string}
 */
function businessDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
}
/**
 * Move an ISO date by the signed number of calendar days.
 * @param {string} day - ISO calendar date.
 * @param {number} amount - Amount or signed day offset, depending on the operation.
 * @returns {string}
 */
function offsetDate(day, amount) {
    const date = new Date(day + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10);
}
/**
 * Display an ISO date in Kenyan format without timezone drift.
 * @param {string} day - ISO calendar date.
 * @param {boolean} [short] - Use abbreviated display.
 * @returns {string}
 */
function dateLabel(day, short = false) {
    if (!day) return '—';
    return new Date(day.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', ...(short ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}
/**
 * Apply or clear a customer's exact-phone history context.
 * @param {string} [phone] - Normalized or user-entered phone number.
 * @param {string} [name] - Display name or field label.
 * @returns {void}
 */
function setHistory(phone = '', name = '') {
    customerPhone = phone; bookingId = '';
    el('history-filter').hidden = !phone;
    el('history-label').textContent = phone ? 'Booking history for ' + (name || '+' + phone) : '';
}
/**
 * Reset booking filters, history context and page.
 * @returns {void}
 */
function clearBookingFilters() { el('q').value = ''; el('date').value = ''; el('status').value = ''; el('booking-vehicle').value = ''; setHistory(); page = 0; }
/**
 * Toggle desktop sidebar and optionally store the browser preference.
 * @param {boolean} collapsed - Whether navigation is collapsed.
 * @param {boolean} [persist] - Whether to persist the preference.
 * @returns {void}
 */
function setSidebarCollapsed(collapsed, persist = true) {
    el('desk').dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    const toggle = el('sidebar-toggle'), text = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', text); toggle.title = text;
    if (persist) { try { localStorage.setItem('tariq-sidebar-collapsed', String(collapsed)); } catch { /* Storage may be unavailable. */ } }
}
/**
 * Toggle the mobile drawer, inert content, aria attributes and keyboard focus.
 * @param {boolean} requested - Desired open or closed state.
 * @param {boolean} [restoreFocus] - Restore focus after closing.
 * @returns {void}
 */
function setDrawerOpen(requested, restoreFocus = true) {
    const mobile = Boolean(sidebarMedia?.matches), previous = drawerOpen;
    drawerOpen = Boolean(requested && mobile && !el('desk').hidden);
    el('desk').dataset.drawer = drawerOpen ? 'open' : 'closed';
    const sidebar = el('staff-sidebar'), menu = el('mobile-menu');
    menu.setAttribute('aria-expanded', String(drawerOpen));
    menu.setAttribute('aria-label', drawerOpen ? 'Close navigation' : 'Open navigation');
    el('sidebar-backdrop').hidden = !drawerOpen;
    sidebar.inert = mobile && !drawerOpen;
    document.querySelector('.pages').inert = drawerOpen;
    document.querySelector('.topbar').inert = drawerOpen;
    document.body.classList.toggle('drawer-open', drawerOpen);
    if (drawerOpen) {
        sidebar.setAttribute('role', 'dialog'); sidebar.setAttribute('aria-modal', 'true');
        if (!previous) el('sidebar-close').focus();
    } else {
        sidebar.removeAttribute('role'); sidebar.removeAttribute('aria-modal');
        if (previous && restoreFocus && mobile && !menu.hidden) menu.focus();
    }
}
/**
 * Reconcile sidebar and accessibility state after a breakpoint change.
 * @returns {void}
 */
function syncSidebarMode() {
    const menu = el('mobile-menu'), mobile = Boolean(sidebarMedia?.matches);
    menu.hidden = el('desk').hidden || !mobile;
    const focusInSidebar = el('staff-sidebar').contains(document.activeElement);
    setDrawerOpen(false, false);
    if (mobile && focusInSidebar && !menu.hidden) menu.focus();
}
/**
 * Refresh the East Africa Time clock.
 * @param {Date} [now] - Reference instant; defaults to the current time.
 * @returns {void}
 */
function updateSidebarClock(now = new Date()) {
    const time = el('sidebar-clock');
    time.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    time.dateTime = now.toISOString();
}
/**
 * Display a capped navigation count with full accessible description.
 * @param {string} badgeId - Badge element ID.
 * @param {string} navId - Navigation element ID.
 * @param {string} label - Accessible label.
 * @param {number} count - Operational count.
 * @param {string} description - Supporting description.
 * @returns {void}
 */
function setNavigationBadge(badgeId, navId, label, count, description) {
    const badge = el(badgeId), nav = el(navId);
    const total = Number.isSafeInteger(count) && count > 0 ? count : 0;
    badge.hidden = total === 0;
    badge.textContent = total > 99 ? '99+' : String(total);
    const accessible = label + (total ? ', ' + number(total) + ' ' + description : '');
    nav.setAttribute('aria-label', accessible); nav.title = accessible;
}
/**
 * Render pending booking and notification attention counts, not unread chats.
 * @param {Object} [data] - Response payload from the associated API.
 * @returns {void}
 */
function renderNavigationCounts(data = {}) {
    setNavigationBadge('pending-badge', 'nav-bookings', 'Bookings', data.pendingBookings, data.pendingBookings === 1 ? 'pending booking' : 'pending bookings');
    setNavigationBadge('whatsapp-badge', 'nav-whatsapp', 'Notifications', data.whatsappAttention, data.whatsappAttention === 1 ? 'completion notification needs attention' : 'completion notifications need attention');
    setNavigationBadge('header-alert-badge', 'header-alerts', 'Customer notifications', data.whatsappAttention, data.whatsappAttention === 1 ? 'notification needs attention' : 'notifications need attention');
}
/**
 * Fetch counts while signed in and visible; discard stale responses.
 * @returns {Promise<void>}
 */
async function refreshNavigationCounts() {
    if (el('desk').hidden || document.hidden) return;
    const current = ++navigationRevision;
    try {
        const data = await api('navigation-counts');
        if (current === navigationRevision && !el('desk').hidden) renderNavigationCounts(data);
    } catch {
        if (current === navigationRevision) renderNavigationCounts();
    }
}
/**
 * Switch between login and dashboard, clearing sensitive UI state on logout.
 * @param {boolean} active - Whether the user is signed in.
 * @returns {void}
 */
function signedIn(active) {
    el('desk').hidden = el('logout').hidden = el('header-tools').hidden = !active;
    el('login-panel').hidden = active;
    document.body.classList.toggle('signed-in', active);
    el('mobile-menu').hidden = !active || !sidebarMedia?.matches;
    if (!active) {
        navigationRevision++; renderNavigationCounts(); setDrawerOpen(false, false);
        revision++; page = customerPage = notificationPage = 0; clearBookingFilters();
        el('customer-q').value = ''; el('notification-status').value = 'attention';
        for (const id of ['list', 'statistics-grid', 'schedule-summary', 'schedule-list', 'analytics-summary', 'analytics-chart', 'popular-items', 'customer-list', 'notification-summary', 'notification-list', 'configured', 'rate', 'payment-metrics', 'payment-daily', 'payment-ledger']) el(id)?.replaceChildren();
        closeDetails(); bookingData = null; rates = []; scheduleMarkers = []; scheduleDay = ''; el('global-q').value = ''; el('rate-search').value = ''; el('rate-category').value = 'all'; el('profile-name').textContent = 'Staff'; el('profile-initial').textContent = 'S';
        for (const id of ['overview-metrics', 'overview-chart', 'overview-attention', 'overview-upcoming', 'overview-availability', 'booking-quick-filters', 'rate-list']) el(id).replaceChildren();
        el('loading-bar').hidden = true; activate('overview');
    }
}
/**
 * Send staff JSON requests and translate errors into staff-readable messages.
 * @param {string} path - Endpoint path.
 * @param {string} [method] - HTTP request method.
 * @param {Object|string} [body] - Request payload.
 * @returns {Promise<Object|undefined>}
 * @throws {Error} Network or unsuccessful HTTP response.
 */
async function api(path, method = 'GET', body = {}) {
    const response = await fetch('/api/admin/' + path, {
        method, headers: { 'Content-Type': 'application/json', 'X-Staff': '1' },
        body: method === 'GET' ? undefined : JSON.stringify(body)
    });
    if (response.status === 401) signedIn(false);
    if (!response.ok) {
      const details = await response.json().catch(() => null);
      if ([400,409,422,503].includes(response.status) && typeof details?.message === 'string') throw new Error(details.message);
      throw new Error(({
        400: 'Check the selected filters or form values.', 401: 'Please sign in with your staff password.',
        422: 'Choose a bay and time within the configured opening hours.',
        423: 'This bay is already booked. Choose another bay or time.',
        409: 'Booking changed, already exists, or time has passed. Refresh and try again.',
        429: 'Too many attempts. Try again in ten minutes.',
        503: 'The service is temporarily unavailable.'
    })[response.status] || 'Request failed. Please retry.');
    }
    if (response.status !== 204) return response.json();
}
/**
 * Wrap a staff action with centralized feedback and asynchronous error handling.
 * @param {Function} fn - Action callback.
 * @returns {Function}
 */
function action(fn) {
    return async event => {
        event?.preventDefault(); el('message').textContent = '';
        el('drawer-message').hidden = true;
        try { await fn(); } catch (error) {
            const target = el('detail-drawer').open ? el('drawer-message') : el('message');
            target.hidden = false; target.textContent = error.message;
        }
    };
}
/**
 * Translate notification state into honest delivery and booking feedback.
 * @param {Object} result - Server result.
 * @returns {string}
 */
function notificationMessage(result) {
    if (result.notification === 'awaiting_contact') return 'Booking completed. Choose an available contact action, then mark the customer as notified.';
    if (result.notification === 'notified') return result.bookingId ? 'Booking #' + result.bookingId + ' updated; contact already recorded.' : 'Customer contact recorded.';
    if (result.notification === 'legacy_accepted') return 'Booking updated. A previous WhatsApp API acceptance is on record; delivery was not verified.';
    return result.bookingId ? 'Updated booking #' + result.bookingId : 'Booking updated.';
}
/**
 * Switch dashboard view and navigation state.
 * @param {string} next - Dashboard view identifier.
 * @returns {void}
 */
function activate(next) {
    view = next;
    el('breadcrumb-view').textContent = viewNames[next]; el('profile-menu').open = false;
    document.querySelectorAll('.view').forEach(section => section.hidden = section.id !== 'view-' + next);
    document.querySelectorAll('[data-view]').forEach(b => {
        if (b.dataset.view === next) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
}
/**
 * Activate the view and refresh its data.
 * @param {string} next - Dashboard view identifier.
 * @returns {Promise<void>}
 */
async function openView(next) { activate(next); await refreshView(); }
/**
 * Render the active view, preventing stale asynchronous responses after navigation.
 * @returns {Promise<void>}
 */
async function refreshView() {
    const current = ++revision, selected = view;
    /**
     * Check that the response belongs to the current view revision.
     * @returns {boolean}
     */
    const valid = () => current === revision && selected === view;
    el('loading-bar').hidden = false;
    try {
        if (selected === 'overview') {
            const data = await api('overview'); if (!valid()) return;
            signedIn(true); renderOverview(data);
        } else if (selected === 'bookings') {
            const params = new URLSearchParams({ page, q: el('q').value, date: el('date').value, status: el('status').value, vehicle: el('booking-vehicle').value, customerPhone, bookingId });
            const [data, stats] = await Promise.all([api('bookings?' + params), api('statistics')]);
            if (!valid()) return;
            signedIn(true); renderBookings(data); renderStatistics(stats);
        } else if (selected === 'schedule') {
            const data = await api('schedule?' + new URLSearchParams({ date: el('schedule-date').value })); if (valid()) renderSchedule(data);
        } else if (selected === 'analytics') {
            const [data, ledger] = await Promise.all([api('analytics?' + new URLSearchParams({ days: el('analytics-days').value })),api('payments')]); if (valid()) { renderAnalytics(data); renderPaymentLedger(ledger); }
        } else if (selected === 'customers') {
            const data = await api('customers?' + new URLSearchParams({ page: customerPage, q: el('customer-q').value })); if (valid()) renderCustomers(data);
        } else if (selected === 'notifications') {
            const data = await api('notifications?' + new URLSearchParams({ page: notificationPage, status: el('notification-status').value })); if (valid()) renderNotifications(data);
        } else if (selected === 'settings') {
            const data = await api('settings'); if (valid()) renderSettings(data);
        }
        if (valid()) void refreshNavigationCounts();
    } finally { if (valid()) el('loading-bar').hidden = true; }
}
/**
 * Synchronize previous and next controls and current page.
 * @param {string} prefix - Pagination control prefix.
 * @param {number} current - Current metric or page value.
 * @param {boolean} more - Whether more results exist.
 * @returns {void}
 */
function paginate(prefix, current, more) {
    el(prefix + 'prev').disabled = current <= 0; el(prefix + 'next').disabled = !more; el(prefix + 'page').textContent = 'Page ' + (current + 1);
}
/**
 * Close the detail drawer and invalidate pending requests.
 * @returns {void}
 */
function closeDetails() {
    detailRevision++;
    const dialog = el('detail-drawer'); if (dialog.open) dialog.close();
    el('detail-body').replaceChildren(); el('drawer-message').hidden = true;
}
/**
 * Open or update the accessible drawer title and content.
 * @param {string} name - Display name or field label.
 * @param {HTMLElement} content - Drawer content.
 * @returns {void}
 */
function openDetails(name, content) {
    el('detail-title').textContent = name; el('detail-body').replaceChildren(content); el('drawer-message').hidden = true;
    if (!el('detail-drawer').open) el('detail-drawer').showModal();
}
/**
 * Fetch an exact booking and render an editable detail card.
 * @param {string} id - Stable identifier or HTML element ID.
 * @returns {Promise<void>}
 */
async function showBooking(id) {
    const current = ++detailRevision;
    openDetails('Booking #' + id, node('p', 'muted', 'Loading booking details...'));
    const data = await api('bookings?' + new URLSearchParams({ bookingId: String(id) }));
    if (current !== detailRevision || !el('detail-drawer').open) return;
    if (!data.bookings.length) return empty(el('detail-body'), 'This booking is no longer available.');
    el('detail-body').replaceChildren(renderBooking(data.bookings[0], data.statuses, data.bays));
}
/**
 * Open bookings filtered by a customer's exact phone.
 * @param {string} phone - Normalized or user-entered phone number.
 * @param {string} name - Display name or field label.
 * @returns {Promise<void>}
 */
async function showHistory(phone, name) {
    closeDetails(); clearBookingFilters(); setHistory(phone, name); await openView('bookings');
}
/**
 * Prepare a plain-text service completion message from the selected booking.
 * @param {Object} b - Booking record containing customer name and reference.
 * @returns {string} Message for staff to send manually.
 */
function completionMessage(b) {
    return 'Hello ' + b.customer_name + ', your ' + businessProfile().name + ' booking #' + b.id + ' is complete and your vehicle is ready for collection. Thank you for choosing ' + businessProfile().name + '!';
}
/**
 * Build a safe WhatsApp deep link only for a consenting customer with a valid number.
 * @param {Object} b - Booking record, including consent and phone.
 * @returns {string|null} Encoded WhatsApp link or null when unavailable.
 */
function completionWhatsAppUrl(b) {
    if (b.status !== 'completed' || !b.whatsapp_updates_opt_in || !/^254[17]\d{8}$/.test(b.phone)) return null;
    return 'https://wa.me/' + b.phone + '?text=' + encodeURIComponent(completionMessage(b));
}
/**
 * Format a stored staff confirmation or legacy acceptance timestamp in Kenya time.
 * @param {string} value - Timestamp returned by PostgreSQL.
 * @returns {string}
 */
function contactTimestamp(value) {
    return new Date(value).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) + ' EAT';
}
/**
 * Copy the prepared message, falling back to a visible selectable preview on HTTP LAN origins.
 * @param {HTMLTextAreaElement} field - Read-only message preview.
 * @param {HTMLDetailsElement} preview - Expandable preview region.
 * @param {HTMLElement} feedback - Local status feedback.
 * @returns {Promise<void>}
 */
async function copyCompletionMessage(field, preview, feedback) {
    try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(field.value); feedback.textContent = 'Message copied. Send it using your chosen contact channel.'; return; }
    } catch { /* Clipboard permissions may be unavailable on local HTTP. */ }
    preview.open = true; field.focus(); field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* Keep the selected preview available. */ }
    feedback.textContent = copied ? 'Message copied. Send it using your chosen contact channel.' : 'Copy the selected message using your device’s copy command.';
}
/**
 * Render manual customer contact actions and the persistent staff confirmation record.
 * Opening WhatsApp or the dialer never marks a booking as notified.
 * @param {Object} b - Completed booking or historic contact record.
 * @returns {HTMLElement}
 */
function completionPanel(b) {
    const panel = node('section', 'completion-panel');
    const state = b.notification_status || 'awaiting_contact';
    const head = node('div', 'completion-heading'); head.append(node('strong', '', 'Customer notification'), badge(state, statusNames[state] || title(state))); panel.append(head);
    if (state === 'notified') {
        panel.append(node('p', 'completion-history', (contactMethodNames[b.completion_notification_method] || 'Contact') + ' recorded by ' + b.completion_notified_by + ' · ' + contactTimestamp(b.completion_notified_at)));
        return panel;
    }
    if (state === 'legacy_accepted') {
        panel.append(node('p', 'muted', 'Previous API acceptance' + (b.legacy_accepted_at ? ' · ' + contactTimestamp(b.legacy_accepted_at) : '') + '. Delivery was not verified. Confirm only after contacting the customer.'));
    }
    if (b.status !== 'completed') return panel;
    const feedback = node('p', 'completion-feedback'); feedback.setAttribute('role', 'status');
    const actions = node('div', 'completion-actions');
    const url = completionWhatsAppUrl(b);
    if (url) {
        const link = node('a', 'contact-action contact-whatsapp', 'Notify via WhatsApp'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; actions.append(link);
    } else panel.append(node('p', 'muted', b.whatsapp_updates_opt_in ? 'WhatsApp number is invalid; use another verified contact channel.' : 'Customer did not opt in to WhatsApp updates. Use a phone call or another agreed channel.'));
    if (/^254[17]\d{8}$/.test(b.phone)) {
        const call = node('a', 'contact-action contact-secondary', 'Call customer'); call.href = 'tel:+' + b.phone; actions.append(call);
    }
    const preview = node('details', 'completion-preview');
    const field = node('textarea', 'completion-message-preview'); field.readOnly = true; field.rows = 3; field.value = completionMessage(b); field.setAttribute('aria-label', 'Personalized completion message');
    preview.append(node('summary', '', 'Preview completion message'), field);
    actions.append(button('Copy completion message', 'secondary', () => copyCompletionMessage(field, preview, feedback)));
    panel.append(actions, preview);
    const confirmRow = node('div', 'completion-confirm');
    const method = node('select', 'completion-method'); method.setAttribute('aria-label', 'How did you contact customer for booking ' + b.id); method.add(new Option('Select contact method', ''));
    if (url) method.add(new Option('WhatsApp', 'whatsapp'));
    if (/^254[17]\d{8}$/.test(b.phone)) method.add(new Option('Phone call', 'call'));
    method.add(new Option('Other agreed channel', 'other')); method.value = '';
    const mark = button('Mark as notified', 'contact-confirm-button', async () => {
        if (!method.value) return;
        mark.disabled = true;
        try {
            await api('bookings/' + b.id + '/mark-notified', 'POST', { method: method.value });
            closeDetails(); await refreshView(); el('message').textContent = 'Customer contact recorded for booking #' + b.id + '.';
        } finally { mark.disabled = !method.value; }
    });
    mark.disabled = true; method.onchange = () => { mark.disabled = !method.value; };
    const fieldLabel = node('label', 'completion-method-label', 'Contact method used'); fieldLabel.append(method);
    confirmRow.append(fieldLabel, mark); panel.append(node('p', 'completion-instruction', 'Send the message or reach the customer first, then record the contact below.'), confirmRow, feedback);
    return panel;
}
/**
 * Build the booking card with identity, service details, status and bay/time controls.
 * @param {Object} b - Booking record.
 * @param {string[]} statuses - Allowed booking statuses.
 * @param {number[]} bays - Configured physical bay identifiers.
 * @returns {HTMLElement}
 */
function renderBooking(b, statuses, bays) {
    const card = node('article', 'booking-card'); card.dataset.status = b.status;
    const head = node('div', 'booking-head');
    const identity = node('div', 'booking-identity');
    const avatar = node('span', 'avatar', b.customer_name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()); avatar.setAttribute('aria-hidden', 'true');
    const who = node('div', 'booking-who'); who.append(node('h3', '', b.customer_name), phoneLink(b.phone)); identity.append(avatar, who);
    const headingRight = node('div', 'booking-heading-right'); headingRight.append(node('span', 'booking-ref', 'Booking #' + b.id), badge(b.status)); head.append(identity, headingRight);
    const info = node('div', 'booking-facts');
    /**
     * Create a labeled booking fact.
     * @param {string} name - Display name or field label.
     * @param {string|number} value - Input or display value.
     * @returns {HTMLElement}
     */
    const fact = (name, value) => { const item = node('div', 'booking-fact'); item.append(node('span', 'fact-label', name), node('strong', 'fact-value', value)); return item; };
    info.append(fact('Requested date', dateLabel(b.day)), fact('Preferred time', b.preferred_time?.slice(0, 5) || 'Flexible'), fact('Vehicle', vehicleNames[b.vehicle_id] || title(b.vehicle_id)), fact('Estimated total', money(b.estimated_total)));
    const detail = node('div', 'booking-service'); detail.append(node('span', 'fact-label', 'Services'), node('strong', '', serviceLabel(b)));
    if (b.bay && b.starts && b.ends) detail.append(node('span', 'muted', 'Bay ' + b.bay + ' · ' + b.starts.slice(0, 5) + '–' + b.ends.slice(0, 5) + ' EAT'));
    if (b.notes) { const notes = node('div', 'booking-notes'); notes.append(node('span', 'fact-label', 'Customer notes'), node('p', '', b.notes)); detail.append(notes); }
    const controls = node('div', 'booking-controls');
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Status for booking ' + b.id);
    for (const s of statuses) select.add(new Option(title(s), s)); select.value = b.status;
    /**
     * Wrap a control in a visible label.
     * @param {string} name - Display name or field label.
     * @param {Object} input - Form values or input element.
     * @returns {HTMLElement}
     */
    const wrapField = (name, input) => { const wrap = node('label', '', name); wrap.append(input); return wrap; };
    const slot = node('div', 'slot'); const bay = document.createElement('select'); bay.add(new Option(bays.length ? 'Select bay' : 'No bays configured', ''));
    for (const id of bays) bay.add(new Option('Bay ' + id, id)); bay.value = b.bay || '';
    /**
     * Create a time picker limited to business hours.
     * @param {string|number} value - Input or display value.
     * @returns {HTMLInputElement}
     */
    const timeInput = value => { const input = document.createElement('input'); input.type = 'time'; input.min = businessProfile().open; input.max = businessProfile().close; input.value = value?.slice(0, 5) || ''; return input; };
    const start = timeInput(b.starts || b.preferred_time), end = timeInput(b.ends);
    slot.append(wrapField('Bay', bay), wrapField('Start (EAT)', start), wrapField('Finish (EAT)', end));
    select.onchange = () => { slot.hidden = !['confirmed', 'in_progress'].includes(select.value); }; select.onchange();
    const save = button('Update status', '', async () => {
        save.disabled = true;
        try {
            const result = await api('bookings/' + b.id + '/status', 'PATCH', { previous: b.status, status: select.value, bay: Number(bay.value), starts: start.value, ends: end.value });
            closeDetails(); await refreshView(); result.bookingId = b.id; el('message').textContent = notificationMessage(result);
        } finally { save.disabled = false; }
    });
    const actions = node('div', 'booking-actions'); actions.append(wrapField('Booking status', select), slot, save);
    controls.append(actions);
    if (b.status === 'completed' || b.notification_status === 'notified' || b.notification_status === 'legacy_accepted') controls.append(completionPanel(b));
    if (b.payment_authorized_at) controls.append(bookingPaymentPanel(b));
    card.append(head, info, detail, controls); return card;
}
/** Render the payment-link controls and verified amounts for the authorized booking. */
function bookingPaymentPanel(b) {
    const panel=node('section','completion-panel'), paid=Number(b.paid_live||0), testPaid=Number(b.paid_sandbox||0);
    panel.append(node('strong','','M-PESA payment'),node('p','muted','Preference: '+title(b.payment_preference||'deposit')+' · Deposit '+(b.deposit_percent||30)+'%'),node('p','','Verified live paid: '+money(paid)+' · Balance: '+money(Math.max(0,b.estimated_total-paid))));
    if(testPaid)panel.append(node('p','muted','Sandbox test receipts: '+money(testPaid)+' (not real money)'));
    if(['confirmed','in_progress','completed'].includes(b.status)) {
        const field=node('input','payment-link-field');field.readOnly=true;field.hidden=true;field.setAttribute('aria-label','Secure customer payment link');
        const share=node('a','contact-secondary','Open WhatsApp payment message');share.hidden=true;share.target='_blank';share.rel='noopener noreferrer';
        const generate=button('Generate payment link','secondary',async()=>{const r=await api('bookings/'+b.id+'/payment-link','POST');field.value=new URL(r.link,location.origin).href;field.hidden=false;field.focus();field.select();if(b.whatsapp_updates_opt_in){share.href='https://wa.me/'+b.phone+'?text='+encodeURIComponent('Hello '+b.customer_name+', '+businessProfile().name+' has confirmed availability for booking #'+b.id+'. Open your private M-PESA payment link to view the amount due: '+field.value);share.hidden=false;}try{await navigator.clipboard.writeText(field.value);el('message').textContent='Payment link copied. Share privately with the customer.';}catch{el('message').textContent='Copy the selected secure payment link and share privately.';}});
        panel.append(generate,field,share,node('p','muted','A new link expires in seven days and replaces the previous link. No charge occurs until the customer approves their own M-PESA prompt.'));
    }
    return panel;
}
/** Render verified financial metrics separately from booking estimates. */
function renderPaymentLedger(data) {
    el('payment-metrics').replaceChildren(metric('Verified live collections',money(data.summary.live_collected),'Gross collected','positive'),metric('Outstanding balances',money(data.outstanding),'Confirmed non-test bookings'),metric('Pending reconciliation',number(data.summary.processing)),metric('Sandbox test receipts',money(data.summary.sandbox_collected),'Not real revenue'));
    if(!data.daily.length)empty(el('payment-daily'),'No verified live collections yet.');else el('payment-daily').replaceChildren(dataTable(['Date (EAT)','Verified amount'],data.daily.map(r=>[r.day,money(r.amount)])));
    if(!data.rows.length)empty(el('payment-ledger'),'No payment attempts recorded.');else el('payment-ledger').replaceChildren(dataTable(['Booking','Amount','Mode','Status / receipt','Action'],data.rows.map(r=>[stacked('#'+r.booking_id,r.customer_name),money(r.amount_kes),title(r.mode),stacked(title(r.status),r.status==='succeeded'?r.id:''),['pending','uncertain'].includes(r.status)?button('Verify','secondary small',async()=>{await api('payments/'+r.id+'/verify','POST'); await refreshView();}):node('span','muted','—')])));
}
/**
 * Store returned bookings and statuses, render the current mode and pagination.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderBookings(data) {
    if (el('status').options.length === 1) for (const s of data.statuses) el('status').add(new Option(title(s), s));
    bookingData = data; renderBookingList();
    paginate('', page, data.more);
}
/**
 * Construct a table with accessible column headers and safe text or node cells.
 * @param {string[]} headers - Table headers.
 * @param {Array} rows - Table or dataset rows.
 * @returns {HTMLElement}
 */
function dataTable(headers, rows) {
    const wrap = node('div', 'table-wrap'), table = node('table', 'data-table'), head = node('thead'), heading = node('tr'), body = node('tbody');
    for (const h of headers) { const cell = node('th', '', h); cell.scope = 'col'; heading.append(cell); }
    head.append(heading);
    for (const row of rows) { const tr = node('tr'); for (const value of row) { const cell = node('td'); if (typeof value === 'string') cell.textContent = value; else cell.append(value); tr.append(cell); } body.append(tr); }
    table.append(head, body); wrap.append(table); return wrap;
}
/**
 * Render primary and secondary cell display text.
 * @param {string} primary - Primary display text.
 * @param {string} secondary - Secondary display text.
 * @returns {HTMLElement}
 */
function stacked(primary, secondary) {
    const n = node('div', 'cell-stack'); n.append(node('strong', '', primary), node('span', 'muted', secondary)); return n;
}
/**
 * Render cached bookings in table or card mode.
 * @returns {void}
 */
function renderBookingList() {
    if (!bookingData) return;
    const data = bookingData;
    el('booking-result-count').textContent = number(data.bookings.length) + ' on this page' + (data.more ? ' · More results available' : '');
    if (!data.bookings.length) return empty(el('list'), 'No matching bookings.');
    if (bookingMode === 'cards') return el('list').replaceChildren(...data.bookings.map(b => renderBooking(b, data.statuses, data.bays)));
    el('list').replaceChildren(dataTable(['Booking / customer', 'Service', 'Requested date', 'Estimated total', 'Status', 'Action'], data.bookings.map(b => {
        const person = stacked(b.customer_name, '#' + b.id + ' · +' + b.phone);
        const appointment = b.starts && b.ends ? 'Bay ' + b.bay + ' · ' + b.starts.slice(0, 5) + '–' + b.ends.slice(0, 5) : b.preferred_time?.slice(0, 5) || 'Flexible';
        return [person, stacked(serviceLabel(b), vehicleNames[b.vehicle_id] || title(b.vehicle_id)), stacked(dateLabel(b.day), appointment), money(b.estimated_total), badge(b.status), (() => { const actions = node('div', 'cell-stack'); actions.append(button('View details', 'secondary small', () => showBooking(b.id))); if (b.status === 'completed') actions.append(badge(b.notification_status || 'awaiting_contact', statusNames[b.notification_status || 'awaiting_contact'])); return actions; })()];
    })));
}
/**
 * Switch between table and cards without refetching.
 * @param {string} mode - Requested presentation mode.
 * @returns {void}
 */
function setBookingMode(mode) {
    bookingMode = mode;
    el('booking-table-mode').setAttribute('aria-pressed', String(mode === 'table'));
    el('booking-card-mode').setAttribute('aria-pressed', String(mode === 'cards'));
    renderBookingList();
}
/**
 * Open bookings with the requested status filter.
 * @param {string} status - Allowed booking or notification status.
 * @returns {Promise<void>}
 */
async function filterBookings(status) {
    clearBookingFilters();
    // Ensure the select has all valid options before selecting a status from the overview.
    if (el('status').options.length === 1) for (const s of ['pending', 'contacted', 'confirmed', 'in_progress', 'completed', 'cancelled']) el('status').add(new Option(title(s), s));
    el('status').value = status; await openView('bookings');
}
/**
 * Open the filtered notification center.
 * @param {string} [status] - Allowed booking or notification status.
 * @returns {Promise<void>}
 */
async function showNotifications(status = 'attention') {
    notificationPage = 0; el('notification-status').value = status; await openView('notifications');
}
/**
 * Render all-time counts and safe zero-booking percentages.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderStatistics(data) {
    const total = Number(data.totalBookings);
    const icons = { total: '\u2637', pending: '\u25f7', contacted: '\u2197', confirmed: '\u2713', in_progress: '\u25b7', completed: '\u2714', cancelled: '\u00d7' };
    const stats = [['total', 'All bookings', total], ...Object.entries(data.byStatus).map(([status, count]) => [status, label(status), Number(count)])];
    el('statistics-grid').replaceChildren(...stats.map(([status, name, count]) => {
        const isTotal = status === 'total', share = total > 0 ? (isTotal ? Number(data.byStatus.completed || 0) : count) / total * 100 : 0;
        const card = node('div', 'stat-card'); card.dataset.stat = status;
        const icon = node('span', 'stat-icon', icons[status] || '\u2022'); icon.setAttribute('aria-hidden', 'true');
        const metric = node('div', 'stat-metric'); metric.append(node('span', 'stat-label', name), node('span', 'stat-value', number(count)));
        const caption = node('span', 'stat-share', total > 0 ? share.toLocaleString(undefined, { maximumFractionDigits: 1 }) + '%' + (isTotal ? ' completed' : ' of total') : 'No bookings yet');
        const progress = node('progress', 'stat-progress'); progress.max = 100; progress.value = share; progress.setAttribute('aria-hidden', 'true');
        card.append(icon, metric, caption, progress); return card;
    }));
    el('booking-quick-filters').replaceChildren(...stats.map(([status, name, count]) => {
        const value = status === 'total' ? '' : status;
        const b = button(title(name) + ' · ' + number(count), 'filter-chip', async () => { el('status').value = value; page = 0; await refreshView(); });
        b.setAttribute('aria-pressed', String(el('status').value === value)); return b;
    }));
}
/**
 * Create a labeled metric card with optional caption and emphasis.
 * @param {string} name - Display name or field label.
 * @param {string|number} value - Input or display value.
 * @param {string} [caption] - Supporting caption.
 * @param {string} [tone] - Visual style modifier.
 * @returns {HTMLElement}
 */
function metric(name, value, caption = '', tone = '') {
    const card = node('div', 'summary-card' + (tone ? ' ' + tone : '')); card.append(node('span', 'summary-label', name), node('strong', 'summary-value', value)); if (caption) card.append(node('small', '', caption)); return card;
}
/**
 * Render operations snapshot, estimated totals, attention and reservation capacity.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderOverview(data) {
    el('overview-date').textContent = new Date(data.day + 'T00:00:00Z').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) + ' · East Africa Time';
    el('profile-name').textContent = data.username || 'Staff'; el('profile-initial').textContent = (data.username || 'S').slice(0, 1).toUpperCase();
    const p = businessProfile(), sunday = !p.days.includes(new Date(data.day + 'T00:00:00Z').getUTCDay());
    const capacity = sunday ? 0 : data.physicalBays * (minutes(p.close)-minutes(p.open)), share = capacity ? Math.min(100, Math.round(data.reservedMinutes / capacity * 100)) : 0;
    el('overview-metrics').replaceChildren(
        metric("Today's bookings", number(data.todayBookings), number(data.todayCompleted) + ' completed by service date', 'featured'),
        metric("Today's completed value", money(data.todayValue), 'Estimated booking value', 'positive'),
        metric('Pending requests', number(data.pendingBookings), 'Across all dates'),
        metric('Bay reservations', sunday ? 'Closed' : share + '%', number(data.reservedBays) + ' of ' + number(data.physicalBays) + ' bays reserved'));
    renderNavigationCounts(data); renderValueChart(el('overview-chart'), data.daily);
    /**
     * Create an actionable attention row with label, count and description.
     * @param {string} name - Display name or field label.
     * @param {number} count - Operational count.
     * @param {string} description - Supporting description.
     * @param {Function} fn - Action callback.
     * @returns {HTMLElement}
     */
    const attention = (name, count, description, fn) => { const b = button('', 'attention-row', fn); b.append(stacked(name, description), node('strong', 'attention-number', number(count)), node('span', 'row-arrow', '›')); return b; };
    el('overview-attention').replaceChildren(attention('Pending bookings', data.pendingBookings, 'Review booking requests', () => filterBookings('pending')), attention('Customer notifications', data.whatsappAttention, 'Contact customers with completed bookings', () => showNotifications()));
    const upcoming = el('overview-upcoming');
    if (!data.upcoming.length) empty(upcoming, 'No upcoming reservations.');
    else upcoming.replaceChildren(...data.upcoming.map(b => {
        const row = button('', 'upcoming-row', () => showBooking(b.id));
        row.append(stacked(dateLabel(b.day, true), b.starts + '–' + b.ends), stacked(b.customer_name, 'Bay ' + b.bay + ' · ' + vehicleLabel(b.vehicle_id) + ' · ' + serviceLabel(b)), badge(b.status)); return row;
    }));
    const available = el('overview-availability');
    if (sunday) empty(available, 'Closed on this day.');
    else if (!capacity) empty(available, 'No physical bays configured. Add bays in Settings.');
    else {
        /**
         * Format minutes as hours and minutes.
         * @param {number} m - Minutes.
         * @returns {string}
         */
        const duration = m => Math.floor(m / 60) + 'h ' + m % 60 + 'm';
        const progress = node('progress', 'capacity-progress'); progress.max = 100; progress.value = share; progress.setAttribute('aria-label', share + ' percent of bay capacity reserved');
        const percent = node('div', 'capacity-number', share + '%');
        available.replaceChildren(percent, node('p', 'muted', 'of daily bay time reserved'), progress, stacked(duration(data.reservedMinutes) + ' reserved', duration(Math.max(0, capacity - data.reservedMinutes)) + ' unreserved'), node('p', 'muted', number(data.physicalBays) + ' configured bays: '+p.open+'-'+p.close));
    }
}
/**
 * Convert HH:mm time to minutes since midnight.
 * @param {string} time - HH:mm time.
 * @returns {number}
 */
const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
/**
 * Format minutes since midnight as HH:mm.
 * @param {number} m - Minutes.
 * @returns {string}
 */
const clock = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
/**
 * Compute free and reserved half-open business-hours intervals for one bay.
 * @param {Object[]} appointments - Reserved intervals for a bay.
 * @returns {Object[]}
 */
function scheduleSegments(appointments) {
    const p = businessProfile(), segments = []; let cursor = minutes(p.open);
    for (const a of [...appointments].sort((x, y) => x.starts.localeCompare(y.starts))) {
        const start = minutes(a.starts), end = minutes(a.ends);
        if (start > cursor) segments.push({ start: cursor, end: start });
        if (end > start) segments.push({ start, end, appointment: a }); cursor = Math.max(cursor, end);
    }
    if (cursor < minutes(p.close)) segments.push({ start: cursor, end: minutes(p.close) }); return segments;
}
/**
 * Render bay calendar, schedule summary, reservations and currently available gaps.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderSchedule(data) {
    const p = businessProfile(), start = minutes(p.open), end = minutes(p.close), span = end-start, sunday = !p.days.includes(new Date(data.date + 'T00:00:00Z').getUTCDay());
    const busyBays = new Set(data.appointments.map(a => a.bay)).size;
    const bookedMinutes = data.appointments.reduce((sum, a) => sum + minutes(a.ends) - minutes(a.starts), 0);
    const available = Math.max(0, data.bays.length * span - bookedMinutes);
    /**
     * Format minutes as hours and minutes.
     * @param {number} m - Minutes.
     * @returns {string}
     */
    const duration = m => Math.floor(m / 60) + 'h ' + m % 60 + 'm';
    el('schedule-summary').replaceChildren(metric('Physical bays', number(data.bays.length)), metric('Reserved appointments', number(data.appointments.length), number(busyBays) + ' bays with reservations'), metric('Unreserved time', sunday ? 'Closed' : duration(available), 'Across configured bays'), metric('Awaiting assignment', number(data.unassigned), 'Pending or contacted'));
    const list = el('schedule-list'); scheduleDay = data.date; scheduleMarkers = [];
    if (sunday && !data.appointments.length) return empty(list, new Date(data.date + 'T00:00:00Z').getUTCDay() === 0 ? 'The car wash is closed on Sundays.' : 'The car wash is closed on this day.');
    if (!data.bays.length) return empty(list, 'No bays configured. Add physical bays in Settings.');
    const calendar = node('div', 'calendar-scroll'), grid = node('div', 'calendar-grid');
    const axis = node('div', 'calendar-axis'); axis.append(node('strong', '', 'Bay'));
    const hours = node('div', 'calendar-hours'); for (let t = start; t < end; t += 60) hours.append(node('span', '', clock(t))); hours.append(node('span', '', clock(end))); axis.append(hours); grid.append(axis);
    const items = data.bays.map(bay => {
        const appointments = data.appointments.filter(a => a.bay === bay), segments = scheduleSegments(appointments);
        const calendarRow = node('div', 'calendar-row'), track = node('div', 'calendar-track'); calendarRow.append(stacked('Bay ' + bay, appointments.length + ' reserved'), track);
        for (const a of appointments) {
            const block = button('', 'calendar-block ' + a.status, () => showBooking(a.id));
            block.style.left = ((minutes(a.starts) - start) / span * 100) + '%'; block.style.width = ((minutes(a.ends) - minutes(a.starts)) / span * 100) + '%';
            block.title = a.starts + '–' + a.ends + ' · ' + a.customer_name; block.setAttribute('aria-label', block.title + ' · ' + title(a.status));
            block.append(node('strong', '', a.customer_name), node('small', '', a.starts + '–' + a.ends)); track.append(block);
        }
        const marker = node('span', 'calendar-now'); marker.hidden = true; scheduleMarkers.push(marker); track.append(marker);
        grid.append(calendarRow);
        const row = node('div', 'bay-row'); const heading = node('div', 'bay-heading'); heading.append(node('h3', '', 'Bay ' + bay), node('span', 'muted', appointments.length ? appointments.length + ' reservation' + (appointments.length === 1 ? '' : 's') : 'Available all day')); row.append(heading);
        const agenda = node('div', 'slot-agenda');
        for (const segment of segments) {
            const a = segment.appointment;
            if (a) { const item = button('', 'appointment', () => showBooking(a.id)); item.append(node('strong', '', a.starts + '–' + a.ends + ' · ' + a.customer_name), node('span', '', '#' + a.id + ' · ' + vehicleLabel(a.vehicle_id) + ' · ' + serviceLabel(a)), badge(a.status)); agenda.append(item); }
            else { const item = node('div', 'free-slot'); item.append(node('strong', '', clock(segment.start) + '–' + clock(segment.end)), node('span', '', 'Available')); agenda.append(item); }
        }
        row.append(agenda); return row;
    }); calendar.append(grid); list.replaceChildren(calendar, node('h3', 'agenda-title', 'Reservation and availability details'), ...items); updateScheduleNow();
}
/**
 * Update current-time markers for the selected Nairobi day.
 * @param {Date|string} [date] - Calendar date or reference instant.
 * @returns {void}
 */
function updateScheduleNow(date = new Date()) {
    const now = minutes(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date));
    const p = businessProfile(), start = minutes(p.open), end = minutes(p.close); const visible = scheduleDay === businessDate(date) && now >= start && now <= end;
    for (const marker of scheduleMarkers) { marker.hidden = !visible; if (visible) { marker.style.left = ((now - start) / (end-start) * 100) + '%'; marker.title = 'Current Kenya time ' + clock(now); } }
}
/**
 * Aggregate daily completed estimates into weekly chart groups when required.
 * @param {Object[]} daily - Daily analytics records.
 * @returns {Object[]}
 */
function groupedDays(daily) {
    if (daily.length <= 7) return daily.map(d => ({ start: d.day, end: d.day, value: d.completedValue }));
    const groups = []; for (let i = 0; i < daily.length; i += 7) { const batch = daily.slice(i, i + 7); groups.push({ start: batch[0].day, end: batch[batch.length - 1].day, value: batch.reduce((s, d) => s + d.completedValue, 0) }); } return groups;
}
/**
 * Render estimated-value bar chart and axis labels.
 * @param {HTMLElement} chart - Chart container.
 * @param {Object[]} daily - Daily analytics records.
 * @returns {void}
 */
function renderValueChart(chart, daily) {
    const groups = groupedDays(daily);
    if (!groups.some(g => g.value > 0)) return empty(chart, 'No completed booking value in this period.');
    const peak = Math.max(...groups.map(g => g.value)), step = Math.pow(10, Math.floor(Math.log10(peak / 4)));
    const max = Math.ceil(peak / (4 * step)) * 4 * step;
    const chartBody = node('div', 'chart-body'), axis = node('div', 'chart-axis'), bars = node('div', 'chart-bars');
    for (let i = 4; i >= 0; i--)axis.append(node('span', '', number(max * i / 4)));
    for (const g of groups) {
        const item = node('div', 'chart-column'), range = dateLabel(g.start, true) + (g.end === g.start ? '' : ' – ' + dateLabel(g.end, true));
        const track = node('div', 'chart-track'), fill = node('div', 'chart-fill'); fill.style.height = (g.value / max * 100) + '%'; fill.title = range + ': ' + money(g.value); fill.setAttribute('aria-label', fill.title); track.append(fill);
        item.append(node('span', 'chart-value', number(g.value)), track, node('span', 'chart-date', range)); bars.append(item);
    }
    chartBody.append(axis, bars); chart.replaceChildren(chartBody);
}
/**
 * Calculate prior-period change with special handling for a zero baseline.
 * @param {number} current - Current metric or page value.
 * @param {string|number} previous - Previous state or value.
 * @param {Function} [format] - Display formatter.
 * @returns {string}
 */
function comparison(current, previous, format = number) {
    if (!Number.isFinite(previous)) return 'Previous period unavailable';
    if (previous === 0) return current > 0 ? 'New activity · prior period 0' : 'No activity in either period';
    const pct = (current - previous) / previous * 100;
    return (pct > 0 ? '+' : '') + pct.toFixed(1) + '% vs prior period (' + format(previous) + ')';
}
/**
 * Render estimated value, previous-period comparison, popular items and vehicle totals.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderAnalytics(data) {
    const totals = data.daily.reduce((s, d) => ({ value: s.value + d.completedValue, count: s.count + d.completedCount, open: s.open + d.openValue }), { value: 0, count: 0, open: 0 });
    const previous = data.previous || {}, avg = totals.count ? Math.round(totals.value / totals.count) : 0;
    el('analytics-summary').replaceChildren(metric('Completed booking value', money(totals.value), comparison(totals.value, previous.completedValue, money), 'featured'), metric('Completed bookings', number(totals.count), comparison(totals.count, previous.completedCount)), metric('Average completed value', money(avg), comparison(avg, previous.completedCount ? Math.round(previous.completedValue / previous.completedCount) : previous.completedCount, money)), metric('Open booking value', money(totals.open), comparison(totals.open, previous.openValue, money)));
    const daily = data.daily;
    el('chart-caption').textContent = daily.length ? dateLabel(daily[0].day) + ' – ' + dateLabel(daily[daily.length - 1].day) + ' · ' + (daily.length <= 7 ? 'Daily totals' : '7-day groups') : 'No dates';
    renderValueChart(el('analytics-chart'), daily);
    const vehicleRevenue = el('vehicle-revenue');
    if (data.byVehicle?.length) vehicleRevenue.replaceChildren(dataTable(['Vehicle', 'Completed bookings', 'Completed value', 'Open value'], data.byVehicle.map(v => [vehicleLabel(v.vehicleId), number(v.completedCount), money(v.completedValue), money(v.openValue)])));
    else empty(vehicleRevenue, 'Vehicle breakdown unavailable.');
    const popular = el('popular-items'); if (!data.popularItems.length) return empty(popular, 'No completed services in this period.');
    const max = Math.max(...data.popularItems.map(i => i.count)); popular.replaceChildren(...data.popularItems.map(item => { const line = node('div', 'popular-row'); const name = (item.kind === 'package' ? packageNames[item.item] : serviceNames[item.item]) || title(item.item); const top = node('div', 'popular-top'); top.append(node('span', '', name + (item.kind === 'package' ? ' package' : '')), node('strong', '', number(item.count))); const progress = node('progress', 'popular-progress'); progress.max = max; progress.value = item.count; progress.setAttribute('aria-label', name + ': ' + item.count + ' completed bookings'); line.append(top, progress); return line; }));
}
/**
 * Render customer aggregates and profile/history actions.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderCustomers(data) {
    el('customers-count').textContent = 'Customer directory · ' + number(data.matchingCount) + ' matching';
    if (!data.customers.length) empty(el('customer-list'), 'No matching customers.');
    else el('customer-list').replaceChildren(dataTable(['Customer', 'Bookings', 'Completed value', 'Latest requested date', 'Actions'], data.customers.map(c => {
        const identity = node('div', 'booking-identity'); const avatar = node('span', 'avatar', c.customer_name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()); avatar.setAttribute('aria-hidden', 'true'); const details = node('div', 'booking-who'); details.append(node('h3', '', c.customer_name), phoneLink(c.phone)); identity.append(avatar, details);
        const meta = node('div', 'directory-meta'); meta.append(node('strong', '', number(c.bookings) + ' booking' + (c.bookings === 1 ? '' : 's')), node('span', 'muted', number(c.completed) + ' completed · Last requested ' + dateLabel(c.last_requested_date)));
        const amount = node('div', 'directory-meta'); amount.append(node('strong', '', money(c.completed_value)), node('span', 'muted', 'Completed booking value'));
        const actions = node('div', 'table-actions'); actions.append(button('View profile', 'secondary small', () => showCustomer(c)), button('View history', 'link-button', () => showHistory(c.phone, c.customer_name)));
        return [identity, meta, amount, dateLabel(c.last_requested_date), actions];
    }))); paginate('customer-', customerPage, data.more);
}
/**
 * Load an individual customer profile and recent booking history.
 * @param {Object} c - Selected customer record.
 * @returns {Promise<void>}
 */
async function showCustomer(c) {
    const current = ++detailRevision, body = node('div', 'customer-profile'), identity = node('div', 'profile-identity');
    identity.append(stacked(c.customer_name, '+' + c.phone), phoneLink(c.phone));
    const metrics = node('div', 'summary-grid profile-metrics'); metrics.append(metric('Bookings', number(c.bookings)), metric('Completed', number(c.completed)), metric('Completed value', money(c.completed_value)));
    const recent = node('div', 'customer-recent'); recent.append(node('p', 'muted', 'Loading booking history...'));
    body.append(identity, metrics, node('h3', '', 'Recent booking requests'), recent, button('View full history', 'secondary', () => showHistory(c.phone, c.customer_name))); openDetails('Customer profile', body);
    const data = await api('bookings?' + new URLSearchParams({ customerPhone: c.phone }));
    if (current !== detailRevision || !el('detail-drawer').open) return;
    if (!data.bookings.length) return empty(recent, 'No booking requests.');
    recent.replaceChildren(...data.bookings.slice(0, 5).map(b => {
        const row = button('', 'upcoming-row', () => showBooking(b.id)); row.append(stacked('#' + b.id + ' · ' + dateLabel(b.day), vehicleLabel(b.vehicle_id) + ' · ' + serviceLabel(b)), badge(b.status)); return row;
    }));
}
/**
 * Render the contact queue and history with the same manual actions as booking cards.
 * @param {Object} data - Notification counts and paginated records.
 * @returns {void}
 */
function renderNotifications(data) {
    const states = data.byStatus; el('notification-summary').replaceChildren(
        metric('Awaiting contact', number(states.awaiting_contact), 'Completed services to follow up', 'negative'),
        metric('Notified', number(states.notified), 'Staff-confirmed contact', 'positive'),
        metric('Previous API acceptance', number(states.legacy_accepted), 'Delivery not confirmed'));
    if (!data.notifications.length) empty(el('notification-list'), 'No matching completion notifications.');
    else el('notification-list').replaceChildren(...data.notifications.map(n => {
        const row = node('article', 'notification-row manual-notification-row');
        const identity = node('div', 'notification-person'); identity.append(node('h3', '', n.customer_name), phoneLink(n.phone), node('span', 'muted', 'Booking #' + n.id + ' · ' + dateLabel(n.day) + (n.vehicle_id ? ' · ' + vehicleLabel(n.vehicle_id) : '')), badge(n.status));
        identity.append(button('View booking', 'secondary small', () => showBooking(n.id)));
        row.append(identity, completionPanel(n)); return row;
    })); paginate('notification-', notificationPage, data.more);
}
/**
 * Load the selected database rate into the editor.
 * @returns {void}
 */
function showRate() {
    const rate = rates[el('rate').selectedIndex]; if (!rate) return;
    const discount = rate.vehicle === 'discount'; el('unit').firstChild.textContent = discount ? 'Discount (%)' : 'Price (KES)'; el('amount').max = discount ? 99 : 10000000; el('amount').value = rate.amount;
    updateRatePreview();
}
/**
 * Format a service price in KES or a package discount as percent.
 * @param {Object} rate - Current database rate row.
 * @param {number} [amount] - Amount or signed day offset, depending on the operation.
 * @returns {string}
 */
function rateValue(rate, amount = rate.amount) { return rate.vehicle === 'discount' ? number(amount) + '%' : money(amount); }
/**
 * Display the existing and proposed rate without writing it.
 * @returns {void}
 */
function updateRatePreview() {
    const rate = rates[el('rate').selectedIndex]; if (!rate) return;
    const proposed = el('amount').value;
    el('rate-preview').textContent = 'Current: ' + rateValue(rate) + (proposed !== '' ? ' · Proposed: ' + rateValue(rate, Number(proposed)) : '');
}
/**
 * Filter and render price rows and edit actions.
 * @returns {void}
 */
function renderRateList() {
    const q = el('rate-search').value.trim().toLowerCase(), category = el('rate-category').value;
    const matches = rates.map((r, i) => ({ r, i, name: packageNames[r.item] || serviceNames[r.item] || title(r.item), vehicle: rateVehicleLabel(r) })).filter(({ r, name, vehicle }) => (category === 'all' || category === (r.vehicle === 'discount' ? 'package' : 'service')) && (!q || (name + ' ' + vehicle).toLowerCase().includes(q)));
    if (!matches.length) return empty(el('rate-list'), 'No matching rates.');
    el('rate-list').replaceChildren(dataTable(['Service / package', 'Vehicle / type', 'Current rate', 'Action'], matches.map(({ r, i, name, vehicle }) => [name, vehicle, rateValue(r), button('Edit', 'secondary small', () => { el('rate').selectedIndex = i; showRate(); el('amount').focus(); })])));
}
/**
 * Render configured bays and price editor controls.
 * @param {Object} data - Response payload from the associated API.
 * @returns {void}
 */
function renderSettings(data) {
    if (data.business) { globalThis.TariQBusiness?.apply(data.business); renderBusinessSettings(data.business); }
    rates = data.rates; el('configured').replaceChildren(...(data.bays.length ? data.bays.map(id => node('span', 'bay-chip', 'Bay ' + id)) : [node('span', 'muted', 'No physical bays registered.')]));
    el('rate').replaceChildren(...rates.map(r => new Option((packageNames[r.item] || serviceNames[r.item] || title(r.item)) + ' · ' + rateVehicleLabel(r)))); showRate(); renderRateList();
}

/** Populate the centralized business settings form from the current saved snapshot. */
function renderBusinessSettings(p) {
    for (const key of ['name','phone','whatsapp','email','address','logo','primaryColor','adminColor','open','close','depositPercent']) el('business-' + key).value = p[key];
    document.querySelectorAll('[data-open-day]').forEach(b => b.checked = p.days.includes(Number(b.dataset.openDay)));
}
// Initialize the dashboard date and bind staff interactions after renderer definitions.
el('schedule-date').value = businessDate();
sidebarMedia = window.matchMedia('(max-width: 840px)');
let savedSidebar = false;
try { savedSidebar = localStorage.getItem('tariq-sidebar-collapsed') === 'true'; } catch { /* Optional preference. */ }
setSidebarCollapsed(savedSidebar, false); syncSidebarMode(); setBookingMode(window.matchMedia('(max-width: 600px)').matches ? 'cards' : 'table');
sidebarMedia.addEventListener('change', syncSidebarMode);
el('sidebar-toggle').onclick = () => setSidebarCollapsed(el('desk').dataset.sidebar !== 'collapsed');
el('mobile-menu').onclick = () => setDrawerOpen(!drawerOpen);
el('sidebar-close').onclick = () => setDrawerOpen(false);
el('sidebar-backdrop').onclick = () => setDrawerOpen(false);
document.addEventListener('keydown', event => {
    if (!drawerOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); setDrawerOpen(false); return; }
    if (event.key === 'Tab') {
        const items = [...el('staff-sidebar').querySelectorAll('button:not([disabled])')].filter(b => b.getClientRects().length);
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
});
// Refresh the business clock and operational badge counts while the dashboard is open.
updateSidebarClock(); setInterval(() => { updateSidebarClock(); updateScheduleNow(); }, 30000);
setInterval(() => { void refreshNavigationCounts(); }, 45000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateSidebarClock(); void refreshNavigationCounts(); } });
// Route navigation through the shared asynchronous action handler and restore focus from the mobile drawer.
document.querySelectorAll('[data-view]').forEach(b => b.onclick = action(async () => {
    const fromDrawer = drawerOpen;
    if (fromDrawer) setDrawerOpen(false, false);
    const loading = openView(b.dataset.view);
    if (fromDrawer) {
        const heading = el('view-' + b.dataset.view).querySelector('h1');
        heading.tabIndex = -1; heading.focus({ preventScroll: true });
    }
    await loading;
}));
document.querySelectorAll('[data-refresh]').forEach(b => b.onclick = action(refreshView));
// Handle staff session sign-in and sign-out; clear the submitted password from the form.
el('login').onsubmit = action(async () => { const password = el('password').value; el('password').value = ''; await api('login', 'POST', { username: el('username').value.trim(), password }); activate('overview'); await refreshView(); });
el('logout').onclick = action(async () => { await api('logout', 'POST'); signedIn(false); });
// Apply booking filters, pagination and exact-phone customer history.
el('filters').onsubmit = action(() => { page = 0; return refreshView(); });
el('filters').onreset = event => { event.preventDefault(); clearBookingFilters(); action(refreshView)(); };
el('prev').onclick = action(() => { if (page > 0) page--; return refreshView(); }); el('next').onclick = action(() => { page++; return refreshView(); });
el('clear-history').onclick = action(() => { setHistory(); page = 0; return refreshView(); });
// Navigate schedule dates and connect the current day to filtered bookings.
el('schedule-form').onsubmit = action(refreshView);
el('schedule-prev').onclick = action(() => { el('schedule-date').value = offsetDate(el('schedule-date').value || businessDate(), -1); return refreshView(); });
el('schedule-next').onclick = action(() => { el('schedule-date').value = offsetDate(el('schedule-date').value || businessDate(), 1); return refreshView(); });
el('schedule-today').onclick = action(() => { el('schedule-date').value = businessDate(); return refreshView(); });
el('schedule-bookings').onclick = action(() => { clearBookingFilters(); el('date').value = el('schedule-date').value; return openView('bookings'); });
// Refresh analytics and handle customer and notification filters and pagination.
el('analytics-days').onchange = action(refreshView);
el('payment-refresh').onclick = action(refreshView);
el('customer-form').onsubmit = action(() => { customerPage = 0; return refreshView(); });
el('customer-form').onreset = event => { event.preventDefault(); el('customer-q').value = ''; customerPage = 0; action(refreshView)(); };
el('customer-prev').onclick = action(() => { if (customerPage > 0) customerPage--; return refreshView(); }); el('customer-next').onclick = action(() => { customerPage++; return refreshView(); });
el('notification-form').onsubmit = action(() => { notificationPage = 0; return refreshView(); });
el('notification-prev').onclick = action(() => { if (notificationPage > 0) notificationPage--; return refreshView(); }); el('notification-next').onclick = action(() => { notificationPage++; return refreshView(); });
// Preview and search the pricing catalog; switch between booking layouts.
el('rate').onchange = showRate;
el('rate-search').oninput = renderRateList; el('rate-category').onchange = renderRateList;
el('amount').oninput = updateRatePreview;
el('settings-refresh').onclick = action(refreshView);
el('booking-table-mode').onclick = () => setBookingMode('table');
el('booking-card-mode').onclick = () => setBookingMode('cards');
// Connect the header and overview shortcuts to their dashboard views.
el('global-search').onsubmit = action(() => { clearBookingFilters(); el('q').value = el('global-q').value.trim(); return openView('bookings'); });
el('header-alerts').onclick = action(() => showNotifications());
el('profile-settings').onclick = action(() => openView('settings'));
el('overview-analytics').onclick = action(() => openView('analytics'));
el('overview-schedule').onclick = action(() => { el('schedule-date').value = businessDate(); return openView('schedule'); });
el('detail-close').onclick = closeDetails;
el('detail-drawer').oncancel = event => { event.preventDefault(); closeDetails(); };
// Submit protected settings changes; the server validates rates and bay identifiers.
el('business-form').onsubmit = action(async () => {
    const profile = Object.fromEntries(['name','phone','whatsapp','email','address','logo','primaryColor','adminColor','open','close','depositPercent'].map(k => [k,el('business-' + k).value]));
    profile.depositPercent = Number(profile.depositPercent); profile.days = [...document.querySelectorAll('[data-open-day]:checked')].map(b => Number(b.dataset.openDay));
    const saved = await api('business','PATCH',{profile,revision:businessProfile().revision}); globalThis.TariQBusiness?.apply(saved); renderBusinessSettings(saved); el('business-feedback').textContent = 'Business profile saved. Public pages use the new settings.';
});
el('rates').onsubmit = action(async () => { const rate = rates[el('rate').selectedIndex]; if (!rate) return; await api('rates', 'PATCH', { ...rate, previous: rate.amount, amount: Number(el('amount').value) }); await refreshView(); el('message').textContent = 'Updated ' + title(rate.item) + ' · ' + title(rate.vehicle); });
el('bays').onsubmit = action(async () => { await api('bays', 'POST', { id: Number(el('bay').value) }); el('bay').value = ''; await refreshView(); el('message').textContent = 'Bay added.'; });
Promise.resolve(globalThis.TariQBusiness?.ready).then(refreshView).catch(error => { if (!el('login-panel').hidden && error.message.startsWith('Please sign in')) return; el('message').textContent = error.message; });
