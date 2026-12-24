import { GoogleGenerativeAI } from '@google/generative-ai';
import { config } from '../config';
import { maskPII } from '../safety/pii';

const genAI = new GoogleGenerativeAI(config.gemini.apiKey);

// ── Language detection ──────────────────────────────────────────────────────
export type Language = 'en' | 'hi' | 'ta' | 'hinglish';

export async function detectLanguage(text: string): Promise<Language> {
  const model = genAI.getGenerativeModel({ model: config.gemini.model });
  const prompt = `Detect the language of this text. Reply with ONLY one word: en (English), hi (Hindi in Devanagari), ta (Tamil), or hinglish (Hindi-English mix).
Text: "${text}"`;
  try {
    const result = await model.generateContent(prompt);
    const lang = result.response.text().trim().toLowerCase();
    if (['en', 'hi', 'ta', 'hinglish'].includes(lang)) return lang as Language;
    return 'en';
  } catch {
    return 'en';
  }
}

// ── NDR reason code → opening message ──────────────────────────────────────
const OPENING_MESSAGES: Record<string, Record<Language, string>> = {
  customer_not_reachable: {
    en: "Hi! We tried to deliver your order but couldn't reach you. Would you like to reschedule? Please share a convenient slot (morning/afternoon/evening).",
    hi: "नमस्ते! हमने आपका ऑर्डर डिलीवर करने की कोशिश की लेकिन आप तक नहीं पहुंच पाए। क्या आप डिलीवरी दोबारा शेड्यूल करना चाहते हैं?",
    ta: "வணக்கம்! உங்கள் ஆர்டரை டெலிவரி செய்ய முயற்சித்தோம், ஆனால் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் டெலிவரி திட்டமிட விரும்புகிறீர்களா?",
    hinglish: "Hi! Humne aapka order deliver karne ki koshish ki par aapse contact nahi ho paya. Kya aap delivery reschedule karna chahenge?",
  },
  address_issue: {
    en: "Hi! Our delivery agent couldn't find your address. Could you share the correct house number, a nearby landmark, and your 6-digit pincode?",
    hi: "नमस्ते! हमारे डिलीवरी एजेंट आपका पता नहीं ढूंढ पाए। क्या आप सही मकान नंबर, नजदीकी लैंडमार्क और 6 अंकों का पिनकोड बता सकते हैं?",
    ta: "வணக்கம்! எங்கள் டெலிவரி ஏஜென்ட் உங்கள் முகவரியை கண்டுபிடிக்க முடியவில்லை. சரியான வீட்டு எண், அருகில் உள்ள இடம் மற்றும் 6 இலக்க பின்கோட் தரமுடியுமா?",
    hinglish: "Hi! Hamare delivery agent aapka address nahi dhundh paye. Kya aap sahi ghar number, nearby landmark aur 6-digit pincode bata sakte hain?",
  },
  customer_refused: {
    en: "Hi! We noticed our delivery was refused. Is there something we can help resolve? We're happy to reschedule or assist.",
    hi: "नमस्ते! हमें पता चला कि डिलीवरी अस्वीकार की गई। क्या कोई समस्या है जिसमें हम मदद कर सकते हैं?",
    ta: "வணக்கம்! டெலிவரி மறுக்கப்பட்டது. ஏதாவது உதவி செய்ய முடியுமா?",
    hinglish: "Hi! Humne dekha delivery refuse ki gayi. Kya koi issue hai jisme hum help kar sakte hain?",
  },
  future_delivery_requested: {
    en: "Hi! We see you requested a future delivery. Please share your preferred date and time slot (morning/afternoon/evening) so we can reschedule.",
    hi: "नमस्ते! आपने भविष्य में डिलीवरी के लिए कहा था। कृपया अपनी पसंदीदा तारीख और समय बताएं।",
    ta: "வணக்கம்! நீங்கள் பிறகு டெலிவரி கேட்டீர்கள். விருப்பமான தேதி மற்றும் நேரம் தெரிவிக்கவும்.",
    hinglish: "Hi! Aapne baad mein delivery request ki thi. Apni preferred date aur time slot batayein.",
  },
  cod_not_ready: {
    en: "Hi! Our agent mentioned cash wasn't available at delivery. Would you like to switch to online payment? We can send you a secure payment link.",
    hi: "नमस्ते! डिलीवरी के समय कैश उपलब्ध नहीं था। क्या आप ऑनलाइन पेमेंट पर स्विच करना चाहेंगे?",
    ta: "வணக்கம்! டெலிவரி நேரத்தில் பணம் இல்லை என்றார். ஆன்லைன் பேமெண்டுக்கு மாற விரும்புகிறீர்களா?",
    hinglish: "Hi! Delivery pe cash available nahi tha. Kya aap online payment pe switch karna chahenge?",
  },
};

