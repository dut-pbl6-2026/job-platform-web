/** Cc recipients are typed as a comma/semicolon separated list; the API takes a list of bare addresses. */
export const MAX_CC_RECIPIENTS = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type CcParse = { addresses: string[]; invalid?: string; tooMany?: boolean };

export function isValidEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

export function parseCc(raw: string): CcParse {
  const parts = raw
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const addresses: string[] = [];
  for (const part of parts) {
    if (!EMAIL.test(part)) return { addresses: [], invalid: part };
    if (!addresses.some((address) => address.toLowerCase() === part.toLowerCase())) addresses.push(part);
  }
  if (addresses.length > MAX_CC_RECIPIENTS) return { addresses: [], tooMany: true };
  return { addresses };
}
