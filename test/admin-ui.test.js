/**
 * @file Mock DOM staff view tests without a real staff account.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Lightweight DOM fixture: exercise render logic without logging into a real account.
/**
 * Set up a simulated dashboard DOM and evaluate rendering functions only.
 * @returns {Object}
 */
function setup() {
  const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');
  /**
   * Create a lightweight mock element with the DOM methods used in the dashboard.
   * @param {string} [tag] - HTML tag name.
   * @returns {Object}
   */
  const make = (tag = 'div') => ({
    tag, children: [], dataset: {}, style: {}, attributes: {}, value: '', textContent: '', hidden: false, options: [],
    append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
    focus() { this.focused = true; }, contains() { return false; }, add(option) { this.options.push(option); }
  });
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], make()]));
  elements.status.options = [{}];
  const regions = { '.pages': make(), '.topbar': make() };
  const body = { classList: { toggle() { } } };
  const context = vm.createContext({
    document: { getElementById: id => elements[id], createElement: make, querySelector: s => regions[s], body },
    Option: function (text, value) { this.textContent = text; this.value = value; }
  });
  // Run the render functions, leaving the real page's event binding and API bootstrap alone.
  const bootstrap = js.search(/\n\s*el\('schedule-date'\)\.value\s*=\s*businessDate\(\);/);
  assert.ok(bootstrap >= 0, 'Dashboard bootstrap marker is missing');
  vm.runInContext(js.slice(0, bootstrap), context);
  /**
   * Read all child text in a fixture tree.
   * @param {number} n - Numeric value or fixture node.
   * @returns {string}
   */
  const allText = n => [n.textContent, ...n.children.map(allText)].join(' ');
  return { context, elements, allText, regions };
}

/**
 * Regression scenario: sidebar rail keeps an accessible expanded state and a usable Kenya clock.
 * @returns {void}
 */
test('sidebar rail keeps an accessible expanded state and a usable Kenya clock', () => {
  const { context, elements } = setup();
  context.setSidebarCollapsed(true, false);
  assert.equal(elements.desk.dataset.sidebar, 'collapsed');
  assert.equal(elements['sidebar-toggle'].attributes['aria-expanded'], 'false');
  assert.equal(elements['sidebar-toggle'].attributes['aria-label'], 'Expand sidebar');
  context.setSidebarCollapsed(false, false);
  assert.equal(elements.desk.dataset.sidebar, 'expanded');
  assert.equal(elements['sidebar-toggle'].attributes['aria-expanded'], 'true');
  context.updateSidebarClock(new Date('2027-01-01T20:15:00Z'));
  assert.equal(elements['sidebar-clock'].textContent, '23:15');
});

/**
 * Regression scenario: sidebar displays real pending and attention counts and clears zero values.
 * @returns {void}
 */
test('sidebar displays real pending and attention counts and clears zero values', () => {
  const { context, elements } = setup();
  context.renderNavigationCounts({ pendingBookings: 8, whatsappAttention: 123 });
  assert.equal(elements['pending-badge'].textContent, '8');
  assert.equal(elements['whatsapp-badge'].textContent, '99+');
  assert.equal(elements['nav-whatsapp'].attributes['aria-label'], 'Notifications, 123 completion notifications need attention');
  context.renderNavigationCounts({ pendingBookings: 0, whatsappAttention: 0 });
  assert.equal(elements['pending-badge'].hidden, true);
  assert.equal(elements['whatsapp-badge'].hidden, true);
});

/**
 * Regression scenario: mobile drawer opens with modal navigation and closes without leaving the dashboard inert.
 * @returns {void}
 */
test('mobile drawer opens with modal navigation and closes without leaving the dashboard inert', () => {
  const { context, elements, regions } = setup();
  vm.runInContext('sidebarMedia={matches:true}', context);
  context.setDrawerOpen(true);
  assert.equal(elements.desk.dataset.drawer, 'open');
  assert.equal(elements['mobile-menu'].attributes['aria-expanded'], 'true');
  assert.equal(elements['staff-sidebar'].inert, false);
  assert.equal(elements['staff-sidebar'].attributes['aria-modal'], 'true');
  assert.equal(elements['sidebar-backdrop'].hidden, false);
  assert.equal(regions['.pages'].inert, true);
  context.setDrawerOpen(false);
  assert.equal(elements.desk.dataset.drawer, 'closed');
  assert.equal(elements['staff-sidebar'].inert, true);
  assert.equal(regions['.pages'].inert, false);
  assert.equal(elements['sidebar-backdrop'].hidden, true);
  assert.equal(elements['mobile-menu'].focused, true);
});

/**
 * Regression scenario: statistics show counts and safe zero-booking percentages.
 * @returns {void}
 */
