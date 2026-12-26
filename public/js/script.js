/* =========================================================
   TariQ CarWash - script.js

   Every feature in this file follows the same 3 steps:
     1. FIND an element on the page    -> document.getElementById(...) / querySelector(...)
     2. LISTEN for something to happen -> addEventListener('click' / 'change' / 'submit', ...)
     3. CHANGE the page                -> .textContent, .classList, .innerHTML

   This file is loaded with "defer" in index.html, so all the
   HTML already exists by the time this code runs.

   Note: "() => { ... }" is just a short way of writing a function.
   ========================================================= */




// WhatsApp number in international format, without "+" or spaces.
const WHATSAPP_NUMBER = '254792750254';
const BUSINESS_TIME_ZONE = 'Africa/Nairobi';

// Opening hours on a 24-hour clock. 0 = Sunday, 1 = Monday ... 6 = Saturday.
const OPENING_HOURS = {
    0: null,                     // Sunday: closed
    1: { open: 7, close: 17 },   // Monday
    2: { open: 7, close: 17 },   // Tuesday
    3: { open: 7, close: 17 },   // Wednesday
    4: { open: 7, close: 17 },   // Thursday
    5: { open: 7, close: 17 },   // Friday
    6: { open: 7, close: 17 }    // Saturday
};

let VEHICLES = [], SERVICES = [], PACKAGES = [];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const BUSINESS_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});
const BUSINESS_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIME_ZONE,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
});


/* =========================================================
   1. FOOTER YEAR
   Puts the current year in the footer so you never edit it by hand.
   ========================================================= */
const yearEl = document.getElementById('year');

if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
}


/* =========================================================
   2. OPEN / CLOSED BADGE (in the red hero section)
   Reads the business timezone clock and compares it with OPENING_HOURS.
   ========================================================= */
const openStatus = document.getElementById('open-status');

// Turns 19 into "7:00 PM"
function formatHour(hour) {
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 || 12;
    return hour12 + ':00 ' + suffix;
}

// Looks ahead day by day to find the next day you are open
function nextOpening(currentDay) {
    for (let i = 1; i <= 7; i++) {
        const day = (currentDay + i) % 7;
        const hours = OPENING_HOURS[day];
        if (hours) {
            const when = i === 1 ? 'tomorrow' : DAY_NAMES[day];
            return 'opens ' + when + ' at ' + formatHour(hours.open);
        }
    }
    return 'check back soon';
}

function updateOpenStatus() {
    const now = new Date();
    const parts = BUSINESS_TIME_FORMATTER.formatToParts(now);
    const partValue = (type) => parts.find((part) => part.type === type).value;
    const currentDay = DAY_NAMES.indexOf(partValue('weekday'));
    const today = OPENING_HOURS[currentDay];
    const currentHour = Number(partValue('hour')) + Number(partValue('minute')) / 60;
    const isOpen = Boolean(today) && currentHour >= today.open && currentHour < today.close;

    if (isOpen) {
        openStatus.textContent = 'Open now, until ' + formatHour(today.close);
    } else if (today && currentHour < today.open) {
        openStatus.textContent = 'Closed now, opens today at ' + formatHour(today.open);
    } else {
        openStatus.textContent = 'Closed now, ' + nextOpening(currentDay);
    }

    openStatus.classList.toggle('is-open', isOpen);
    openStatus.classList.toggle('is-closed', !isOpen);
}

if (openStatus) {
    updateOpenStatus();
    setInterval(updateOpenStatus, 60000); // check again every 60 seconds
}


/* =========================================================
   3. HIGHLIGHT THE CURRENT SECTION IN THE MENU
   ========================================================= */
const navLinks = document.querySelectorAll('nav li a:not(.nav-cta)'); // the Book Now button is not a section link
const sections = document.querySelectorAll('main section');

function setActiveLink(sectionId) {
    navLinks.forEach((link) => {
        const isMatch = link.getAttribute('href') === '#' + sectionId;
        link.classList.toggle('active', isMatch);
        if (isMatch) {
            link.setAttribute('aria-current', 'true');
        } else {
            link.removeAttribute('aria-current');
        }
    });

    // Lets CSS move the back-to-top button up so it doesn't cover the total bar
    document.body.classList.toggle('in-prices', sectionId === 'prices');
}

