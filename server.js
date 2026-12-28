/**
 * @file Express entry point: public APIs, staff routes, server-side validation, security headers and static assets.
 */

// Import required packages
const express = require('express');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config();

const pool = require('./src/config/database');
const { createBooking } = require('./src/booking');
const securityHeaders = require('./src/security');

// Initialize Express
const app = express();

// Set the server port
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(securityHeaders(app.get('env')));

// Parse incoming JSON and form data
// Limit incoming JSON before processing API requests.
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true }));

// First API endpoint: Health check
/**
 * Report backend health without accessing PostgreSQL.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {void}
 */
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'TariQ CarWash backend is running!',
    timestamp: new Date().toISOString()
  });
});


// Second API endpoint: Database health check
/**
 * Check PostgreSQL connectivity and return generic failure details if unavailable.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
app.get('/api/db-health', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT current_database() AS database, NOW() AS server_time'
    );

    res.status(200).json({
      success: true,
      message: 'PostgreSQL connection successful!',
      database: result.rows[0].database,
      serverTime: result.rows[0].server_time,
    });
  } catch (error) {
    console.error('Database connection failed:', error.message);

    res.status(500).json({
      success: false,
      message: 'Database connection failed.',
    });
  }
});

// Third API endpoint: Create and save a validated booking request.
const loadRates = require('./src/rates');
/** Return public business identity, contact and scheduling settings without secrets. */
app.get('/api/business', async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await require('./src/business').getProfile());
});
/**
 * Expose current vehicle, service and package rates loaded from the database.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
app.get('/api/catalog', async (req, res) => res.json(await loadRates()));

/**
 * Validate input and request key, calculate authoritative price, save a pending booking or return a matching idempotent replay.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @returns {Promise<void>}
 */
app.post('/api/bookings', async (req, res) => {
  const key = req.get('Idempotency-Key');
  if (!key || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) {
    return res.status(400).json({ success: false, message: 'Missing or invalid booking request key. Reload and retry.' });
  }
  const pricing = await loadRates();
  let booking;

  // Validate and calculate the booking details from request body.
  try {
    booking = createBooking(req.body, new Date(), pricing);
    booking.paymentPreference = req.body.paymentPreference == null ? null : req.body.paymentPreference;
    if (booking.paymentPreference !== null && !['deposit','full'].includes(booking.paymentPreference)) { const e = Error('Choose deposit or full payment.'); e.status=400; throw e; }
  } catch (error) {
    return res.status(error.status || 400).json({
      success: false,
      message: error.message,
    });
  }

  // Save the validated booking request to PostgreSQL.
  try {
    const result = await pool.query(
      `INSERT INTO booking_requests
        (customer_name, phone, vehicle_id, package_id, service_ids,
         estimated_total, requested_date, preferred_time, notes, request_key,
         whatsapp_updates_opt_in,payment_preference,deposit_percent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,$12,$13)
       ON CONFLICT (request_key) DO NOTHING
       RETURNING id`,
      [
        booking.name,
        booking.phone,
        booking.vehicleId,
        booking.packageId,
        booking.serviceIds,
        booking.total,
        booking.date,
        booking.time,
        booking.notes,
        key,
        booking.whatsappUpdatesOptIn, booking.paymentPreference, pricing.business.depositPercent,
      ]
    );

    // Confirm successfull creation and return the booking summary.
    let id = result.rows[0]?.id;
    if (!id) {
      const existing = await pool.query(
        `SELECT id,estimated_total FROM booking_requests WHERE request_key=$1 AND customer_name=$2
         AND phone=$3 AND vehicle_id=$4 AND package_id IS NOT DISTINCT FROM $5
         AND service_ids=$6 AND requested_date=$7
         AND preferred_time IS NOT DISTINCT FROM $8 AND notes=$9 AND whatsapp_updates_opt_in=$10 AND payment_preference IS NOT DISTINCT FROM $11`,
        [key, booking.name, booking.phone, booking.vehicleId, booking.packageId,
          booking.serviceIds, booking.date, booking.time, booking.notes,
          booking.whatsappUpdatesOptIn, booking.paymentPreference]);
      id = existing.rows[0]?.id;
      if (id) booking.total = existing.rows[0].estimated_total;
      if (!id) return res.status(409).json({ success: false, message: 'This request key was already used for different details.' });
    }
    res.status(result.rowCount ? 201 : 200).json({
      success: true,
      bookingId: id,
      booking: {
        vehicle: booking.vehicleLabel,
        package: booking.packageLabel,
        services: booking.serviceLabels,
        estimatedTotal: booking.total,
        date: booking.date,
        time: booking.time,
      },
    });
  } catch (error) {

    // Log the database error and return a generic client-facing response.
    console.error('Unable to save booking request:', error.message);
    res.status(500).json({
      success: false,
      message: 'We could not save your booking request. Please try again.',
    });
  }
});


app.use('/api/admin', require('./src/admin'));
app.use('/api/payments', require('./src/payments').router);

/**
 * Convert invalid request bodies and unexpected API failures into generic JSON responses.
 * @param {Error} err - Incoming middleware error.
 * @param {import("express").Request} req - Incoming HTTP request.
 * @param {import("express").Response} res - Outgoing HTTP response.
 * @param {import("express").NextFunction} next - Continue middleware execution.
 * @returns {void}
 */
app.use('/api', (err, req, res, next) => {
  const status = err.status === 413 ? 413 : err.status === 400 ? 400 : 500;
  res.status(status).json({ success: false, message: status === 500 ? 'Service unavailable.' : 'Invalid request body.' });
});

// Serve existing frontend files
// Serve only public assets; never expose database credentials or server modules.
app.use(express.static(path.join(__dirname, 'public')));

// Start the server
// Export the server for integration tests; bind the port only when run directly.
module.exports = app;
if (require.main === module) app.listen(PORT, () => {
  console.log(`TariQ CarWash server running at http://localhost:${PORT}`);
});
