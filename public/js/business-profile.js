/** @file Shared Kenyan business-profile defaults, hours and browser branding. */
(function (root) {
    'use strict';
    const defaults = Object.freeze({ name: 'TariQ CarWash', phone: '254792750254', whatsapp: '254792750254', email: '', address: '', logo: '', primaryColor: '#c9242f', adminColor: '#007582', open: '07:00', close: '17:00', days: [1,2,3,4,5,6], depositPercent: 30 });
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    let profile = { ...defaults };
    /** @returns {Object} Current profile snapshot. */
    function current() { return profile; }
    /** @param {Object} next - Validated public profile. @returns {Object} Updated snapshot. */
    function set(next) { profile = { ...defaults, ...next }; return profile; }
    /** @param {string} date - ISO service date. @param {Object} p - Profile. @returns {boolean} Whether the business opens that day. */
    function isOpenDay(date, p = profile) { return p.days.includes(new Date(date + 'T00:00:00Z').getUTCDay()); }
    /** @param {Object} p - Profile. @returns {string} Public opening schedule. */
    function hoursLabel(p = profile) { return p.days.map(d => days[d]).join(', ') + ' · ' + p.open + '–' + p.close + ' EAT'; }
    /** Apply identity and theme to marked elements without injecting HTML. @param {Object} p - Validated profile. */
    function apply(p) {
        const previousName = profile.name;
        set(p);
        if (typeof document === 'undefined') return;
        for (const el of document.querySelectorAll('[data-business-name]')) if (el.textContent.trim() !== p.name) el.textContent = p.name;
        for (const el of document.querySelectorAll('[data-business-phone]')) el.textContent = '+' + p.phone;
        for (const el of document.querySelectorAll('[data-business-whatsapp]')) el.textContent = '+' + p.whatsapp;
        for (const el of document.querySelectorAll('[data-business-hours]')) el.textContent = hoursLabel(p);
        for (const el of document.querySelectorAll('[data-business-address]')) { el.textContent = p.address; el.hidden = !p.address; }
        for (const el of document.querySelectorAll('[data-business-email]')) { el.textContent = p.email; el.href = 'mailto:' + p.email; el.hidden = !p.email; }
        // Existing links retain accessible labels and are updated consistently on all public pages.
        for (const a of document.querySelectorAll('a[href="tel:+254792750254"],a[data-business-tel]')) { a.dataset.businessTel = ''; a.href = 'tel:+' + p.phone; a.setAttribute('aria-label', 'Call ' + p.name); if (a.title) a.title = 'Call +' + p.phone; }
        for (const a of document.querySelectorAll('a[href="https://wa.me/254792750254"],a[data-business-chat]')) { a.dataset.businessChat = ''; a.href = 'https://wa.me/' + p.whatsapp; }
        for (const el of document.querySelectorAll('[data-business-logo]')) { el.hidden = !p.logo; if (p.logo) el.src = p.logo; }
        for (const el of document.querySelectorAll('[data-default-logo]')) el.hidden = Boolean(p.logo);
        const color = p.primaryColor, admin = p.adminColor;
        document.documentElement.style.setProperty('--red', color);
        document.documentElement.style.setProperty('--red-dark', 'color-mix(in srgb,' + color + ' 78%, black)');
        document.documentElement.style.setProperty('--red-soft', 'color-mix(in srgb,' + color + ' 9%, white)');
        document.documentElement.style.setProperty('--teal', admin);
        document.documentElement.style.setProperty('--teal-dark', 'color-mix(in srgb,' + admin + ' 78%, black)');
        if (document.title.includes(previousName)) document.title = document.title.replace(previousName, p.name);
        const meta = document.querySelector('meta[name="description"]'); if (meta) meta.content = meta.content.replace(previousName, p.name);
        const time = document.getElementById('time'); if (time) { time.min = p.open; time.max = p.close; }
        document.dispatchEvent(new CustomEvent('business-profile-updated', { detail: p }));
    }
    const api = { defaults, current, set, apply, isOpenDay, hoursLabel };
    if (typeof module === 'object' && module.exports) { module.exports = api; return; }
    root.TariQBusiness = api;
    api.ready = fetch('/api/business', { cache: 'no-store' }).then(r => { if (!r.ok) throw Error('Profile unavailable'); return r.json(); }).then(p => { apply(p); return p; }).catch(() => current());
})(typeof globalThis === 'object' ? globalThis : this);
