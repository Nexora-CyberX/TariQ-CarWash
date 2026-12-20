const el = id => document.getElementById(id);
const label = s => s.replaceAll('_',' ');
let page = 0;
let revision = 0;

function signedIn(active) {
    el('desk').hidden = el('logout').hidden = !active;
    el('login').hidden = active;
    if (!active) {
        el('settings').open=false;
        revision++;
        page = 0;
        el('list').replaceChildren();
        el('filters').reset();
    }
}
async function api(path,method='GET',body={}) {
    const response = await fetch('/api/admin/'+path,{
        method,headers:{'Content-Type':'application/json','X-Staff':'1'},
        body:method==='GET' ? undefined : JSON.stringify(body)
    });
    if (response.status===401) signedIn(false);
    if (!response.ok) throw new Error(({401:'Please sign in with your staff password.',
        422:'Choose a bay and valid start and finish times between 07:00 and 17:00.',
        423:'This bay is already booked. Choose another bay or time.',
        409:'Booking changed or time has passed. Refresh the list and try again.',
        429:'Too many attempts. Try again in ten minutes.',
        503:'Staff access needs configuration.'})[response.status] || 'Request failed. Please retry.');
    if (response.status!==204) return response.json();
}
function action(fn) {
    return async event => {
        event?.preventDefault();
        el('message').textContent = '';
        try { await fn(); } catch(error) { el('message').textContent = error.message; }
    };
}
function notificationMessage(result) {
    if (result.notification==='accepted') return 'WhatsApp accepted the completion notification; final delivery is not confirmed here.';
    if (result.notification==='not_opted_in') return 'Status updated, but the customer did not opt in to WhatsApp updates.';
    if (result.notification==='failed') return 'Status updated, but WhatsApp notification failed: '+(result.notificationError || 'check the API settings.');
    if (result.notification==='pending' || result.notification==='sending') return 'Status updated; WhatsApp notification is still processing.';
    return 'Updated booking #'+result.bookingId;
}
function row(b,statuses,bays) {
    const card = document.createElement('article');
    card.dataset.status = b.status;
    const details = document.createElement('div');
    const services = [b.package_id && b.package_id+' package',...b.service_ids].filter(Boolean);
    details.textContent = [
        '#'+b.id+'   '+b.customer_name+'   +'+b.phone,
        b.day+'   '+(b.preferred_time?.slice(0,5) || 'Time flexible')+'   ·   '+label(b.status),
        b.vehicle_id+'   ·   '+services.join(', ')+'   ·   KES '+b.estimated_total.toLocaleString(),
        b.notes,
        b.status==='completed' && b.whatsapp_updates_opt_in
            ? 'WhatsApp completion update: '+label(b.whatsapp_completion_notification_status)
                +(b.whatsapp_completion_notification_error ? ' — '+b.whatsapp_completion_notification_error : '')
            : null
    ].filter(Boolean).join('\n');
    const select = document.createElement('select');
    select.setAttribute('aria-label','Status for booking '+b.id);
    for (const s of statuses) select.add(new Option(label(s),s));
    select.value = b.status;
    const slot = document.createElement('div');
    slot.className = 'slot';
    function field(name,input) {
        const wrap = document.createElement('label');
        wrap.textContent = name;
        wrap.append(input);
        slot.append(wrap);
        return input;
    }
    const bay = field('Bay',document.createElement('select'));
    bay.add(new Option(bays.length?'Select bay':'No bays configured',''));
    for (const id of bays) bay.add(new Option('Bay '+id,id));
    bay.value = b.bay || '';
    function clock(name,value) {
        const input = field(name,document.createElement('input'));
        input.type='time';
        input.min='07:00';
        input.max='17:00';
        input.value=value?.slice(0,5) || '';
        return input;
    }
    const start = clock('Start (Kenya)',b.starts || b.preferred_time);
    const end = clock('Finish',b.ends);
    select.onchange = () => { card.dataset.status = select.value; slot.hidden = !['confirmed','in_progress'].includes(select.value); };
    select.onchange();
    const save = document.createElement('button');
    save.textContent = 'Update status';
    save.onclick = action(async () => {
        save.disabled = true;
        try {
            const result = await api('bookings/'+b.id+'/status','PATCH',{previous:b.status,status:select.value,bay:Number(bay.value),starts:start.value,ends:end.value});
            await refresh();
            result.bookingId = b.id;
            el('message').textContent = notificationMessage(result);
        } finally { save.disabled = false; }
    });
    card.append(details,select,slot,save);
    if (b.status==='completed' && b.whatsapp_updates_opt_in &&
        b.whatsapp_completion_notification_retryable) {
        const retry = document.createElement('button');
        retry.textContent = 'Retry WhatsApp notification';
        retry.onclick = action(async () => {
            retry.disabled = true;
            try {
                const result = await api('bookings/'+b.id+'/notify-completed','POST');
                await refresh();
                el('message').textContent = notificationMessage(result);
            } finally { retry.disabled = false; }
        });
        card.append(retry);
    }
    return card;
}
async function refresh() {
    const current = ++revision;
    const query = new URLSearchParams({page,q:el('q').value,date:el('date').value,status:el('status').value});
    const data = await api('bookings?'+query);
    if (revision!==current) return;
    signedIn(true);
    if (el('status').length===1) {
        for (const s of data.statuses) el('status').add(new Option(label(s),s));
    }
    el('list').replaceChildren(...data.bookings.map(b=>row(b,data.statuses,data.bays)));
    if (!data.bookings.length) el('list').textContent = 'No matching bookings.';
    el('prev').disabled = page===0;
    el('next').disabled = !data.more;
    el('page').textContent = 'Page '+(page+1);
    await refreshStatistics();
}
async function refreshStatistics() {
    const data = await api('statistics');
    const cards = [
        ['All bookings',data.totalBookings],
        ...Object.entries(data.byStatus).map(([status,count])=>[label(status),count])
    ].map(([title,count]) => {
        const card = document.createElement('div');
        card.className = 'stat-card';
        const heading = document.createElement('span');
        heading.className = 'stat-label';
        heading.textContent = title;
        const value = document.createElement('span');
        value.className = 'stat-value';
        value.textContent = Number(count).toLocaleString();
        card.append(heading,value);
        return card;
    });
    el('statistics-grid').replaceChildren(...cards);
}
el('login').onsubmit = action(async () => {
    const password = el('password').value;
    el('password').value = '';
    await api('login','POST',{username:el('username').value.trim(),password});
    await refresh();
});
el('logout').onclick = action(async () => {
    await api('logout','POST');
    signedIn(false);
});
el('filters').onsubmit = action(() => { page=0; return refresh(); });
el('filters').onreset = () => {
    if (!el('desk').hidden) setTimeout(action(() => { page=0; return refresh(); }),0);
};
el('prev').onclick = action(() => { page--; return refresh(); });
el('next').onclick = action(() => { page++; return refresh(); });
action(refresh)();
let rates = [];
function showRate() {
    const rate = rates[el('rate').selectedIndex];
    if (!rate) return;
    const discount = rate.vehicle==='discount';
    el('unit').firstChild.textContent = discount?'Discount (%)':'Price (KES)';
    el('amount').max = discount ? 99 : 10000000;
    el('amount').value = rate.amount;
}
async function settings() {
    const data = await api('settings');
    rates = data.rates;
    el('configured').textContent = data.bays.length?'Bays in use: '+data.bays.join(', '):'Add a physical bay before confirming appointments.';
    el('rate').replaceChildren(...rates.map(r=>new Option(r.item+' · '+r.vehicle)));
    showRate();
}
el('settings').ontoggle = action(async () => { if (el('settings').open) await settings(); });
el('rate').onchange = showRate;
el('rates').onsubmit = action(async () => {
    const rate = rates[el('rate').selectedIndex];
    await api('rates','PATCH',{...rate,previous:rate.amount,amount:Number(el('amount').value)});
    await settings();
    el('message').textContent = 'Updated '+rate.item+' · '+rate.vehicle;
});
el('bays').onsubmit = action(async () => {
    await api('bays','POST',{id:Number(el('bay').value)});
    await settings();
    await refresh();
    el('message').textContent = 'Bay added.';
});