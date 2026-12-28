const test = require('node:test');
const assert = require('node:assert/strict');
const { sendCompletionNotification } = require('../src/whatsapp');

const configNames = [
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_GRAPH_API_VERSION',
  'WHATSAPP_COMPLETION_TEMPLATE',
  'WHATSAPP_COMPLETION_LANGUAGE',
];

function saveConfig() {
  return Object.fromEntries(configNames.map(name => [name, process.env[name]]));
}

function restoreConfig(config) {
  for (const [name, value] of Object.entries(config)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

function setConfig() {
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
  process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789';
  process.env.WHATSAPP_GRAPH_API_VERSION = 'v23.0';
  process.env.WHATSAPP_COMPLETION_TEMPLATE = 'tariq_booking_completed';
  process.env.WHATSAPP_COMPLETION_LANGUAGE = 'en';
}

test('requires WhatsApp Cloud API configuration', async () => {
  const saved = saveConfig();
  for (const name of configNames) delete process.env[name];
  try {
    await assert.rejects(sendCompletionNotification({
      bookingId: 1, customerName: 'Test Customer', phone: '254712345678'
    }), /WhatsApp Cloud API is not configured/);
  } finally {
    restoreConfig(saved);
  }
});

test('sends an approved completion template with the customer and booking parameters', async () => {
  const saved = saveConfig();
  const originalFetch = globalThis.fetch;
  let request;
  setConfig();
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ messages: [{ id: 'wamid.test' }] }) };
  };
  try {
    const messageId = await sendCompletionNotification({
      bookingId: 42, customerName: 'Test Customer', phone: '254712345678'
    });
    assert.equal(messageId, 'wamid.test');
    assert.equal(request.url, 'https://graph.facebook.com/v23.0/123456789/messages');
    assert.equal(request.options.headers.Authorization, 'Bearer test-token');
    assert.deepEqual(JSON.parse(request.options.body), {
      messaging_product: 'whatsapp',
      to: '254712345678',
      type: 'template',
      template: {
        name: 'tariq_booking_completed',
        language: { code: 'en' },
        components: [{
          type: 'body',
          parameters: [
            { type: 'text', text: 'Test Customer' },
            { type: 'text', text: '42' }
          ]
        }]
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
    restoreConfig(saved);
  }
});

test('reports WhatsApp API rejection without exposing credentials', async () => {
  const saved = saveConfig();
  const originalFetch = globalThis.fetch;
  setConfig();
  globalThis.fetch = async () => ({ ok: false, status: 400 });
  try {
    await assert.rejects(sendCompletionNotification({
      bookingId: 1, customerName: 'Test Customer', phone: '254712345678'
    }), error => {
      assert.match(error.message, /HTTP 400/);
      assert.doesNotMatch(error.message, /test-token/);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
    restoreConfig(saved);
  }
});
