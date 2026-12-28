/**
 * @file Helmet security configuration; allow development HTTP asset loading while retaining production safeguards.
 */
const helmet = require('helmet');

// A phone on the development Wi-Fi uses HTTP, not the browser's trusted
// localhost origin. Do not rewrite its stylesheet, script and API URLs to
// an HTTPS server that does not exist. Preserve all other Helmet defaults.
/**
 * Create Helmet middleware for the Express environment with production HTTPS upgrade enabled.
 * @param {string} environment - Express environment name.
 * @returns {Function}
 */
module.exports = function securityHeaders(environment) {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': environment === 'development' ? null : [],
      },
    },
  });
};