if ('IntersectionObserver' in window) {
    const sectionObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                setActiveLink(entry.target.id);
            }
        });
    }, { rootMargin: '-45% 0px -50% 0px' });

    sections.forEach((section) => sectionObserver.observe(section));
}


/* =========================================================
   4. BACK-TO-TOP BUTTON
   ========================================================= */
const backToTop = document.getElementById('back-to-top');

if (backToTop) {
    window.addEventListener('scroll', () => {
        backToTop.classList.toggle('show', window.scrollY > 400);
    }, { passive: true });

    backToTop.addEventListener('click', () => {
        window.scrollTo({ top: 0 });
    });
}


/* =========================================================
   6. PRICE CALCULATOR
   (Comes before feature 5 because the booking form uses it.)

   "state" remembers what the customer has chosen. Whenever they
   change something, we update "state" and then call updatePrices(),
   which redraws every price, tick and total from that state.
   ========================================================= */
const state = {
    vehicle: null,  // starts on the first vehicle type
    packageId: null,          // no package chosen yet
    extras: new Set()         // individual services ticked (a Set is a list with no repeats)
};

// Small helper functions
function formatKES(amount) {
    return 'KES ' + amount.toLocaleString('en-KE');
}

function findService(id) {
    return SERVICES.find((service) => service.id === id);
}

function findPackage(id) {
    return PACKAGES.find((pkg) => pkg.id === id);
}

function servicePrice(id) {
    return findService(id).prices[state.vehicle];
}

// Normal price of everything in the package
function packageFullPrice(pkg) {
    return pkg.includes.reduce((sum, id) => sum + servicePrice(id), 0);
}

// Discounted price, rounded to the nearest 50 shillings
function packagePrice(pkg) {
    const discounted = packageFullPrice(pkg) * (1 - pkg.discount);
    return Math.max(1, Math.round(discounted / 50)) * 50;
}

function findMatchingPackage(serviceIds) {
    if (serviceIds.length === 0) return null;
    const selected = new Set(serviceIds);
    return PACKAGES.find((pkg) =>
        pkg.includes.length === selected.size && pkg.includes.every((id) => selected.has(id))
    ) || null;
}

// Works out what is chosen and the total. Used by the total bar,
// the booking form and the WhatsApp message.
function getSelection() {
    const selectedPackage = state.packageId ? findPackage(state.packageId) : null;
    const selectedServiceIds = [
        ...(selectedPackage ? selectedPackage.includes : []),
        ...state.extras
    ];
    const matchingPackage = findMatchingPackage(selectedServiceIds);
    const pkg = matchingPackage || selectedPackage;
    const extras = matchingPackage ? [] : Array.from(state.extras);
    const items = [];
    let total = pkg ? packagePrice(pkg) : 0;

    if (pkg) {
        items.push(pkg.name + ' package');
    }
    extras.forEach((id) => {
        items.push(findService(id).name);
        total += servicePrice(id);
    });

    const vehicle = VEHICLES.find((v) => v.id === state.vehicle);
    return {
        items: items,
        total: total,
        vehicleLabel: vehicle.label,
        packageId: pkg ? pkg.id : null,
        serviceIds: extras,
        packageLabel: pkg ? pkg.name : null,
        autoMatched: Boolean(matchingPackage && matchingPackage.id !== state.packageId)
    };
}

const vehicleOptions = document.getElementById('vehicle-options');
const packageList = document.getElementById('package-list');
const serviceList = document.getElementById('service-list');
const totalEl = document.getElementById('total');
const selectionSummary = document.getElementById('selection-summary');
const bookingSummary = document.getElementById('booking-summary');