test('statistics show counts and safe zero-booking percentages', () => {
  const { context, elements, allText } = setup();
  context.renderStatistics({ totalBookings: 6, byStatus: { pending: 1, contacted: 1, confirmed: 1, in_progress: 0, completed: 3, cancelled: 0 } });
  assert.equal(elements['statistics-grid'].children.length, 7);
  assert.match(allText(elements['statistics-grid']), /50% completed/);
  context.renderStatistics({ totalBookings: 0, byStatus: { pending: 0, completed: 0 } });
  assert.match(allText(elements['statistics-grid']), /No bookings yet/);
});

/**
 * Regression scenario: bay schedule computes available gaps and renders exact reservations.
 * @returns {void}
 */
test('bay schedule computes available gaps and renders exact reservations', () => {
  const { context, elements, allText } = setup();
  const appointment = { id: '1', customer_name: 'Example', bay: 1, starts: '09:15', ends: '10:45', status: 'confirmed', package_id: 'quick', service_ids: [] };
  const segments = context.scheduleSegments([appointment]);
  assert.deepEqual(Array.from(segments, s => [s.start, s.end]), [[420, 555], [555, 645], [645, 1020]]);
  context.renderSchedule({ date: '2027-01-04', bays: [1, 2], appointments: [appointment], unassigned: 2 });
  assert.match(allText(elements['schedule-list']), /09:15–10:45/);
  assert.match(allText(elements['schedule-summary']), /18h 30m/);
  context.renderSchedule({ date: '2027-01-03', bays: [1], appointments: [], unassigned: 0 });
  assert.match(allText(elements['schedule-list']), /closed on Sundays/);
});

/**
 * Regression scenario: analytics combines only supplied estimates and displays popular services.
 * @returns {void}
 */
test('analytics combines only supplied estimates and displays popular services', () => {
  const { context, elements, allText } = setup();
  context.renderAnalytics({ daily: [{ day: '2027-01-01', completedValue: 950, completedCount: 1, openValue: 500 }, { day: '2027-01-02', completedValue: 1050, completedCount: 1, openValue: 0 }], popularItems: [{ item: 'quick', kind: 'package', count: 2 }] });
  assert.match(allText(elements['analytics-summary']), /KES 2,000/);
  assert.match(allText(elements['analytics-summary']), /KES 1,000/);
  assert.match(allText(elements['popular-items']), /Quick Clean package/);
  assert.equal(elements['analytics-chart'].children[0].children[1].children.length, 2);
});

/**
 * Regression scenario: booking, customer and notification cards preserve status and consent information.
 * @returns {void}
 */
test('booking, customer and notification cards preserve status and consent information', () => {
  const { context, elements, allText } = setup();
  const booking = { id: '1', customer_name: 'Example Customer', phone: '254712345678', day: '2027-01-01', vehicle_id: 'saloon', package_id: 'quick', service_ids: ['engine'], estimated_total: 950, notes: 'Example note', status: 'completed', whatsapp_updates_opt_in: true, notification_status: 'awaiting_contact' };
  context.renderBookings({ bookings: [booking], statuses: ['pending', 'completed'], bays: [1], more: false });
  assert.match(allText(elements.list), /Quick Clean package \+ Engine Wash/);
  assert.match(allText(elements.list), /View details/);
  context.setBookingMode('cards');
  assert.match(allText(elements.list), /Notify via WhatsApp/);
  context.renderCustomers({ matchingCount: 1, more: false, customers: [{ customer_name: booking.customer_name, phone: booking.phone, bookings: 3, completed: 2, completed_value: 2000, last_requested_date: booking.day }] });
  assert.match(allText(elements['customer-list']), /3 bookings/);
  assert.match(allText(elements['customer-list']), /View history/);
  context.renderNotifications({ byStatus: { legacy_accepted: 1, notified: 0, awaiting_contact: 1 }, more: false, notifications: [booking] });
  assert.match(allText(elements['notification-summary']), /Delivery not confirmed/);
  assert.match(allText(elements['notification-list']), /Notify via WhatsApp/);
});

/**
 * Regression scenario: overview uses supplied capacity, real attention counts and the staff account.
 * @returns {void}
 */
test('overview uses supplied capacity, real attention counts and the staff account', () => {
  const { context, elements, allText } = setup();
  context.renderOverview({ username: 'manager', day: '2027-01-04', todayBookings: 4, todayCompleted: 1, todayValue: 1250, pendingBookings: 3, reservedBays: 1, reservedMinutes: 300, physicalBays: 2, whatsappAttention: 2, daily: [{ day: '2027-01-04', completedValue: 1250 }], upcoming: [] });
  assert.match(allText(elements['overview-metrics']), /KES 1,250/);
  assert.match(allText(elements['overview-availability']), /25%/);
  assert.match(allText(elements['overview-availability']), /15h 0m unreserved/);
  assert.equal(elements['profile-name'].textContent, 'manager');
  assert.equal(elements['header-alert-badge'].textContent, '2');
  assert.match(allText(elements['overview-upcoming']), /No upcoming reservations/);
});

/**
 * Regression scenario: period comparisons handle zero activity and actual prior totals.
 * @returns {void}
 */
