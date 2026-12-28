const test = require('node:test');
const assert = require('node:assert/strict');
const securityHeaders = require('../src/security');

function getHeaders(environment) {
  const headers = new Map();
  let completed = false;
  securityHeaders(environment)({headers:{},url:'/'}, {
    setHeader(name,value){ headers.set(name.toLowerCase(),value); },
    getHeader(name){ return headers.get(name.toLowerCase()); },
    removeHeader(name){ headers.delete(name.toLowerCase()); },
  }, error => { assert.ifError(error); completed = true; });
  assert.equal(completed,true);
  return headers;
}

test('development accepts HTTP assets on the LAN while keeping the other Helmet protections', () => {
  const dev = getHeaders('development');
  const production = getHeaders('production');
  assert.doesNotMatch(dev.get('content-security-policy'), /upgrade-insecure-requests/);
  assert.match(production.get('content-security-policy'), /upgrade-insecure-requests/);
  assert.equal(dev.get('content-security-policy'),production.get('content-security-policy').replace(/;upgrade-insecure-requests$/,''));
  for (const [name,value] of production) {
    if (name !== 'content-security-policy') assert.equal(dev.get(name),value,name);
  }
  assert.match(getHeaders('staging').get('content-security-policy'), /upgrade-insecure-requests/);
});