// Builds the buttons and checkboxes ONCE from the data at the top.
// Later we only update their text, so keyboard focus is never lost.
function buildPriceList() {
    // .map() turns each item in the list into a piece of HTML; .join('') glues them together
    vehicleOptions.innerHTML = VEHICLES.map((vehicle, index) => `
        <label class="vehicle-option">
            <input type="radio" name="vehicle" value="${vehicle.id}" ${index === 0 ? 'checked' : ''}>
            <span>${vehicle.label}</span>
        </label>
    `).join('');

    packageList.innerHTML = PACKAGES.map((pkg) => `
        <button type="button" class="package-card" data-package="${pkg.id}" aria-pressed="false">
            <span class="package-card-heading">
                <span class="package-name">${pkg.name}</span>
                <span class="package-choice">Choose</span>
            </span>
            <span class="package-includes" role="list">${pkg.includes.map((id) =>
                `<span class="package-included-item" role="listitem">${findService(id).name}</span>`
            ).join('')}</span>
            <span class="package-card-price-row">
                <span class="package-price"></span>
                <span class="package-save"></span>
            </span>
        </button>
    `).join('');

    serviceList.innerHTML = SERVICES.map((service) => `
        <label class="service-option">
            <input type="checkbox" value="${service.id}">
            <span class="service-name">${service.name}</span>
            <span class="service-price"></span>
        </label>
    `).join('');
}

// Redraws prices, ticks and totals from "state"
function updatePrices() {
    const pkg = state.packageId ? findPackage(state.packageId) : null;
    const included = pkg ? pkg.includes : [];
    const selection = getSelection();

    // If a package already covers a ticked service, untick it as an extra
    included.forEach((id) => state.extras.delete(id));

    // Package cards: price, saving and whether it is selected
    packageList.querySelectorAll('.package-card').forEach((card) => {
        const cardPackage = findPackage(card.dataset.package);
        const saving = packageFullPrice(cardPackage) - packagePrice(cardPackage);
        card.querySelector('.package-price').textContent = formatKES(packagePrice(cardPackage));
        card.querySelector('.package-save').textContent = 'Save ' + formatKES(saving);
        const selected = !selection.autoMatched && card.dataset.package === state.packageId;
        const matched = selection.autoMatched && card.dataset.package === selection.packageId;
        card.setAttribute('aria-pressed', String(selected));
        card.classList.toggle('is-matched', matched);
        card.querySelector('.package-choice').textContent = selected
            ? 'Selected'
            : matched ? 'Matched' : 'Choose';
    });

    // Service checkboxes: price, or "Included" if the package covers it
    serviceList.querySelectorAll('.service-option').forEach((row) => {
        const checkbox = row.querySelector('input');
        const id = checkbox.value;
        const isIncluded = included.includes(id);

        checkbox.checked = isIncluded || state.extras.has(id);
        checkbox.disabled = isIncluded;
        row.classList.toggle('is-included', isIncluded);
        row.querySelector('.service-price').textContent = isIncluded ? 'Included' : formatKES(servicePrice(id));
    });

    // Total bar
    totalEl.textContent = formatKES(selection.total);
    selectionSummary.textContent = selection.autoMatched
        ? selection.packageLabel + ' price applied to matching services'
        : selection.items.length ? selection.items.join(' + ') : 'Nothing selected yet';

    // Booking form summary
    if (bookingSummary) {
        bookingSummary.removeAttribute('aria-invalid');
        if (selection.items.length) {
            bookingSummary.innerHTML =
                '<strong>' + selection.vehicleLabel + ':</strong> ' + selection.items.join(' + ') +
                (selection.autoMatched ? ' <span>— matching package price applied</span>' : '') +
                '<br>Estimated total: <strong>' + formatKES(selection.total) + '</strong>' +
                ' <a href="#prices">Change</a>';
        } else {
            bookingSummary.innerHTML = 'No services chosen yet. <a href="#prices">Choose services</a>';
        }
    }
}

async function initCalculator() {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw new Error('Catalogue unavailable');
    ({ vehicles: VEHICLES, services: SERVICES, packages: PACKAGES } = await response.json());
    state.vehicle = VEHICLES[0].id;
    buildPriceList();

    // Vehicle changed
    vehicleOptions.addEventListener('change', (event) => {
        state.vehicle = event.target.value;
        updatePrices();
    });

    // Package clicked. Clicking the chosen package again removes it.
    // "closest" finds the card even if the click landed on text inside it.
    packageList.addEventListener('click', (event) => {
        const card = event.target.closest('.package-card');
        if (!card) return;
        const id = card.dataset.package;
        state.packageId = state.packageId === id ? null : id;
        updatePrices();
    });

    // A service ticked or unticked
    serviceList.addEventListener('change', (event) => {
        const id = event.target.value;
        if (event.target.checked) {
            state.extras.add(id);
        } else {
            state.extras.delete(id);
        }
        updatePrices();
    });

    updatePrices(); // draw everything the first time
}