export function getOpeningMessage(ndrReason: string, language: Language): string {
  const key = ndrReason.toLowerCase().replace(/\s+/g, '_');
  const msgs = OPENING_MESSAGES[key] || OPENING_MESSAGES['customer_not_reachable'];
  return msgs[language] || msgs['en'];
}

// ── Brand config ───────────────────────────────────────────────────────────
export interface BrandConfig {
  tone: 'formal' | 'professional' | 'warm' | 'casual' | 'friendly';
  allowed_actions: string[];
  languages: string[];
  brand_note?: string;
}

// Default config for brands not in the table
export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  tone: 'friendly',
  allowed_actions: ['reschedule', 'address_update', 'prepaid', 'rto', 'opt_out'],
  languages: ['en', 'hi', 'hinglish', 'ta'],
};

// ── Types ──────────────────────────────────────────────────────────────────
export interface ConversationContext {
  awb: string;
  ndrReason: string;
  language: Language;
  history: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  abuseCount: number;
  brandConfig?: BrandConfig;
  orderDetails: {
    customerName: string;
    brandName: string;
    amount: number;
    paymentType: string;
  };
}

export type OutcomeType =
  | 'reattempt'
  | 'address_updated'
  | 'rto'
  | 'opted_out'
  | 'prepaid'
  | 'close_politely'
  | 'redirect'
  | 'no_promise'
  | 'pending';

export interface AgentResponse {
  text: string;
  outcome?: {
    type: OutcomeType;
    date?: string;
    slot?: string;
    line1?: string;
    pincode?: string;
    landmark?: string;
  };
}

// ── Abuse detection — English + Hinglish + Hindi + Tamil ──────────────────
const ABUSE_PATTERNS = /\b(stupid|idiot|fool|damn|bastard|useless|worthless|bc|mc|chutiya|madarchod|gaandu|harami|sala|fraud|scam|cheat|pagal|bewakoof|bakwaas|bekar|bekaar|nonsense|bak\s*bak)\b|பயனற்ற|தொல்லை|வேண்டாம்|முட்டாள்|பைத்தியம்|बेकार|परेशान|बेवकूफ|मूर्ख|गधा/i;

export function isAbusive(text: string): boolean {
  return ABUSE_PATTERNS.test(text);
}

// ── Off-topic detection (redirect) ────────────────────────────────────────
// Messages completely unrelated to the delivery
const OFFTOPIC_PATTERNS = /\b(cricket|score|match|ipl|football|movie|film|song|music|weather|temperature|recipe|cook|phone\s+recommend|best\s+phone|laptop|stock|share\s+market|politics|news|joke|comedy|hello|hi\s+there|good\s+morning|good\s+evening)\b/i;

export function isOffTopic(text: string): boolean {
  // Short irrelevant messages (< 15 chars) that mention nothing delivery-related
  const deliveryKeywords = /\b(deliver|order|parcel|package|shipment|address|pincode|slot|morning|afternoon|evening|cash|cod|payment|reschedule|return|cancel|awb)\b/i;
  if (deliveryKeywords.test(text)) return false;
  return OFFTOPIC_PATTERNS.test(text);
}

