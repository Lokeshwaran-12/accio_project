import axios from 'axios';
import WebSocket from 'ws';
import { config } from '../config';

type LangCode = 'en-IN' | 'hi-IN' | 'ta-IN';

function getLangCode(lang: string): LangCode {
  if (lang === 'ta') return 'ta-IN';
  if (lang === 'hi' || lang === 'hinglish') return 'hi-IN';
  return 'en-IN';
}

// ── Voice selection by language ────────────────────────────────────────────
function getVoiceName(langCode: LangCode): string {
  if (langCode === 'ta-IN') return 'Chitra';   // Tamil female
  if (langCode === 'hi-IN') return 'Chitra';   // Hindi female
  return 'Chitra';                              // Default
}

// ── Text-to-Speech using correct Gnani/Vachana inference endpoint ──────────
export async function textToSpeech(text: string, language: string): Promise<Buffer> {
  const langCode = getLangCode(language);
  const voice = getVoiceName(langCode);

  const res = await axios.post(
    `${config.gnani.baseUrl}/api/v1/tts/inference`,
    {
      text,
      model: 'timbre-v2.5',
      voice,
      audio_config: {
        encoding: 'linear_pcm',
        container: 'wav',
        num_channels: 1,
        sample_rate: 48000,
        sample_width: 2,
      },
    },
    {
      headers: {
        'X-API-Key-ID': config.gnani.apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'DelliveryNDRAgent/1.0',
      },
      responseType: 'arraybuffer',
      timeout: 15000,
    }
  );

  const buffer = Buffer.from(res.data);
  if (buffer.slice(0, 4).toString() !== 'RIFF') {
    throw new Error(`[Gnani TTS] Unexpected response format, size=${buffer.length}`);
  }

  console.log(`[Gnani TTS] Synthesized ${buffer.length} bytes for "${text.slice(0, 30)}..."`);
  return buffer;
}

// ── Speech-to-Text (WebSocket streaming) ──────────────────────────────────
export function createSTTStream(language: string): WebSocket {
  const langCode = getLangCode(language);
  const url = `${config.gnani.sttEndpoint}?language=${langCode}`;

  const ws = new WebSocket(url, {
    headers: {
      'X-API-Key-ID': config.gnani.apiKey,
      'User-Agent': 'DelliveryNDRAgent/1.0',
    },
  });

  ws.on('open', () => console.log('[Gnani STT] WebSocket connected'));
  ws.on('error', (err) => console.error('[Gnani STT] Error:', err.message));

  return ws;
}

// ── Transcribe audio buffer via STT WebSocket ──────────────────────────────
export function transcribeAudio(audioBuffer: Buffer, language: string): Promise<string> {
  return new Promise((resolve) => {
    const ws = createSTTStream(language);
    const transcripts: string[] = [];

    ws.on('open', () => {
      ws.send(audioBuffer);
      ws.send(JSON.stringify({ eof: true }));
    });

    ws.on('message', (data: WebSocket.Data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.transcript) transcripts.push(msg.transcript);
        if (msg.final) {
          ws.close();
          resolve(transcripts.join(' '));
        }
      } catch {}
    });

    ws.on('error', (err) => {
      console.error('[Gnani STT] Error:', err.message);
      resolve(transcripts.join(' '));
    });

    ws.on('close', () => resolve(transcripts.join(' ')));

    setTimeout(() => {
      ws.close();
      resolve(transcripts.join(' ') || '');
    }, 15000);
  });
}

// ── Voice scripts for NDR outreach calls ──────────────────────────────────
export function getVoiceScript(ndrReason: string, language: string): string {
  const scripts: Record<string, Record<string, string>> = {
    unreachable: {
      'en-IN': "Hello! This is a delivery notification. We tried to deliver your package but could not reach you. Please press 1 to reschedule your delivery or press 2 to call back our agent.",
      'hi-IN': "नमस्ते! यह डिलीवरी नोटिफिकेशन है। हमने आपका पैकेज डिलीवर करने की कोशिश की लेकिन आप तक नहीं पहुंच पाए। डिलीवरी रिशेड्यूल करने के लिए 1 दबाएं।",
      'ta-IN': "வணக்கம்! இது டெலிவரி அறிவிப்பு. உங்கள் பேக்கேஜ் டெலிவரி செய்ய முயற்சித்தோம். மீண்டும் திட்டமிட 1 அழுத்துங்கள்.",
    },
    wrong_address: {
      'en-IN': "Hello! We could not complete your delivery due to an address issue. Please press 1 to update your address.",
      'hi-IN': "नमस्ते! पते की समस्या के कारण डिलीवरी पूरी नहीं हो पाई। पता अपडेट करने के लिए 1 दबाएं।",
      'ta-IN': "வணக்கம்! முகவரி சிக்கல் காரணமாக டெலிவரி முடிக்க முடியவில்லை. முகவரியை புதுப்பிக்க 1 அழுத்துங்கள்.",
    },
    refused: {
      'en-IN': "Hello! We noticed your delivery was refused. We want to help resolve this. Please press 1 to speak with our agent.",
      'hi-IN': "नमस्ते! हमने देखा कि डिलीवरी अस्वीकार की गई। हम मदद करना चाहते हैं। एजेंट से बात करने के लिए 1 दबाएं।",
      'ta-IN': "வணக்கம்! டெலிவரி மறுக்கப்பட்டது. உதவி செய்ய விரும்புகிறோம். ஏஜென்டிடம் பேச 1 அழுத்துங்கள்.",
    },
  };

  const langCode = getLangCode(language);
  const reasonKey = ndrReason.toLowerCase().replace(/\s+/g, '_');
  return scripts[reasonKey]?.[langCode] || scripts['unreachable'][langCode] || scripts['unreachable']['en-IN'];
}
