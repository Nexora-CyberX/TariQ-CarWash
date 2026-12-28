const el = id => document.getElementById(id);
const label = s => String(s || '').replaceAll('_', ' ');
const title = s => label(s).replace(/\b\w/g, c => c.toUpperCase());
const number = n => Number(n || 0).toLocaleString('en-KE');
const money = n => 'KES ' + number(n);
const serviceNames = { body: 'Body Wash', engine: 'Engine Wash', vacuum: 'Vacuum Cleaning', polish: 'Polishing & Buffing', carpet: 'Carpet Cleaning', leather: 'Leather Cleaning', bike_body: 'Motorcycle Body Wash', bike_engine: 'Engine Exterior Cleaning', bike_rims: 'Rim & Wheel Detailing', bike_chain: 'Chain Cleaning & Lubrication', bike_polish: 'Motorcycle Polishing & Buffing', bike_seat: 'Motorcycle Seat Cleaning' };
const packageNames = { quick: 'Quick Clean', full: 'Full Clean', showroom: 'Showroom Finish', bike_quick: 'Quick Bike Wash', bike_full: 'Full Bike Clean', bike_showroom: 'Showroom Bike Finish' };
const vehicleNames = { saloon: 'Saloon / hatchback', suv: 'SUV / pickup', van: 'Van / matatu', motorcycle: 'Motorcycle / Sport Bike' };
const vehicleLabel = id => vehicleNames[id] || title(id);
const rateVehicleLabel = rate => rate.vehicle === 'discount' ? (rate.item.startsWith('bike_') ? 'Motorcycle package discount' : 'Car / van package discount') : vehicleLabel(rate.vehicle);
const serviceLabel = b => [b.package_id && (packageNames[b.package_id] || title(b.package_id)) + ' package', ...(b.service_ids || []).map(s => serviceNames[s] || title(s))].filter(Boolean).join(' + ') || 'Service not specified';
const statusNames = { not_sent: 'Not sent', accepted: 'Accepted by WhatsApp', pending: 'Pending', sending: 'Sending', failed: 'Failed' };
let view = 'overview';
const viewNames = { overview: 'Overview', bookings: 'Bookings', schedule: 'Bay schedule', analytics: 'Revenue analytics', customers: 'Customers', notifications: 'WhatsApp', settings: 'Settings & pricing' };
let bookingMode = 'table', bookingData = null, detailRevision = 0;
let scheduleDay = '', scheduleMarkers = [];
let revision = 0;
let page = 0, customerPage = 0, notificationPage = 0;
let customerPhone = '', bookingId = '';
let rates = [];
let sidebarMedia, drawerOpen = false, navigationRevision = 0;

