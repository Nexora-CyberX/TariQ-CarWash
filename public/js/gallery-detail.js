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
};

const serviceId = new URLSearchParams(window.location.search).get('service');
const service = Object.prototype.hasOwnProperty.call(services, serviceId)
  ? services[serviceId]
  : null;
const title = document.getElementById('service-title');
const error = document.getElementById('service-error');
const content = document.getElementById('service-content');
const breadcrumb = document.getElementById('breadcrumb-current');

if (service) {
  document.title = service.name + ' Gallery | TariQ CarWash';
  title.textContent = service.name + ' Gallery';
  breadcrumb.textContent = service.name;
  document.getElementById('service-description').textContent = service.description;
  for (const stage of ['before', 'after']) {
    const image = document.getElementById(stage + '-image');
    image.src = service[stage];
    image.alt = service[stage + 'Alt'];
  }
  content.hidden = false;
} else {
  title.textContent = 'Service gallery unavailable';
  breadcrumb.textContent = 'Unavailable';
  error.textContent = 'Choose a service from the services section to view its gallery.';
  error.hidden = false;
}
