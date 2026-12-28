/**
 * @file Service photo metadata, comparison layouts, full-size viewer, service links and live starting prices.
 */
const services = {
  body: {
    name: 'Body Wash',
    description: 'Our body wash removes surface dirt from the exterior using a thorough wash and rinse. These photos show the same vehicle before and after its body wash.',
    before: '/images/gallery/body%20wash%20before.jpeg',
    beforeAlt: 'Black SUV covered in dried mud and dirt before its body wash.',
    after: '/images/gallery/body%20wash%20after.jpeg',
    afterAlt: 'The same black SUV clean after its body wash.',
  },
  engine: {
    name: 'Engine Wash',
    description: 'Engine-bay cleaning removes built-up dust and grime from accessible surfaces while taking care around engine components. The photos show the engine bay before and after cleaning.',
    before: '/images/gallery/Engine%20wash%20before.jpeg',
    beforeAlt: 'Dusty engine bay before engine cleaning.',
    after: '/images/gallery/Engine%20wash%20after.jpeg',
    afterAlt: 'Cleaned engine bay after engine cleaning.',
  },
  vacuum: {
    name: 'Vacuum Cleaning',
    description: 'Interior vacuum cleaning lifts loose dust, crumbs, and debris from seats and footwells to help refresh the cabin. These photos show the seats and floor before and after vacuum cleaning.',
    before: '/images/gallery/Vaccum%20cleaning%20before.jpeg',
    beforeAlt: 'Vehicle interior with crumbs and dirt on the seats before vacuum cleaning.',
    after: '/images/gallery/Vaccum%20cleaning%20after.jpeg',
    afterAlt: 'Clean vehicle seats after vacuum cleaning.',
  },
  polish: {
    name: 'Polishing & Buffing',
    description: 'Polishing and buffing works on suitable exterior paint to improve gloss and reduce the appearance of light surface haze. Results depend on the condition of the paint. These photos show a vehicle door before and after polishing.',
    before: '/images/gallery/Polishing%20and%20buffing%20before.jpeg',
    beforeAlt: 'Vehicle door with visible surface haze and marks before polishing.',
    after: '/images/gallery/Polishing%20and%20buffing%20after.jpeg',
    afterAlt: 'Vehicle door with a clearer, glossier finish after polishing.',
  },
  carpet: {
    name: 'Carpet Cleaning',
    description: 'Carpet cleaning targets dirt embedded in vehicle carpeting and floor mats to refresh the cabin. Results vary with the material and how long dirt or stains have been present. These photos show a vehicle floor before and after cleaning.',
    before: '/images/gallery/Carpet%20cleaning%20before.jpeg',
    beforeAlt: 'Vehicle carpet with visible dirt and debris before carpet cleaning.',
    after: '/images/gallery/Carpet%20cleaning%20after.jpeg',
    afterAlt: 'Vehicle carpet cleaned of visible dirt after carpet cleaning.',
  },
  leather: {
    name: 'Leather Cleaning',
    description: 'Leather cleaning lifts everyday surface dirt from suitable leather seating and interior trim to refresh its appearance. These photos show the seat before and after cleaning.',
    before: '/images/gallery/Leather%20cleaning%20before.jpeg',
    beforeAlt: 'Leather vehicle seat with visible dirt and marks before cleaning.',
    after: '/images/gallery/leather%20cleaning%20after.jpeg',
    afterAlt: 'Leather vehicle seat after cleaning, with a cleaner surface.',
  },
  bike_body: {
    name: 'Motorcycle Body Wash', description: 'Exterior cleaning for motorcycles and sport bikes, covering suitable bodywork and accessible surfaces.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20body%20wash%20before.jpeg',
    beforeAlt: 'White motorcycle with dirt on its rear tire and bodywork before washing.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20body%20wash%20after.jpeg',
    afterAlt: 'White motorcycle with a cleaner rear tire and exterior after washing.'
  },
  bike_engine: {
    name: 'Engine Exterior Cleaning', description: 'Cleaning of the accessible exterior engine surfaces. Our team will check suitability for your motorcycle.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20engine%20exterior%20cleaning%20before.jpeg',
    beforeAlt: 'Motorcycle engine casing and cooling fins with visible dirt before cleaning.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20engine%20exterior%20cleaning%20after.jpeg',
    afterAlt: 'Motorcycle engine casing and cooling fins after exterior cleaning.'
  },
  bike_rims: {
    name: 'Rim & Wheel Detailing', description: 'Detail cleaning of motorcycle wheels and rims to remove everyday road dirt and grime.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20rim%20and%20wheel%20detailing%20before.jpeg',
    beforeAlt: 'Green motorcycle front wheel with dirt on the rim before detailing.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20rim%20and%20wheel%20detailing%20after.jpeg',
    afterAlt: 'Green motorcycle front wheel with a cleaner rim after detailing.'
  },
  bike_chain: {
    name: 'Chain Cleaning & Lubrication', description: 'Cleaning and lubrication for chain-driven motorcycles. Our team will confirm compatibility with your motorcycle.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20chain%20cleaning%20and%20lubrication%20before.jpeg',
    beforeAlt: 'Close-up of a motorcycle rear sprocket and dirty drive chain before service.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20chain%20cleaning%20and%20lubrication%20after.jpeg',
    afterAlt: 'Close-up of the motorcycle rear sprocket and drive chain after service.'
  },
  bike_polish: {
    name: 'Motorcycle Polishing & Buffing', description: 'Polishing and buffing of suitable painted motorcycle surfaces to refresh their appearance.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20polishing%20and%20buffing%20before.jpeg',
    beforeAlt: 'Green motorcycle fuel tank before polishing.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20polishing%20and%20buffing%20after.jpeg',
    afterAlt: 'Green motorcycle fuel tank with a glossier finish after polishing.'
  },
  bike_seat: {
    name: 'Motorcycle Seat Cleaning', description: 'Cleaning of suitable motorcycle seat materials to remove everyday surface dirt.', motorcycle: true,
    before: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20seat%20cleaning%20before.jpeg',
    beforeAlt: 'Black quilted motorcycle seat before cleaning.',
    after: '/images/gallery/Motocycle%20before%20and%20after%20images/Motocycle%20seat%20cleaning%20after.jpeg',
    afterAlt: 'Black quilted motorcycle seat after cleaning.'
  },
};

