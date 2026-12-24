/**
 * PII masking — strips personal data before sending to any LLM.
 * Raw text is kept separately; masked version goes to Gemini.
 */

const PII_PATTERNS: Array<{ name: string; regex: RegExp; replacement: string }> = [
  { name: 'phone', regex: /(?:\+91[-\s]?)?[6-9]\d{9}/g, replacement: '[PHONE]' },
  { name: 'email', regex: /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, replacement: '[EMAIL]' },
  // Pincodes are NOT masked — they are geographic area codes, not personal data.
  // The agent needs the actual pincode to validate serviceability and update the TMS.
  { name: 'aadhaar', regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, replacement: '[AADHAAR]' },
  { name: 'pan', regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, replacement: '[PAN]' },
];

export function maskPII(text: string): { masked: string; hadPII: boolean } {
  let masked = text;
  let hadPII = false;

  for (const pattern of PII_PATTERNS) {
    if (pattern.regex.test(masked)) {
      hadPII = true;
      masked = masked.replace(pattern.regex, pattern.replacement);
    }
    pattern.regex.lastIndex = 0; // reset stateful regex
  }

  return { masked, hadPII };
}

export function maskName(name: string): string {
  if (!name) return '[CUSTOMER]';
  const parts = name.trim().split(' ');
  if (parts.length === 1) return parts[0][0] + '***';
  return parts[0] + ' ' + parts.slice(1).map(() => '***').join(' ');
}

// Mask address keeping only city/area
export function maskAddress(address: string): string {
  if (!address) return '[ADDRESS]';
  // Keep only last segment (city area), mask everything else
  const parts = address.split(',');
  if (parts.length <= 1) return '[ADDRESS]';
  return '[ADDRESS], ' + parts[parts.length - 1].trim();
}