/* =========================================================
   5. BOOKING REQUEST -> API AND WHATSAPP
   Validates and saves a request, then opens WhatsApp for the customer to send it.
   Saving a request does not confirm or reserve an appointment.
   ========================================================= */
const form = document.getElementById('booking-form');
const pendingKeys = new Map();
async function requestIdentity(body) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
    const slot = 'booking-' + Array.from(new Uint8Array(digest)).join('-');
    function reserve() {
        const now = Date.now();
        let record = pendingKeys.get(slot);
        try { record = JSON.parse(localStorage.getItem(slot)) || record; } catch {}
        if (!record || record.until <= now) {
            record = {key:crypto.randomUUID(), until:now + 86400000};
        }
        pendingKeys.set(slot, record);
        try { localStorage.setItem(slot, JSON.stringify(record)); } catch {}
        return {slot, key:record.key};
    }
    return navigator.locks ? navigator.locks.request(slot, reserve) : reserve();
}

const requestButton = form.querySelector('button[type="submit"]');
requestButton.disabled = true;
initCalculator().then(() => {
    requestButton.disabled = false;
}).catch(() => {
    vehicleOptions.textContent = 'Prices unavailable. Reload this page to retry.';
    bookingSummary.textContent = 'Booking unavailable until prices load. Please reload.';
});

// Turns the current date in the business timezone into the date-input format.
function toInputDate(date) {
    const parts = BUSINESS_DATE_FORMATTER.formatToParts(date);
    const partValue = (type) => parts.find((part) => part.type === type).value;
    return partValue('year') + '-' + partValue('month') + '-' + partValue('day');
}

function normalizeKenyanPhone(value) {
    const compact = value.trim().replace(/[\s()-]/g, '');

    if (/^0[17]\d{8}$/.test(compact)) {
        return '254' + compact.slice(1);
    }
    if (/^\+?254[17]\d{8}$/.test(compact)) {
        return compact.replace(/^\+/, '');
    }
    return null;
}