const serviceId = new URLSearchParams(window.location.search).get('service');
const service = Object.prototype.hasOwnProperty.call(services, serviceId) ? services[serviceId] : null;
/**
 * Find a gallery element by its HTML ID.
 * @param {string} id - Stable identifier or HTML element ID.
 * @returns {HTMLElement|null}
 */
const el = id => document.getElementById(id);
// Original photo aspect ratios for comparison frames.
const ratios = { body: .75, engine: 4 / 3, vacuum: .75, polish: 1, carpet: 1, leather: 1, bike_body: 1248 / 832, bike_engine: 1248 / 832, bike_rims: 831 / 1248, bike_chain: 1088 / 911, bike_polish: 1401 / 736, bike_seat: 1 };
// Initialize the selected gallery or display a safe unavailable state.
if (service) {
  const hasPhotos = Boolean(service.before && service.after), sliderAllowed = hasPhotos && serviceId !== 'carpet';
  document.title = service.name + (hasPhotos ? ' Gallery' : ' | Motorcycle Service') + ' | ' + (window.TariQBusiness?.current().name || 'TariQ CarWash');
  el('service-title').textContent = service.name;
  el('breadcrumb-current').textContent = service.name;
  el('service-info-title').textContent = service.name;
  el('service-description').textContent = service.description;
  if (service.motorcycle) {
    el('gallery-kicker').textContent = hasPhotos ? 'Motorcycle gallery' : 'Motorcycle service';
    document.querySelectorAll('a[href="/#services"]').forEach(link => link.href = '/?vehicle=motorcycle#services');
  }
  const bookUrl = '/?service=' + encodeURIComponent(serviceId) + (service.motorcycle ? '&vehicle=motorcycle' : '') + '#prices';
  el('gallery-book-link').href = el('gallery-header-book').href = el('gallery-mobile-book').href = bookUrl;
  const slider = el('comparison-slider'), grid = el('comparison-grid'), range = el('comparison-range'), dialog = el('photo-dialog');
  slider.style.setProperty('--ratio', String(ratios[serviceId] || 1));
  grid.style.setProperty('--ratio', String(ratios[serviceId] || 1));
  /**
   * Assign the selected original image and accessible description; report a recoverable image load error.
   * @param {HTMLImageElement} image - Target photo element.
   * @param {string} stage - Before or after photo stage.
   * @returns {void}
   */
  function setPhoto(image, stage) {
    if (image.getAttribute('src') !== service[stage]) image.src = service[stage];
    image.alt = service[stage + 'Alt'];
    image.onerror = () => { el('service-error').textContent = 'A gallery image could not load. You can still choose this service or return to all services.'; el('service-error').hidden = false; };
  }
  /**
   * Clamp and update the comparison slider and accessible percentage.
   * @returns {void}
   */
  function updateRange() {
    const percent = Math.max(0, Math.min(100, Number(range.value) || 0));
    slider.style.setProperty('--comparison', percent + '%');
    range.setAttribute('aria-valuetext', percent + ' percent before, ' + (100 - percent) + ' percent after');
  }
  /**
   * Switch overlay and side-by-side modes, falling back when overlay is unsuitable.
   * @param {boolean} compare - Whether overlay mode is requested.
   * @returns {void}
   */
  function setMode(compare) {
    compare = Boolean(compare && sliderAllowed);
    slider.hidden = !compare; grid.hidden = compare;
    el('slider-mode').setAttribute('aria-pressed', String(compare)); el('side-mode').setAttribute('aria-pressed', String(!compare));
    el('comparison-help').textContent = compare ? 'Drag the slider or use arrow keys to reveal each photo.' : sliderAllowed ? 'View both original photographs side by side. Select a photo to enlarge it.' : 'The supplied photos have different surroundings. View them side by side without an overlay.';
    if (compare) { setPhoto(el('slider-before'), 'before'); setPhoto(el('slider-after'), 'after'); updateRange(); }
    else { setPhoto(el('before-image'), 'before'); setPhoto(el('after-image'), 'after'); }
  }
  /**
   * Open the full-size photo dialog and select the requested before or after image.
   * @param {string} stage - Before or after photo stage.
   * @returns {void}
   */
  function showPhoto(stage) {
    setPhoto(el('full-image'), stage);
    el('photo-title').textContent = service.name + ' — ' + (stage === 'before' ? 'Before service' : 'After service');
    el('lightbox-before').setAttribute('aria-pressed', String(stage === 'before')); el('lightbox-after').setAttribute('aria-pressed', String(stage === 'after'));
    if (!dialog.open) { dialog.showModal(); el('photo-close').focus(); }
  }
  if (hasPhotos) {
    range.addEventListener('input', updateRange);
    el('slider-mode').addEventListener('click', () => setMode(true)); el('side-mode').addEventListener('click', () => setMode(false));
    el('comparison-modes').hidden = !sliderAllowed;
    for (const stage of ['before', 'after']) {
      el(stage + '-open').addEventListener('click', () => showPhoto(stage));
      el('full-' + stage).addEventListener('click', () => showPhoto(stage));
      el('lightbox-' + stage).addEventListener('click', () => showPhoto(stage));
    }
    el('photo-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => el('full-image').removeAttribute('src'));
    setMode(sliderAllowed);
  } else {
    el('gallery-kicker').textContent = 'Motorcycle service'; el('comparison-title').textContent = 'Motorcycle & sport bike care';
    el('comparison-help').textContent = 'Before-and-after photos have not yet been added for this service.';
    slider.hidden = true; grid.hidden = true; el('comparison-modes').hidden = true; el('gallery-tools').hidden = true;
    el('motorcycle-gallery-notice').hidden = false;
  }
  el('related-services').replaceChildren(...Object.entries(services).filter(([id, item]) => id !== serviceId && Boolean(item.motorcycle) === Boolean(service.motorcycle)).map(([id, item]) => {
    const a = document.createElement('a'); a.className = 'related-link'; a.href = '/gallery.html?service=' + encodeURIComponent(id);
    a.textContent = item.name; const arrow = document.createElement('span'); arrow.textContent = '↗'; arrow.setAttribute('aria-hidden', 'true'); a.append(arrow); return a;
  }));
  el('service-content').hidden = false;
  fetch('/api/catalog', { headers: { Accept: 'application/json' } }).then(r => r.ok ? r.json() : null).then(catalog => {
    const C = window.TariQBooking; if (!C.validateCatalog(catalog)) return;
    const rate = catalog.services.find(s => s.id === serviceId); if (!rate) return;
    el('gallery-start').textContent = C.money(C.startingPrice(rate)); el('gallery-price').hidden = false;
  }).catch(() => {/* Gallery remains available when pricing is offline. */ });
} else {
  el('service-title').textContent = 'Service gallery unavailable';
  el('breadcrumb-current').textContent = 'Unavailable';
  el('service-error').textContent = 'Choose a service from the services section to view its gallery.';
  el('service-error').hidden = false;
}
