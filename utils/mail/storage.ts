import { cookies } from "next/headers";
import type { MailConnectionPublic, MailConnectionRecord } from "@/types/mail";
import { decryptString, encryptString } from "@/utils/mail/crypto";

export const MAIL_VAULT_COOKIE = "kite_mail_vault_v1";
export const MAIL_OAUTH_STATE_COOKIE = "kite_mail_oauth_state_v1";

/**
 * Reads all connected mail accounts from the AES-256-GCM encrypted HttpOnly cookie vault.
 * Tokens never touch client-side JS or localStorage.
 */
export function loadMailConnectionsFromCookies(): MailConnectionRecord[] {
  try {
    const store = cookies();
    const raw = store.get(MAIL_VAULT_COOKIE)?.value;
    if (!raw) return [];
    const decrypted = decryptString(raw);
    if (!decrypted) return [];
    const parsed = JSON.parse(decrypted);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is MailConnectionRecord =>
        Boolean(c && c.id && c.provider && c.email && c.accessToken)
    );
  } catch {
    return [];
  }
}

export function serializeMailVaultCookie(
  connections: MailConnectionRecord[]
): string {
  return encryptString(JSON.stringify(connections));
}

export function getMailVaultCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 60, // 60 days
  };
}

export function toPublicConnection(
  rec: MailConnectionRecord
): MailConnectionPublic {
  return {
    id: rec.id,
    provider: rec.provider,
    email: rec.email,
    displayName: rec.displayName,
    connectedAt: rec.connectedAt,
    lastSyncedAt: rec.lastSyncedAt,
    labelFilter: rec.labelFilter,
    active: rec.active,
  };
}

export function upsertConnectionInList(
  list: MailConnectionRecord[],
  incoming: MailConnectionRecord
): MailConnectionRecord[] {
  const idx = list.findIndex(
    (c) =>
      c.provider === incoming.provider &&
      c.email.toLowerCase() === incoming.email.toLowerCase()
  );
  if (idx !== -1) {
    const next = [...list];
    next[idx] = {
      ...next[idx],
      ...incoming,
      refreshToken: incoming.refreshToken || next[idx].refreshToken,
    };
    return next;
  }
  return [...list, incoming];
}

export function removeConnectionFromList(
  list: MailConnectionRecord[],
  connectionId: string
): MailConnectionRecord[] {
  return list.filter((c) => c.id !== connectionId);
}
