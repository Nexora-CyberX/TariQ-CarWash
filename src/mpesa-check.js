/** @file Local sandbox authentication check; no payment requests and no credential logging. */
require('dotenv').config({ quiet: true });
const { checkSandboxAuthentication } = require('./mpesa');

checkSandboxAuthentication().then(() => {
  console.log('Daraja sandbox authentication successful. No payment request was sent.');
  console.log('Passkey and callback URL still need to be verified through an STK sandbox test.');
}).catch(error => {
  const messages = ['Set MPESA_ENV=sandbox and MPESA_ENABLE_LIVE=false before testing.', 'Configure MPESA_CONSUMER_KEY and MPESA_CONSUMER_SECRET in your private .env.', 'Daraja authentication failed.'];
  console.error(messages.includes(error.message) ? error.message : 'Unable to reach the Daraja sandbox. Check your internet connection and try again.');
  process.exitCode = 1;
});