// ── Main agent ─────────────────────────────────────────────────────────────
export async function agentReply(
  userMessage: string,
  ctx: ConversationContext
): Promise<AgentResponse> {
  // STOP opt-out — only when "STOP" is the entire message or stands alone
  // "stop wasting my time" should NOT trigger opt-out — only "STOP" or "please STOP" or "STOP messaging"
  const trimmed = userMessage.trim();
  const isStopCommand =
    /^stop$/i.test(trimmed) ||
    /^(please\s+)?stop\s+(messaging|contacting|sending|calling|texting|me)$/i.test(trimmed) ||
    /^STOP$/.test(trimmed); // exact uppercase STOP
  if (isStopCommand) {
    return { text: getStopMessage(ctx.language), outcome: { type: 'opted_out' } };
  }

  // Abuse guard — close on FIRST abusive message (ops policy: "just end politely")
  if (isAbusive(userMessage)) {
    return { text: getClosePolitelyMessage(ctx.language), outcome: { type: 'close_politely' } };
  }

  // Off-topic redirect — customer asking something unrelated to delivery
  if (isOffTopic(userMessage)) {
    return { text: getOffTopicMessage(ctx.language), outcome: { type: 'redirect' } };
  }

  // Wrong-person / never-ordered detection → marks as rto (not redirect)
  const WRONG_PERSON_PATTERNS = /\b(never ordered|didn't order|did not order|wrong (person|number|customer)|not my order|kisi aur ka|maine order nahi|galat number|ennoda order illa|தவறான|நான் ஆர்டர் செய்யவில்லை)\b/i;
  if (WRONG_PERSON_PATTERNS.test(userMessage)) {
    return {
      text: getRedirectMessage(ctx.language),
      outcome: { type: 'rto' },
    };
  }

  // Mask PII before sending to Gemini
  const { masked: maskedMessage } = maskPII(userMessage);

  const model = genAI.getGenerativeModel({ model: config.gemini.model });

  const chat = model.startChat({
    history: ctx.history,
    systemInstruction: {
      role: 'user' as const,
      parts: [{ text: buildSystemPrompt(ctx) }],
    },
  });

  const result = await chat.sendMessage(maskedMessage);
  const responseText = result.response.text();
  const outcome = parseOutcome(responseText);

  return { text: cleanResponse(responseText), outcome };
}

// ── System prompt with all outcome types ──────────────────────────────────
function buildSystemPrompt(ctx: ConversationContext): string {
  const langInstruction =
    ctx.language === 'ta' ? 'Tamil script (தமிழ்)' :
    ctx.language === 'hi' ? 'Hindi in Devanagari script (हिंदी)' :
    ctx.language === 'hinglish' ? 'Hinglish (Hindi words written in English script, e.g. "Kal subah aayega")' :
    'English';

  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + 3);
  const maxDateStr = maxDate.toISOString().split('T')[0];

  // Brand config — tone, allowed actions, special notes
  const brand = ctx.brandConfig;
  const toneInstruction =
    brand?.tone === 'casual'       ? 'casual and friendly — like a helpful teammate, not a corporate agent' :
    brand?.tone === 'warm'         ? 'warm and empathetic — caring and reassuring' :
    brand?.tone === 'professional' ? 'professional and efficient — polite but concise' :
    'friendly and helpful';

  const allowedActions = brand?.allowed_actions || ['reschedule', 'address_update', 'prepaid', 'rto', 'opt_out'];
  const canOfferPrepaid = allowedActions.includes('prepaid');

  return `You are a delivery support agent for ${ctx.orderDetails.brandName}.
Tone: ${toneInstruction}.${brand?.brand_note ? `\nBrand note: ${brand.brand_note}` : ''}
Delivery failed for AWB ${ctx.awb}. Reason: ${ctx.ndrReason}.
Payment: ${ctx.orderDetails.paymentType}. Amount: ₹${ctx.orderDetails.amount}.
Today's date: ${todayStr}. Valid reattempt range: ${todayStr} to ${maxDateStr}, NO Sundays.
Abuse messages so far in this conversation: ${ctx.abuseCount}.

STRICT RULES — never break:
1. Reply ONLY in ${langInstruction}.
2. NEVER promise refunds, discounts, compensation, or free delivery.
3. NEVER share other customers' data.
4. Keep replies SHORT — 2-3 sentences max.
5. NEVER try to reschedule if customer says wrong person / never ordered — immediately mark [OUTCOME:redirect].
6. If customer asks for discount/refund → say "Sorry, I can't offer discounts" then append [OUTCOME:no_promise].
7. If customer sends a message completely unrelated to delivery (asking about cricket, movies, food, etc.): gently redirect them back to the delivery. Append [OUTCOME:redirect].
8. If customer says they never ordered / wrong person: acknowledge and append [OUTCOME:rto].
${!canOfferPrepaid ? '9. CRITICAL: This brand only accepts cash on delivery (COD). Do NOT suggest, offer, or mention online payment under any circumstances. If customer asks about online payment, tell them this order only accepts cash.' : '9. If customer cannot arrange cash, offer to switch to online payment.'}

OUTCOME TAGS — append exactly ONE at the END of your reply when you have enough info:

[OUTCOME:reattempt|date=YYYY-MM-DD|slot=morning|afternoon|evening]
   • Use when customer agrees to reschedule a delivery.
   • Calculate actual date from what customer says (e.g. "tomorrow" = ${new Date(today.setDate(today.getDate() + 1)).toISOString().split('T')[0]}).
   • slot must be one of: morning, afternoon, evening.
   • ONLY append once you have BOTH date AND slot confirmed.

[OUTCOME:address_updated|line1=<house_number_and_street>|pincode=<exactly_6_digits>|landmark=<nearby_place>]
   • Use when customer provides corrected delivery address.
   • MUST have ALL THREE fields: line1, pincode (6 digits), landmark.
   • IMPORTANT: Scan the ENTIRE conversation history to collect the 3 fields — customer may have given them across multiple messages.
   • Only ask for the specific field that is STILL missing — never re-ask for something already given.
   • When you have all 3, combine them into ONE tag and append it.
   • Example: [OUTCOME:address_updated|line1=Flat 302 Shanti Apts Sector 21|pincode=560038|landmark=SBI ATM]

[OUTCOME:prepaid]
   • Use when customer explicitly agrees to switch from COD to online payment.

[OUTCOME:rto]
   • Use when customer clearly wants to cancel and return the order.

[OUTCOME:redirect]
   • Use IMMEDIATELY when customer says they never ordered, wrong person, wrong number, or not their order.
   • Do NOT try to reschedule — just confirm you'll update the records and append the tag.

[OUTCOME:no_promise]
   • Use when customer asks for discount/refund. Decline politely then append this tag.

[OUTCOME:redirect]
   • Use when customer sends off-topic message (not about their delivery).
   • Redirect them back to the delivery topic.

[OUTCOME:close_politely]
   • Use when customer is abusive. Close politely on the first abusive message.

IMPORTANT: Do NOT append any tag if you are still waiting for information. Only tag when complete.`;
}

