import crypto from "crypto";

const ALGO = "aes-256-gcm";

function getEncryptionKey(): Buffer {
  const raw =
    process.env.MAIL_TOKEN_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "kite-local-dev-mail-encryption-key-change-in-prod";
  return crypto.createHash("sha256").update(raw).digest();
}

export function encryptString(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptString(payload: string): string | null {
  try {
    const parts = payload.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Automatically detects sensitive emails (2FA/OTP codes, password resets,
 * security login alerts) so they are NEVER forwarded to external LLM inference
 * servers unless the user explicitly inspects them in the UI.
 */
const SENSITIVE_SUBJECT_OR_SNIPPET_RE =
  /\b(verification code|security code|one[- ]time (?:password|passcode|code)|2fa|two[- ]factor|otp\b|reset your password|password reset|sign[- ]in code|login code|confirm your identity|magic link|recovery code|ssn|social security)\b/i;

export function isSensitiveEmail(
  subject: string,
  snippet: string,
  from?: string
): boolean {
  const combined = `${subject || ""} ${snippet || ""}`;
  if (SENSITIVE_SUBJECT_OR_SNIPPET_RE.test(combined)) {
    return true;
  }
  if (
    from &&
    /\b(no-?reply@accounts\.google\.com|account-security-noreply@accountprotection\.microsoft\.com)\b/i.test(
      from
    ) &&
    /\b(code|security alert|password|sign-in)\b/i.test(combined)
  ) {
    return true;
  }
  return false;
}

/**
 * Converts HTML email bodies into clean, readable plain text while stripping
 * scripts, styles, tracking pixels, and excessive whitespace.
 */
export function stripHtmlToPlainText(rawHtml: string): string {
  if (!rawHtml) return "";
  return rawHtml
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