if (form) {
    const nameInput = document.getElementById('name');
    const phoneInput = document.getElementById('phone');
    const dateInput = document.getElementById('date');
    const timeInput = document.getElementById('time');
    const notesInput = document.getElementById('notes');
    const formMessage = document.getElementById('form-message');

    dateInput.min = toInputDate(new Date());

    function showError(text, field) {
        formMessage.textContent = text;
        formMessage.className = 'form-message error';
        if (field) {
            field.setAttribute('aria-invalid', 'true');
            field.focus();
        }
    }

    function showSuccess(text) {
        formMessage.textContent = text;
        formMessage.className = 'form-message success';
    }

    form.addEventListener('input', (event) => {
        event.target.removeAttribute('aria-invalid');
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        if (requestButton.disabled) return;
        const selection = getSelection();
        const name = nameInput.value.trim();
        const phone = normalizeKenyanPhone(phoneInput.value);
        const date = dateInput.value;
        const time = timeInput.value;
        const notes = notesInput.value.trim();

        if (selection.items.length === 0) {
            return showError('Choose at least one service or package in the Prices section.', bookingSummary);
        }
        if (name.length < 2) {
            return showError('Enter your name.', nameInput);
        }
        if (!phone) {
            return showError('Enter a valid phone number, for example 0712 345 678.', phoneInput);
        }
        if (!date) {
            return showError('Pick a date for your booking.', dateInput);
        }
        const now = new Date();
        dateInput.min = toInputDate(now);
        const currentTime = now.toLocaleTimeString('en-GB', {
            timeZone: BUSINESS_TIME_ZONE, hour: '2-digit', minute: '2-digit'
        });
        if (date === dateInput.min && (time || '17:00') < currentTime) {
            return showError('Choose a later time or another day in Kenya.', timeInput);
        }
        if (date < dateInput.min) {
            return showError('That date has passed. Pick today or a later date.', dateInput);
        }
        if (new Date(date + 'T00:00:00Z').getUTCDay() === 0) {
            return showError('We are closed on Sundays. Choose a date from Monday to Saturday.', dateInput);
        }
        if (time && (time < '07:00' || time > '17:00')) {
            return showError('Choose a preferred time between 7:00 AM and 5:00 PM Kenya time.', timeInput);
        }

        const submitButton = form.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = 'Saving request...';
        let whatsappWindow = null;
        let bookingSaved = false;

        try {
            whatsappWindow = window.open('about:blank', '_blank');
            if (whatsappWindow) whatsappWindow.opener = null;
            const body = JSON.stringify({
                    name: name,
                    phone: phone,
                    whatsappUpdatesOptIn: document.getElementById('whatsapp-updates').checked,
                    vehicleId: state.vehicle,
                    packageId: selection.packageId,
                    serviceIds: selection.serviceIds.sort(),
                    date: date,
                    time: time,
                    notes: notes
                });
            const {slot, key} = await requestIdentity(body);
            const response = await fetch('/api/bookings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
                body
            });
            const result = await response.json();

            if (!response.ok || !result.success) {
                return showError(result.message || 'We could not save your request. Please try again.');
            }
            bookingSaved = true;

            // Briefly reuse the receipt across tabs, even after a successful response.
            const receipt = {key, until:Date.now() + 60000};
            pendingKeys.set(slot, receipt);
            try { localStorage.setItem(slot, JSON.stringify(receipt)); } catch {}
            const lines = [
                'Hello TariQ CarWash, I have submitted booking request #' + result.bookingId + '. This is not yet confirmed.',
                '',
                'Name: ' + name,
                'Phone: ' + phone,
                'Vehicle: ' + result.booking.vehicle,
                'Services: ' + [result.booking.package ? result.booking.package + ' package' : '']
                    .concat(result.booking.services)
                    .filter(Boolean)
                    .join(' + '),
                'Estimated total: ' + formatKES(result.booking.estimatedTotal),
                'Requested date: ' + result.booking.date,
                'Preferred time: ' + (result.booking.time || 'Not specified')
            ];
            if (notes) lines.push('Notes: ' + notes);

            const url = 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(lines.join('\n'));
            showSuccess('Your request #' + result.bookingId + ' has been saved. It is not confirmed or reserved until we contact you. WhatsApp is opening so you can send the details.');
            form.reset();
            if (whatsappWindow && !whatsappWindow.closed) {
                whatsappWindow.location.href = url;
            } else {
                window.location.assign(url);
            }
        } catch (error) {
            showError('We could not connect to the booking service. Please try again.');
        } finally {
            if (!bookingSaved && whatsappWindow && !whatsappWindow.closed) {
                whatsappWindow.close();
            }
            submitButton.disabled = false;
            submitButton.textContent = 'Request Booking';
        }
    });
}


/* =========================================================
   7. NAVIGATION: PHONE MENU AND SCROLL EFFECT
   - The menu button opens and closes the menu on phones.
   - The header gets a "scrolled" class once you scroll down,
     and CSS uses it to add a stronger shadow and a slimmer bar.
   ========================================================= */
const siteHeader = document.getElementById('site-header');
const menuToggle = document.getElementById('menu-toggle');
const navMenu = document.getElementById('nav-menu');

function setMenu(isOpen) {
    navMenu.classList.toggle('open', isOpen);
    menuToggle.setAttribute('aria-expanded', String(isOpen));
    menuToggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
}

if (menuToggle && navMenu) {
    menuToggle.addEventListener('click', () => {
        setMenu(!navMenu.classList.contains('open'));
    });

    // Close the menu after a link is tapped
    navMenu.addEventListener('click', (event) => {
        if (event.target.closest('a')) setMenu(false);
    });

    // Close the menu with the Escape key
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') setMenu(false);
    });
}

if (siteHeader) {
    window.addEventListener('scroll', () => {
        siteHeader.classList.toggle('scrolled', window.scrollY > 20);
    }, { passive: true });
}
