import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3000'),
  nodeEnv: process.env.NODE_ENV || 'development',
  evalMode: process.env.EVAL_MODE === 'true',

  db: {
    url: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dellivery_ndr',
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },

  tms: {
    baseUrl: process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net',
    apiKey: process.env.TMS_API_KEY || '',
    rateLimit: 25, // stay under 30/min
    maxRetries: 3,
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  },

  gnani: {
    apiKey: process.env.GNANI_API_KEY || '',
    baseUrl: process.env.GNANI_BASE_URL || 'https://api.vachana.ai',
    ttsEndpoint: process.env.GNANI_TTS_ENDPOINT || 'https://api.vachana.ai/api/v1/tts/sse',
    sttEndpoint: process.env.GNANI_STT_ENDPOINT || 'wss://api.vachana.ai/stt/v3/stream',
  },

  whatsapp: {
    provider: process.env.WHATSAPP_PROVIDER || 'META',
    phoneNumberId: process.env.META_PHONE_NUMBER_ID || '',
    accountId: process.env.META_ACCOUNT_ID || '',
    phoneNumber: process.env.META_PHONE_NUMBER || '',
    token: process.env.META_WHATSAPP_TOKEN || '',
    webhookVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN || 'dellivery_ndr_webhook_2024',
  },

  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    phoneNumber: process.env.TWILIO_PHONE_NUMBER || '',
  },

  publicUrl: process.env.PUBLIC_URL || 'http://localhost:3000',
};
