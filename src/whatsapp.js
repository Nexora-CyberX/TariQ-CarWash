function configuration() {
  const required = [
    'WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_GRAPH_API_VERSION',
    'WHATSAPP_COMPLETION_TEMPLATE',
  ];
  const missing = required.filter(name => !process.env[name]);
  if (missing.length) {
    throw new Error('WhatsApp Cloud API is not configured. Missing: ' + missing.join(', ') + '.');
  }

  if (!/^v\d+\.\d+$/.test(process.env.WHATSAPP_GRAPH_API_VERSION) ||
    !/^\d+$/.test(process.env.WHATSAPP_PHONE_NUMBER_ID) ||
    !/^[a-z0-9_]+$/.test(process.env.WHATSAPP_COMPLETION_TEMPLATE)) {
    throw new Error('WhatsApp Cloud API settings have an invalid format.');
  }

  return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
    apiVersion: process.env.WHATSAPP_GRAPH_API_VERSION,
    template: process.env.WHATSAPP_COMPLETION_TEMPLATE,
    language: process.env.WHATSAPP_COMPLETION_LANGUAGE || 'en',
  };
}

async function sendCompletionNotification({ bookingId, customerName, phone }) {
  const config = configuration();
  const response = await fetch(
    'https://graph.facebook.com/' + config.apiVersion + '/' + config.phoneNumberId + '/messages',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.accessToken,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'template',
        template: {
          name: config.template,
          language: { code: config.language },
          components: [{
            type: 'body',
            parameters: [
              { type: 'text', text: customerName },
              { type: 'text', text: String(bookingId) },
            ],
          }],
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error('WhatsApp Cloud API returned HTTP ' + response.status + '. Check the API settings and approved template.');
  }
  const result = await response.json();
  const messageId = result?.messages?.[0]?.id;
  if (typeof messageId !== 'string' || !messageId) {
    throw new Error('WhatsApp Cloud API did not accept the completion message.');
  }
  return messageId;
}

module.exports = { sendCompletionNotification };