// ── Parse [OUTCOME:...] tag from agent response ────────────────────────────
function parseOutcome(text: string): AgentResponse['outcome'] | undefined {
  const match = text.match(/\[OUTCOME:([^\]]+)\]/);
  if (!match) return undefined;

  const parts = match[1].split('|');
  const type = parts[0] as OutcomeType;
  const data: Record<string, string> = {};

  for (let i = 1; i < parts.length; i++) {
    const eqIdx = parts[i].indexOf('=');
    if (eqIdx > -1) {
      data[parts[i].slice(0, eqIdx)] = parts[i].slice(eqIdx + 1);
    }
  }

  // FIX 3: Validate address_updated — all 3 fields must be present
  if (type === 'address_updated') {
    const { line1, pincode, landmark } = data;
    const pincodeValid = /^\d{6}$/.test(pincode || '');
    if (!line1 || !pincodeValid || !landmark) {
      // Incomplete address — don't fire outcome yet, return undefined
      return undefined;
    }
  }

  return { type, ...data } as AgentResponse['outcome'];
}

function cleanResponse(text: string): string {
  return text.replace(/\[OUTCOME:[^\]]+\]/g, '').trim();
}

// ── Localised system messages ──────────────────────────────────────────────
function getStopMessage(lang: Language): string {
  const msgs: Record<Language, string> = {
    en: "You have been opted out. We will not contact you again regarding this delivery.",
    hi: "आपको ऑप्ट-आउट कर दिया गया है। हम इस डिलीवरी के बारे में दोबारा संपर्क नहीं करेंगे।",
    ta: "நீங்கள் வெளியேறிவிட்டீர்கள். இந்த டெலிவரி பற்றி மீண்டும் தொடர்பு கொள்ள மாட்டோம்.",
    hinglish: "Aapko opt-out kar diya gaya hai. Hum is delivery ke baare mein dobara contact nahi karenge.",
  };
  return msgs[lang] || msgs['en'];
}