test('period comparisons handle zero activity and actual prior totals', () => {
  const { context } = setup();
  assert.match(context.comparison(1500, 1000), /\+50\.0%/);
  assert.match(context.comparison(10, 0), /New activity/);
  assert.match(context.comparison(0, 0), /No activity/);
  assert.match(context.comparison(1, undefined), /unavailable/);
});
/**
 * Regression scenario: motorcycle booking, scheduler and analytics use the approved labels and real values.
 * @returns {void}
 */
test('motorcycle booking, scheduler and analytics use the approved labels and real values', () => {
  const { context, elements, allText } = setup();
  const bike = { id: '30', customer_name: 'Rider', phone: '254712345678', day: '2027-01-04', vehicle_id: 'motorcycle', package_id: 'bike_full', service_ids: ['bike_polish'], estimated_total: 1350, status: 'confirmed', bay: 1, starts: '10:00', ends: '11:00' };
  context.renderBookings({ bookings: [bike], statuses: ['pending', 'confirmed', 'completed'], bays: [1], more: false });
  assert.match(allText(elements.list), /Motorcycle \/ Sport Bike/); assert.match(allText(elements.list), /Full Bike Clean package/);
  context.renderSchedule({ date: bike.day, bays: [1], appointments: [bike], unassigned: 0 });
  assert.match(allText(elements['schedule-list']), /Full Bike Clean/);
  context.renderAnalytics({ daily: [{ day: bike.day, completedValue: 850, completedCount: 1, openValue: 0 }], popularItems: [{ item: 'bike_full', kind: 'package', count: 1 }], byVehicle: [{ vehicleId: 'motorcycle', completedCount: 1, completedValue: 850, openValue: 0 }] });
  assert.match(allText(elements['vehicle-revenue']), /Motorcycle \/ Sport Bike/); assert.match(allText(elements['vehicle-revenue']), /KES 850/);
  assert.match(allText(elements['popular-items']), /Full Bike Clean/);
});


/** Verify contact actions use safe links, honor consent and never mark a send automatically. */
test('manual completion links encode the personalized message and respect consent', () => {
  const { context, allText } = setup();
  const booking = { id: '42', customer_name: 'Test & Customer', phone: '254712345678', status: 'completed', whatsapp_updates_opt_in: true, notification_status: 'awaiting_contact' };
  const url = new URL(context.completionWhatsAppUrl(booking));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/254712345678');
  assert.match(url.searchParams.get('text'), /Hello Test & Customer,.*#42.*ready for collection/);
  const panel = context.completionPanel(booking);
  assert.match(allText(panel), /Call customer/);
  assert.match(allText(panel), /Copy completion message/);
  assert.match(allText(panel), /Mark as notified/);
  assert.equal(context.completionWhatsAppUrl({ ...booking, whatsapp_updates_opt_in: false }), null);
  assert.equal(context.completionWhatsAppUrl({ ...booking, phone: 'not-a-phone' }), null);
  assert.equal(context.completionWhatsAppUrl({ ...booking, status: 'pending' }), null);
  const noConsent = context.completionPanel({ ...booking, whatsapp_updates_opt_in: false });
  assert.doesNotMatch(allText(noConsent), /Notify via WhatsApp/);
  assert.match(allText(noConsent), /Call customer/);
});

/** Verify explicit contact confirmation requires choosing a method and preserves staff history. */
test('mark as notified is explicit and recorded history has no repeat-send button', async () => {
  const { context, elements, allText } = setup();
  const booking = { id: '42', customer_name: 'Test Customer', phone: '254712345678', status: 'completed', whatsapp_updates_opt_in: true, notification_status: 'awaiting_contact' };
  let calls = [];
  context.api = async (path, method, body) => { calls.push([path, method, body.method]); return { notification: 'notified' }; };
  context.closeDetails = () => {};
  context.refreshView = async () => {};
  const panel = context.completionPanel(booking);
  const nodes = [panel]; for (let i=0; i<nodes.length; i++) nodes.push(...nodes[i].children);
  const mark = nodes.find(n => n.textContent === 'Mark as notified');
  const select = nodes.find(n => n.className === 'completion-method');
  assert.equal(mark.disabled, true);
  assert.equal(calls.length, 0);
  select.value = 'whatsapp'; select.onchange(); assert.equal(mark.disabled, false);
  await mark.onclick();
  assert.deepEqual(calls, [['bookings/42/mark-notified', 'POST', 'whatsapp']]);
  assert.match(elements.message.textContent, /contact recorded/);
  const history = context.completionPanel({ ...booking, notification_status: 'notified', completion_notification_method: 'whatsapp', completion_notified_by: 'manager', completion_notified_at: '2026-12-28T12:00:00Z' });
  assert.match(allText(history), /WhatsApp recorded by manager/);
  assert.doesNotMatch(allText(history), /Mark as notified|Notify via WhatsApp/);
});