function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}
function button(text, cls, fn) {
    const b = node('button', cls, text); b.type = 'button'; b.onclick = action(fn); return b;
}
function phoneLink(phone) {
    const a = node('a', 'phone-link', '+' + phone);
    if (/^254[17]\d{8}$/.test(phone)) a.href = 'tel:+' + phone;
    return a;
}
function badge(status, text = title(status)) {
    const b = node('span', 'status-badge', text); b.dataset.state = status; return b;
}
function empty(container, text) { container.replaceChildren(node('p', 'empty-state', text)); }
function businessDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
}
function offsetDate(day, amount) {
    const date = new Date(day + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10);
}
function dateLabel(day, short = false) {
    if (!day) return '—';
    return new Date(day.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', ...(short ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}
function setHistory(phone = '', name = '') {
    customerPhone = phone; bookingId = '';
    el('history-filter').hidden = !phone;
    el('history-label').textContent = phone ? 'Booking history for ' + (name || '+' + phone) : '';
}
function clearBookingFilters() { el('q').value = ''; el('date').value = ''; el('status').value = ''; el('booking-vehicle').value = ''; setHistory(); page = 0; }
function setSidebarCollapsed(collapsed, persist = true) {
    el('desk').dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    const toggle = el('sidebar-toggle'), text = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', text); toggle.title = text;
    if (persist) { try { localStorage.setItem('tariq-sidebar-collapsed', String(collapsed)); } catch { /* Storage may be unavailable. */ } }
}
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
function syncSidebarMode() {
    const menu = el('mobile-menu'), mobile = Boolean(sidebarMedia?.matches);
    menu.hidden = el('desk').hidden || !mobile;
    const focusInSidebar = el('staff-sidebar').contains(document.activeElement);
    setDrawerOpen(false, false);
    if (mobile && focusInSidebar && !menu.hidden) menu.focus();
}
function updateSidebarClock(now = new Date()) {
    const time = el('sidebar-clock');
    time.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    time.dateTime = now.toISOString();
}
function setNavigationBadge(badgeId, navId, label, count, description) {
    const badge = el(badgeId), nav = el(navId);
    const total = Number.isSafeInteger(count) && count > 0 ? count : 0;
    badge.hidden = total === 0;
    badge.textContent = total > 99 ? '99+' : String(total);
    const accessible = label + (total ? ', ' + number(total) + ' ' + description : '');
    nav.setAttribute('aria-label', accessible); nav.title = accessible;
}
function renderNavigationCounts(data = {}) {
    setNavigationBadge('pending-badge', 'nav-bookings', 'Bookings', data.pendingBookings, data.pendingBookings === 1 ? 'pending booking' : 'pending bookings');
    setNavigationBadge('whatsapp-badge', 'nav-whatsapp', 'WhatsApp', data.whatsappAttention, data.whatsappAttention === 1 ? 'completion notification needs attention' : 'completion notifications need attention');
    setNavigationBadge('header-alert-badge', 'header-alerts', 'WhatsApp notifications', data.whatsappAttention, data.whatsappAttention === 1 ? 'notification needs attention' : 'notifications need attention');
}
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
function signedIn(active) {
    el('desk').hidden = el('logout').hidden = el('header-tools').hidden = !active;
    el('login-panel').hidden = active;
    document.body.classList.toggle('signed-in', active);
    el('mobile-menu').hidden = !active || !sidebarMedia?.matches;
    if (!active) {
        navigationRevision++; renderNavigationCounts(); setDrawerOpen(false, false);
        revision++; page = customerPage = notificationPage = 0; clearBookingFilters();
        el('customer-q').value = ''; el('notification-status').value = '';
        for (const id of ['list', 'statistics-grid', 'schedule-summary', 'schedule-list', 'analytics-summary', 'analytics-chart', 'popular-items', 'customer-list', 'notification-summary', 'notification-list', 'configured', 'rate']) el(id).replaceChildren();
        closeDetails(); bookingData = null; rates = []; scheduleMarkers = []; scheduleDay = ''; el('global-q').value = ''; el('rate-search').value = ''; el('rate-category').value = 'all'; el('profile-name').textContent = 'Staff'; el('profile-initial').textContent = 'S';
        for (const id of ['overview-metrics', 'overview-chart', 'overview-attention', 'overview-upcoming', 'overview-availability', 'booking-quick-filters', 'rate-list']) el(id).replaceChildren();
        el('loading-bar').hidden = true; activate('overview');
    }
}
async function api(path, method = 'GET', body = {}) {
    const response = await fetch('/api/admin/' + path, {
        method, headers: { 'Content-Type': 'application/json', 'X-Staff': '1' },
        body: method === 'GET' ? undefined : JSON.stringify(body)
    });
    if (response.status === 401) signedIn(false);
    if (!response.ok) throw new Error(({
        400: 'Check the selected filters or form values.', 401: 'Please sign in with your staff password.',
        422: 'Choose a bay and valid start and finish times between 07:00 and 17:00.',
        423: 'This bay is already booked. Choose another bay or time.',
        409: 'Booking changed, already exists, or time has passed. Refresh and try again.',
        429: 'Too many attempts. Try again in ten minutes.',
        503: 'Staff access or the notification service needs configuration.'
    })[response.status] || 'Request failed. Please retry.');
    if (response.status !== 204) return response.json();
}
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
function notificationMessage(result) {
    if (result.notification === 'accepted') return 'WhatsApp accepted the completion notification; final delivery is not confirmed here.';
    if (result.notification === 'not_opted_in') return 'Status updated, but the customer did not opt in to WhatsApp updates.';
    if (result.notification === 'failed') return 'WhatsApp notification failed: ' + (result.notificationError || 'check the API settings.');
    if (result.notification === 'pending' || result.notification === 'sending') return 'WhatsApp notification is still processing.';
    if (result.notification === 'not_sent') return 'No notification was sent.';
    return result.bookingId ? 'Updated booking #' + result.bookingId : 'Booking updated.';
}
function activate(next) {
    view = next;
    el('breadcrumb-view').textContent = viewNames[next]; el('profile-menu').open = false;
    document.querySelectorAll('.view').forEach(section => section.hidden = section.id !== 'view-' + next);
    document.querySelectorAll('[data-view]').forEach(b => {
        if (b.dataset.view === next) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
}
async function openView(next) { activate(next); await refreshView(); }
async function refreshView() {
    const current = ++revision, selected = view;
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
            const data = await api('analytics?' + new URLSearchParams({ days: el('analytics-days').value })); if (valid()) renderAnalytics(data);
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
function paginate(prefix, current, more) {
    el(prefix + 'prev').disabled = current <= 0; el(prefix + 'next').disabled = !more; el(prefix + 'page').textContent = 'Page ' + (current + 1);
}
function closeDetails() {
    detailRevision++;
    const dialog = el('detail-drawer'); if (dialog.open) dialog.close();
    el('detail-body').replaceChildren(); el('drawer-message').hidden = true;
}
function openDetails(name, content) {
    el('detail-title').textContent = name; el('detail-body').replaceChildren(content); el('drawer-message').hidden = true;
    if (!el('detail-drawer').open) el('detail-drawer').showModal();
}
async function showBooking(id) {
    const current = ++detailRevision;
    openDetails('Booking #' + id, node('p', 'muted', 'Loading booking details...'));
    const data = await api('bookings?' + new URLSearchParams({ bookingId: String(id) }));
    if (current !== detailRevision || !el('detail-drawer').open) return;
    if (!data.bookings.length) return empty(el('detail-body'), 'This booking is no longer available.');
    el('detail-body').replaceChildren(renderBooking(data.bookings[0], data.statuses, data.bays));
}
async function showHistory(phone, name) {
    closeDetails(); clearBookingFilters(); setHistory(phone, name); await openView('bookings');
}
function retryButton(id, text = 'Retry WhatsApp') {
    const b = button(text, 'secondary', async () => {
        b.disabled = true;
        try { const result = await api('bookings/' + id + '/notify-completed', 'POST'); closeDetails(); await refreshView(); el('message').textContent = notificationMessage(result); }
        finally { b.disabled = false; }
    });
    return b;
}
function renderBooking(b, statuses, bays) {
    const card = node('article', 'booking-card'); card.dataset.status = b.status;
    const head = node('div', 'booking-head');
    const identity = node('div', 'booking-identity');
    const avatar = node('span', 'avatar', b.customer_name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()); avatar.setAttribute('aria-hidden', 'true');
    const who = node('div', 'booking-who'); who.append(node('h3', '', b.customer_name), phoneLink(b.phone)); identity.append(avatar, who);
    const headingRight = node('div', 'booking-heading-right'); headingRight.append(node('span', 'booking-ref', 'Booking #' + b.id), badge(b.status)); head.append(identity, headingRight);
    const info = node('div', 'booking-facts');
    const fact = (name, value) => { const item = node('div', 'booking-fact'); item.append(node('span', 'fact-label', name), node('strong', 'fact-value', value)); return item; };
    info.append(fact('Requested date', dateLabel(b.day)), fact('Preferred time', b.preferred_time?.slice(0, 5) || 'Flexible'), fact('Vehicle', vehicleNames[b.vehicle_id] || title(b.vehicle_id)), fact('Estimated total', money(b.estimated_total)));
    const detail = node('div', 'booking-service'); detail.append(node('span', 'fact-label', 'Services'), node('strong', '', serviceLabel(b)));
    if (b.bay && b.starts && b.ends) detail.append(node('span', 'muted', 'Bay ' + b.bay + ' · ' + b.starts.slice(0, 5) + '–' + b.ends.slice(0, 5) + ' EAT'));
    if (b.notes) { const notes = node('div', 'booking-notes'); notes.append(node('span', 'fact-label', 'Customer notes'), node('p', '', b.notes)); detail.append(notes); }
    const controls = node('div', 'booking-controls');
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Status for booking ' + b.id);
    for (const s of statuses) select.add(new Option(title(s), s)); select.value = b.status;
    const wrapField = (name, input) => { const wrap = node('label', '', name); wrap.append(input); return wrap; };
    const slot = node('div', 'slot'); const bay = document.createElement('select'); bay.add(new Option(bays.length ? 'Select bay' : 'No bays configured', ''));
    for (const id of bays) bay.add(new Option('Bay ' + id, id)); bay.value = b.bay || '';
    const timeInput = value => { const input = document.createElement('input'); input.type = 'time'; input.min = '07:00'; input.max = '17:00'; input.value = value?.slice(0, 5) || ''; return input; };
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
    if (b.status === 'completed') {
        const line = node('div', 'notification-inline');
        if (b.whatsapp_updates_opt_in) {
            const state = b.whatsapp_completion_notification_status; line.append(badge(state, statusNames[state] || title(state)));
            if (b.whatsapp_completion_notification_error) line.append(node('span', 'notification-error', b.whatsapp_completion_notification_error));
            if (b.whatsapp_completion_notification_retryable) line.append(retryButton(b.id, 'Retry notification'));
        } else line.append(node('span', 'muted', 'Customer did not opt in to WhatsApp updates.'));
        controls.append(line);
    }
    card.append(head, info, detail, controls); return card;
}
function renderBookings(data) {
    if (el('status').options.length === 1) for (const s of data.statuses) el('status').add(new Option(title(s), s));
    bookingData = data; renderBookingList();
    paginate('', page, data.more);
}
function dataTable(headers, rows) {
    const wrap = node('div', 'table-wrap'), table = node('table', 'data-table'), head = node('thead'), heading = node('tr'), body = node('tbody');
    for (const h of headers) { const cell = node('th', '', h); cell.scope = 'col'; heading.append(cell); }
    head.append(heading);
    for (const row of rows) { const tr = node('tr'); for (const value of row) { const cell = node('td'); if (typeof value === 'string') cell.textContent = value; else cell.append(value); tr.append(cell); } body.append(tr); }
    table.append(head, body); wrap.append(table); return wrap;
}
function stacked(primary, secondary) {
    const n = node('div', 'cell-stack'); n.append(node('strong', '', primary), node('span', 'muted', secondary)); return n;
}
function renderBookingList() {
    if (!bookingData) return;
    const data = bookingData;
    el('booking-result-count').textContent = number(data.bookings.length) + ' on this page' + (data.more ? ' · More results available' : '');
    if (!data.bookings.length) return empty(el('list'), 'No matching bookings.');
    if (bookingMode === 'cards') return el('list').replaceChildren(...data.bookings.map(b => renderBooking(b, data.statuses, data.bays)));
    el('list').replaceChildren(dataTable(['Booking / customer', 'Service', 'Requested date', 'Estimated total', 'Status', 'Action'], data.bookings.map(b => {
        const person = stacked(b.customer_name, '#' + b.id + ' · +' + b.phone);
        const appointment = b.starts && b.ends ? 'Bay ' + b.bay + ' · ' + b.starts.slice(0, 5) + '–' + b.ends.slice(0, 5) : b.preferred_time?.slice(0, 5) || 'Flexible';
        return [person, stacked(serviceLabel(b), vehicleNames[b.vehicle_id] || title(b.vehicle_id)), stacked(dateLabel(b.day), appointment), money(b.estimated_total), badge(b.status), button('View details', 'secondary small', () => showBooking(b.id))];
    })));
}
function setBookingMode(mode) {
    bookingMode = mode;
    el('booking-table-mode').setAttribute('aria-pressed', String(mode === 'table'));
    el('booking-card-mode').setAttribute('aria-pressed', String(mode === 'cards'));
    renderBookingList();
}
async function filterBookings(status) {
    clearBookingFilters();
    // Ensure the select has all valid options before selecting a status from the overview.
    if (el('status').options.length === 1) for (const s of ['pending', 'contacted', 'confirmed', 'in_progress', 'completed', 'cancelled']) el('status').add(new Option(title(s), s));
    el('status').value = status; await openView('bookings');
}
async function showNotifications(status = 'attention') {
    notificationPage = 0; el('notification-status').value = status; await openView('notifications');
}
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
function metric(name, value, caption = '', tone = '') {
    const card = node('div', 'summary-card' + (tone ? ' ' + tone : '')); card.append(node('span', 'summary-label', name), node('strong', 'summary-value', value)); if (caption) card.append(node('small', '', caption)); return card;
}
function renderOverview(data) {
    el('overview-date').textContent = new Date(data.day + 'T00:00:00Z').toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) + ' · East Africa Time';
    el('profile-name').textContent = data.username || 'Staff'; el('profile-initial').textContent = (data.username || 'S').slice(0, 1).toUpperCase();
    const sunday = new Date(data.day + 'T00:00:00Z').getUTCDay() === 0;
    const capacity = sunday ? 0 : data.physicalBays * 600, share = capacity ? Math.min(100, Math.round(data.reservedMinutes / capacity * 100)) : 0;
    el('overview-metrics').replaceChildren(
        metric("Today's bookings", number(data.todayBookings), number(data.todayCompleted) + ' completed by service date', 'featured'),
        metric("Today's completed value", money(data.todayValue), 'Estimated booking value', 'positive'),
        metric('Pending requests', number(data.pendingBookings), 'Across all dates'),
        metric('Bay reservations', sunday ? 'Closed' : share + '%', number(data.reservedBays) + ' of ' + number(data.physicalBays) + ' bays reserved'));
    renderNavigationCounts(data); renderValueChart(el('overview-chart'), data.daily);
    const attention = (name, count, description, fn) => { const b = button('', 'attention-row', fn); b.append(stacked(name, description), node('strong', 'attention-number', number(count)), node('span', 'row-arrow', '›')); return b; };
    el('overview-attention').replaceChildren(attention('Pending bookings', data.pendingBookings, 'Review booking requests', () => filterBookings('pending')), attention('WhatsApp notifications', data.whatsappAttention, 'Review completion messages', () => showNotifications()));
    const upcoming = el('overview-upcoming');
    if (!data.upcoming.length) empty(upcoming, 'No upcoming reservations.');
    else upcoming.replaceChildren(...data.upcoming.map(b => {
        const row = button('', 'upcoming-row', () => showBooking(b.id));
        row.append(stacked(dateLabel(b.day, true), b.starts + '–' + b.ends), stacked(b.customer_name, 'Bay ' + b.bay + ' · ' + vehicleLabel(b.vehicle_id) + ' · ' + serviceLabel(b)), badge(b.status)); return row;
    }));
    const available = el('overview-availability');
    if (sunday) empty(available, 'Closed on Sundays.');
    else if (!capacity) empty(available, 'No physical bays configured. Add bays in Settings.');
    else {
        const duration = m => Math.floor(m / 60) + 'h ' + m % 60 + 'm';
        const progress = node('progress', 'capacity-progress'); progress.max = 100; progress.value = share; progress.setAttribute('aria-label', share + ' percent of bay capacity reserved');
        const percent = node('div', 'capacity-number', share + '%');
        available.replaceChildren(percent, node('p', 'muted', 'of daily bay time reserved'), progress, stacked(duration(data.reservedMinutes) + ' reserved', duration(Math.max(0, capacity - data.reservedMinutes)) + ' unreserved'), node('p', 'muted', number(data.physicalBays) + ' configured bays · 07:00–17:00'));
    }
}
const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const clock = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function scheduleSegments(appointments) {
    const segments = []; let cursor = 7 * 60;
    for (const a of [...appointments].sort((x, y) => x.starts.localeCompare(y.starts))) {
        const start = minutes(a.starts), end = minutes(a.ends);
        if (start > cursor) segments.push({ start: cursor, end: start });
        if (end > start) segments.push({ start, end, appointment: a }); cursor = Math.max(cursor, end);
    }
    if (cursor < 17 * 60) segments.push({ start: cursor, end: 17 * 60 }); return segments;
}
function renderSchedule(data) {
    const sunday = new Date(data.date + 'T00:00:00Z').getUTCDay() === 0;
    const busyBays = new Set(data.appointments.map(a => a.bay)).size;
    const bookedMinutes = data.appointments.reduce((sum, a) => sum + minutes(a.ends) - minutes(a.starts), 0);
    const available = Math.max(0, data.bays.length * 600 - bookedMinutes);
    const duration = m => Math.floor(m / 60) + 'h ' + m % 60 + 'm';
    el('schedule-summary').replaceChildren(metric('Physical bays', number(data.bays.length)), metric('Reserved appointments', number(data.appointments.length), number(busyBays) + ' bays with reservations'), metric('Unreserved time', sunday ? 'Closed' : duration(available), 'Across configured bays'), metric('Awaiting assignment', number(data.unassigned), 'Pending or contacted'));
    const list = el('schedule-list'); scheduleDay = data.date; scheduleMarkers = [];
    if (sunday && !data.appointments.length) return empty(list, 'The car wash is closed on Sundays.');
    if (!data.bays.length) return empty(list, 'No bays configured. Add physical bays in Settings.');
    const calendar = node('div', 'calendar-scroll'), grid = node('div', 'calendar-grid');
    const axis = node('div', 'calendar-axis'); axis.append(node('strong', '', 'Bay'));
    const hours = node('div', 'calendar-hours'); for (let hour = 7; hour <= 17; hour++)hours.append(node('span', '', clock(hour * 60))); axis.append(hours); grid.append(axis);
    const items = data.bays.map(bay => {
        const appointments = data.appointments.filter(a => a.bay === bay), segments = scheduleSegments(appointments);
        const calendarRow = node('div', 'calendar-row'), track = node('div', 'calendar-track'); calendarRow.append(stacked('Bay ' + bay, appointments.length + ' reserved'), track);
        for (const a of appointments) {
            const block = button('', 'calendar-block ' + a.status, () => showBooking(a.id));
            block.style.left = ((minutes(a.starts) - 420) / 6) + '%'; block.style.width = ((minutes(a.ends) - minutes(a.starts)) / 6) + '%';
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
function updateScheduleNow(date = new Date()) {
    const now = minutes(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date));
    const visible = scheduleDay === businessDate(date) && now >= 420 && now <= 1020;
    for (const marker of scheduleMarkers) { marker.hidden = !visible; if (visible) { marker.style.left = ((now - 420) / 6) + '%'; marker.title = 'Current Kenya time ' + clock(now); } }
}
function groupedDays(daily) {
    if (daily.length <= 7) return daily.map(d => ({ start: d.day, end: d.day, value: d.completedValue }));
    const groups = []; for (let i = 0; i < daily.length; i += 7) { const batch = daily.slice(i, i + 7); groups.push({ start: batch[0].day, end: batch[batch.length - 1].day, value: batch.reduce((s, d) => s + d.completedValue, 0) }); } return groups;
}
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
function comparison(current, previous, format = number) {
    if (!Number.isFinite(previous)) return 'Previous period unavailable';
    if (previous === 0) return current > 0 ? 'New activity · prior period 0' : 'No activity in either period';
    const pct = (current - previous) / previous * 100;
    return (pct > 0 ? '+' : '') + pct.toFixed(1) + '% vs prior period (' + format(previous) + ')';
}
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
function renderNotifications(data) {
    const states = data.byStatus; el('notification-summary').replaceChildren(metric('Accepted by WhatsApp', number(states.accepted), 'Delivery not confirmed', 'positive'), metric('Failed', number(states.failed), 'Check error and retry', 'negative'), metric('Pending or sending', number(states.pending + states.sending)), metric('Not sent', number(states.not_sent)));
    if (!data.notifications.length) empty(el('notification-list'), 'No matching completion notifications.');
    else el('notification-list').replaceChildren(...data.notifications.map(n => {
        const row = node('div', 'notification-row'); const identity = node('div', 'notification-person'); identity.append(node('h3', '', n.customer_name), phoneLink(n.phone), node('span', 'muted', 'Booking #' + n.id + ' · ' + dateLabel(n.day) + (n.vehicle_id ? ' · ' + vehicleLabel(n.vehicle_id) : '')));
        const detail = node('div', 'notification-detail'); detail.append(badge(n.notification_status, statusNames[n.notification_status] || title(n.notification_status)));
        if (n.notified_at) detail.append(node('span', 'muted', 'Accepted ' + new Date(n.notified_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) + ' EAT'));
        if (n.error) { const error = node('details', 'error-details'); error.append(node('summary', '', 'Show error details'), node('p', 'notification-error', n.error)); detail.append(error); }
        const actions = node('div', 'notification-actions'); actions.append(button('View booking', 'secondary', () => showBooking(n.id))); if (n.retryable) actions.append(retryButton(n.id, 'Retry notification')); row.append(identity, detail, actions); return row;
    })); paginate('notification-', notificationPage, data.more);
}
function showRate() {
    const rate = rates[el('rate').selectedIndex]; if (!rate) return;
    const discount = rate.vehicle === 'discount'; el('unit').firstChild.textContent = discount ? 'Discount (%)' : 'Price (KES)'; el('amount').max = discount ? 99 : 10000000; el('amount').value = rate.amount;
    updateRatePreview();
}
function rateValue(rate, amount = rate.amount) { return rate.vehicle === 'discount' ? number(amount) + '%' : money(amount); }
function updateRatePreview() {
    const rate = rates[el('rate').selectedIndex]; if (!rate) return;
    const proposed = el('amount').value;
    el('rate-preview').textContent = 'Current: ' + rateValue(rate) + (proposed !== '' ? ' · Proposed: ' + rateValue(rate, Number(proposed)) : '');
}
function renderRateList() {
    const q = el('rate-search').value.trim().toLowerCase(), category = el('rate-category').value;
    const matches = rates.map((r, i) => ({ r, i, name: packageNames[r.item] || serviceNames[r.item] || title(r.item), vehicle: rateVehicleLabel(r) })).filter(({ r, name, vehicle }) => (category === 'all' || category === (r.vehicle === 'discount' ? 'package' : 'service')) && (!q || (name + ' ' + vehicle).toLowerCase().includes(q)));
    if (!matches.length) return empty(el('rate-list'), 'No matching rates.');
    el('rate-list').replaceChildren(dataTable(['Service / package', 'Vehicle / type', 'Current rate', 'Action'], matches.map(({ r, i, name, vehicle }) => [name, vehicle, rateValue(r), button('Edit', 'secondary small', () => { el('rate').selectedIndex = i; showRate(); el('amount').focus(); })])));
}
function renderSettings(data) {
    rates = data.rates; el('configured').replaceChildren(...(data.bays.length ? data.bays.map(id => node('span', 'bay-chip', 'Bay ' + id)) : [node('span', 'muted', 'No physical bays registered.')]));
    el('rate').replaceChildren(...rates.map(r => new Option((packageNames[r.item] || serviceNames[r.item] || title(r.item)) + ' · ' + rateVehicleLabel(r)))); showRate(); renderRateList();
}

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
updateSidebarClock(); setInterval(() => { updateSidebarClock(); updateScheduleNow(); }, 30000);
setInterval(() => { void refreshNavigationCounts(); }, 45000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateSidebarClock(); void refreshNavigationCounts(); } });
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
el('login').onsubmit = action(async () => { const password = el('password').value; el('password').value = ''; await api('login', 'POST', { username: el('username').value.trim(), password }); activate('overview'); await refreshView(); });
el('logout').onclick = action(async () => { await api('logout', 'POST'); signedIn(false); });
el('filters').onsubmit = action(() => { page = 0; return refreshView(); });
el('filters').onreset = event => { event.preventDefault(); clearBookingFilters(); action(refreshView)(); };
el('prev').onclick = action(() => { if (page > 0) page--; return refreshView(); }); el('next').onclick = action(() => { page++; return refreshView(); });
el('clear-history').onclick = action(() => { setHistory(); page = 0; return refreshView(); });
el('schedule-form').onsubmit = action(refreshView);
el('schedule-prev').onclick = action(() => { el('schedule-date').value = offsetDate(el('schedule-date').value || businessDate(), -1); return refreshView(); });
el('schedule-next').onclick = action(() => { el('schedule-date').value = offsetDate(el('schedule-date').value || businessDate(), 1); return refreshView(); });
el('schedule-today').onclick = action(() => { el('schedule-date').value = businessDate(); return refreshView(); });
el('schedule-bookings').onclick = action(() => { clearBookingFilters(); el('date').value = el('schedule-date').value; return openView('bookings'); });
el('analytics-days').onchange = action(refreshView);
el('customer-form').onsubmit = action(() => { customerPage = 0; return refreshView(); });
el('customer-form').onreset = event => { event.preventDefault(); el('customer-q').value = ''; customerPage = 0; action(refreshView)(); };
el('customer-prev').onclick = action(() => { if (customerPage > 0) customerPage--; return refreshView(); }); el('customer-next').onclick = action(() => { customerPage++; return refreshView(); });
el('notification-form').onsubmit = action(() => { notificationPage = 0; return refreshView(); });
el('notification-prev').onclick = action(() => { if (notificationPage > 0) notificationPage--; return refreshView(); }); el('notification-next').onclick = action(() => { notificationPage++; return refreshView(); });
el('rate').onchange = showRate;
el('rate-search').oninput = renderRateList; el('rate-category').onchange = renderRateList;
el('amount').oninput = updateRatePreview;
el('settings-refresh').onclick = action(refreshView);
el('booking-table-mode').onclick = () => setBookingMode('table');
el('booking-card-mode').onclick = () => setBookingMode('cards');
el('global-search').onsubmit = action(() => { clearBookingFilters(); el('q').value = el('global-q').value.trim(); return openView('bookings'); });
el('header-alerts').onclick = action(() => showNotifications());
el('profile-settings').onclick = action(() => openView('settings'));
el('overview-analytics').onclick = action(() => openView('analytics'));
el('overview-schedule').onclick = action(() => { el('schedule-date').value = businessDate(); return openView('schedule'); });
el('detail-close').onclick = closeDetails;
el('detail-drawer').oncancel = event => { event.preventDefault(); closeDetails(); };
el('rates').onsubmit = action(async () => { const rate = rates[el('rate').selectedIndex]; if (!rate) return; await api('rates', 'PATCH', { ...rate, previous: rate.amount, amount: Number(el('amount').value) }); await refreshView(); el('message').textContent = 'Updated ' + title(rate.item) + ' · ' + title(rate.vehicle); });
el('bays').onsubmit = action(async () => { await api('bays', 'POST', { id: Number(el('bay').value) }); el('bay').value = ''; await refreshView(); el('message').textContent = 'Bay added.'; });
refreshView().catch(error => { if (!el('login-panel').hidden && error.message.startsWith('Please sign in')) return; el('message').textContent = error.message; });