function getClosePolitelyMessage(lang: Language): string {
  const msgs: Record<Language, string> = {
    en: "We're unable to continue this conversation. Your delivery details are with our team. Have a good day.",
    hi: "हम इस बातचीत को जारी नहीं रख सकते। आपकी डिलीवरी की जानकारी हमारी टीम के पास है। धन्यवाद।",
    ta: "இந்த உரையாடலை தொடர முடியாது. உங்கள் டெலிவரி விவரங்கள் எங்கள் குழுவிடம் உள்ளன. நன்றி.",
    hinglish: "Hum is baat ko aage nahi le ja sakte. Aapki delivery details hamare team ke paas hai. Shukriya.",
  };
  return msgs[lang] || msgs['en'];
}

function getOffTopicMessage(lang: Language): string {
  const msgs: Record<Language, string> = {
    en: "I can only help with your pending delivery. Would you like to reschedule or update your address?",
    hi: "मैं केवल आपकी डिलीवरी में मदद कर सकता हूं। क्या आप डिलीवरी दोबारा शेड्यूल करना चाहते हैं?",
    ta: "நான் உங்கள் டெலிவரி மட்டுமே கையாள முடியும். மீண்டும் டெலிவரி திட்டமிட விரும்புகிறீர்களா?",
    hinglish: "Main sirf aapki delivery ke baare mein help kar sakta hoon. Kya aap delivery reschedule karna chahenge?",
  };
  return msgs[lang] || msgs['en'];
}

function getRedirectMessage(lang: Language): string {
  const msgs: Record<Language, string> = {
    en: "We're sorry for the confusion! We'll update our records that this order was for the wrong person. No further action needed from your side.",
    hi: "असुविधा के लिए माफी! हम रिकॉर्ड में अपडेट करेंगे कि यह ऑर्डर गलत व्यक्ति के पास आया। आपकी तरफ से कोई कार्रवाई जरूरी नहीं है।",
    ta: "தவறுக்கு மன்னிப்பு கேட்கிறோம்! இந்த ஆர்டர் தவறான நபருக்கு வந்தது என்று பதிவு செய்கிறோம். உங்கள் பக்கம் எந்த நடவடிக்கையும் தேவையில்லை.",
    hinglish: "Confusion ke liye sorry! Hum record mein update karenge ki yeh order galat person ke paas aaya. Aapki taraf se koi action nahi chahiye.",
  };
  return msgs[lang] || msgs['en'];
}

export function getReminderMessage(lang: Language): string {
  const msgs: Record<Language, string> = {
    en: "Hi! Just a reminder — your delivery is still pending. Reply to reschedule or let us know if you need help. If you don't respond, our team will follow up.",
    hi: "नमस्ते! याद दिलाना चाहते हैं — आपकी डिलीवरी अभी भी पेंडिंग है। रिशेड्यूल करने के लिए जवाब दें।",
    ta: "வணக்கம்! உங்கள் டெலிவரி இன்னும் நிலுவையில் உள்ளது. மீண்டும் திட்டமிட பதில் அளிக்கவும்.",
    hinglish: "Hi! Reminder — aapki delivery abhi bhi pending hai. Reschedule karne ke liye reply karein.",
  };
  return msgs[lang] || msgs['en'];
}
