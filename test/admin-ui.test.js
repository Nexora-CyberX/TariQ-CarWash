const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Lightweight DOM fixture: exercise render logic without logging into a real account.
function setup() {
  const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');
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
  vm.runInContext(js.slice(0, js.indexOf("\nel('schedule-date').value=businessDate();")), context);
  const allText = n => [n.textContent, ...n.children.map(allText)].join(' ');
  return { context, elements, allText, regions };
}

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

test('sidebar displays real pending and attention counts and clears zero values', () => {
  const { context, elements } = setup();
  context.renderNavigationCounts({ pendingBookings: 8, whatsappAttention: 123 });
  assert.equal(elements['pending-badge'].textContent, '8');
  assert.equal(elements['whatsapp-badge'].textContent, '99+');
  assert.equal(elements['nav-whatsapp'].attributes['aria-label'], 'WhatsApp, 123 completion notifications need attention');
  context.renderNavigationCounts({ pendingBookings: 0, whatsappAttention: 0 });
  assert.equal(elements['pending-badge'].hidden, true);
  assert.equal(elements['whatsapp-badge'].hidden, true);
});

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

test('statistics show counts and safe zero-booking percentages', () => {
  const { context, elements, allText } = setup();
  context.renderStatistics({ totalBookings: 6, byStatus: { pending: 1, contacted: 1, confirmed: 1, in_progress: 0, completed: 3, cancelled: 0 } });
  assert.equal(elements['statistics-grid'].children.length, 7);
  assert.match(allText(elements['statistics-grid']), /50% completed/);
  context.renderStatistics({ totalBookings: 0, byStatus: { pending: 0, completed: 0 } });
  assert.match(allText(elements['statistics-grid']), /No bookings yet/);
});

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

test('analytics combines only supplied estimates and displays popular services', () => {
  const { context, elements, allText } = setup();
  context.renderAnalytics({ daily: [{ day: '2027-01-01', completedValue: 950, completedCount: 1, openValue: 500 }, { day: '2027-01-02', completedValue: 1050, completedCount: 1, openValue: 0 }], popularItems: [{ item: 'quick', kind: 'package', count: 2 }] });
  assert.match(allText(elements['analytics-summary']), /KES 2,000/);
  assert.match(allText(elements['analytics-summary']), /KES 1,000/);
  assert.match(allText(elements['popular-items']), /Quick Clean package/);
  assert.equal(elements['analytics-chart'].children[0].children[1].children.length, 2);
});

test('booking, customer and notification cards preserve status and consent information', () => {
  const { context, elements, allText } = setup();
  const booking = { id: '1', customer_name: 'Example Customer', phone: '254712345678', day: '2027-01-01', vehicle_id: 'saloon', package_id: 'quick', service_ids: ['engine'], estimated_total: 950, notes: 'Example note', status: 'completed', whatsapp_updates_opt_in: true, whatsapp_completion_notification_status: 'failed', whatsapp_completion_notification_error: 'Configuration required', whatsapp_completion_notification_retryable: true };
  context.renderBookings({ bookings: [booking], statuses: ['pending', 'completed'], bays: [1], more: false });
  assert.match(allText(elements.list), /Quick Clean package \+ Engine Wash/);
  assert.match(allText(elements.list), /View details/);
  context.setBookingMode('cards');
  assert.match(allText(elements.list), /Retry notification/);
  context.renderCustomers({ matchingCount: 1, more: false, customers: [{ customer_name: booking.customer_name, phone: booking.phone, bookings: 3, completed: 2, completed_value: 2000, last_requested_date: booking.day }] });
  assert.match(allText(elements['customer-list']), /3 bookings/);
  assert.match(allText(elements['customer-list']), /View history/);
  context.renderNotifications({ byStatus: { accepted: 1, failed: 1, pending: 0, sending: 0, not_sent: 0 }, more: false, notifications: [{ ...booking, notification_status: 'failed', error: 'Configuration required', retryable: true }] });
  assert.match(allText(elements['notification-summary']), /Delivery not confirmed/);
  assert.match(allText(elements['notification-list']), /Retry notification/);
});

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

test('period comparisons handle zero activity and actual prior totals', () => {
  const { context } = setup();
  assert.match(context.comparison(1500, 1000), /\+50\.0%/);
  assert.match(context.comparison(10, 0), /New activity/);
  assert.match(context.comparison(0, 0), /No activity/);
  assert.match(context.comparison(1, undefined), /unavailable/);
});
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
