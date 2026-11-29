import type {
  MailConnectionRecord,
  MailMessageDetail,
  MailMessageSummary,
  MailProviderConfigStatus,
} from "@/types/mail";
import { isSensitiveEmail, stripHtmlToPlainText } from "@/utils/mail/crypto";

export function getMailProviderConfigStatus(): MailProviderConfigStatus {
  const gmailConfigured = Boolean(
    (process.env.GOOGLE_MAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) &&
      (process.env.GOOGLE_MAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)
  );
  return { gmailConfigured };
}

export function getGoogleOAuthCreds() {
  return {
    clientId: (
      process.env.GOOGLE_MAIL_CLIENT_ID ||
      process.env.GOOGLE_CLIENT_ID ||
      ""
    ).trim(),
    clientSecret: (
      process.env.GOOGLE_MAIL_CLIENT_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      ""
    ).trim(),
  };
}

export function buildGmailAuthorizeUrl(
  redirectUri: string,
  state: string
): string | null {
  const { clientId } = getGoogleOAuthCreds();
  if (!clientId) return null;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope:
      "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGmailOAuthCode(
  code: string,
  redirectUri: string
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
  displayName?: string;
}> {
  const { clientId, clientSecret } = getGoogleOAuthCreds();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ||
        tokenData.error ||
        "Google OAuth token exchange failed"
    );
  }

  const profileRes = await fetch(
    "https://www.googleapis.com/oauth2/v2/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    }
  );
  const profileData = await profileRes.json();
  if (!profileData?.email) {
    throw new Error("Could not read Gmail email address from Google profile");
  }

  return {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || "",
    expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
    email: profileData.email,
    displayName: profileData.name || undefined,
  };
}

export async function refreshAccessTokenIfNeeded(
  conn: MailConnectionRecord
): Promise<{ connection: MailConnectionRecord; refreshed: boolean }> {
  if (conn.expiresAt > Date.now() + 120_000) {
    return { connection: conn, refreshed: false };
  }
  if (!conn.refreshToken) {
    return { connection: conn, refreshed: false };
  }

  const { clientId, clientSecret } = getGoogleOAuthCreds();
  if (!clientId || !clientSecret) return { connection: conn, refreshed: false };
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (res.ok && data.access_token) {
    return {
      refreshed: true,
      connection: {
        ...conn,
        accessToken: data.access_token,
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      },
    };
  }
  return { connection: conn, refreshed: false };
}

function decodeBase64Url(str: string): string {
  try {
    const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function extractGmailBodyText(payload: GmailPart | undefined): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data).trim();
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return decodeBase64Url(part.body.data).trim();
      }
    }
    for (const part of payload.parts) {
      const nested = extractGmailBodyText(part);
      if (nested) return nested;
    }
  }
  if (payload.mimeType === "text/html" && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64Url(payload.body.data));
  }
  return "";
}

export async function fetchGmailMessages(
  conn: MailConnectionRecord,
  opts: {
    query?: string;
    daysBack?: number;
    unreadOnly?: boolean;
    maxResults?: number;
  }
): Promise<MailMessageSummary[]> {
  const queryParts: string[] = ["-in:spam", "-in:trash"];
  if (opts.daysBack && opts.daysBack > 0) {
    queryParts.push(`newer_than:${opts.daysBack}d`);
  }
  if (opts.unreadOnly) {
    queryParts.push("is:unread");
  }
  if (opts.query?.trim()) {
    queryParts.push(opts.query.trim());
  }

  const maxResults = Math.min(30, Math.max(1, opts.maxResults || 15));
  const listParams = new URLSearchParams({
    q: queryParts.join(" "),
    maxResults: String(maxResults),
  });

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${listParams.toString()}`,
    { headers: { Authorization: `Bearer ${conn.accessToken}` } }
  );
  if (!listRes.ok) return [];
  const listData = await listRes.json();
  const ids: Array<{ id: string; threadId?: string }> = listData.messages || [];
  if (ids.length === 0) return [];

  const detailed: Array<MailMessageSummary | null> = await Promise.all(
    ids
      .slice(0, maxResults)
      .map(async (item): Promise<MailMessageSummary | null> => {
        try {
          const msgRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
              item.id
            )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
            { headers: { Authorization: `Bearer ${conn.accessToken}` } }
          );
          if (!msgRes.ok) return null;
          const msg = await msgRes.json();
          const headers: Array<{ name: string; value: string }> =
            msg.payload?.headers || [];
          const getH = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())
              ?.value || "";
          const rawDate = getH("Date");
          const parsedDate = rawDate
            ? new Date(rawDate)
            : new Date(Number(msg.internalDate) || Date.now());
          const isoDate = Number.isNaN(parsedDate.getTime())
            ? new Date().toISOString()
            : parsedDate.toISOString();

          const labels: string[] = Array.isArray(msg.labelIds)
            ? msg.labelIds
            : [];
          return {
            id: msg.id as string,
            threadId: msg.threadId as string | undefined,
            provider: "gmail",
            accountEmail: conn.email,
            from: getH("From") || "Unknown sender",
            subject: getH("Subject") || "(No subject)",
            snippet: (msg.snippet || "").trim(),
            date: isoDate,
            isUnread: labels.includes("UNREAD"),
            labels,
          };
        } catch {
          return null;
        }
      })
  );

  return detailed.filter((m): m is MailMessageSummary => m !== null);
}

export async function fetchGmailMessageDetail(
  conn: MailConnectionRecord,
  messageId: string
): Promise<MailMessageDetail | null> {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      messageId
    )}?format=full`,
    { headers: { Authorization: `Bearer ${conn.accessToken}` } }
  );
  if (!res.ok) return null;
  const msg = await res.json();
  const headers: Array<{ name: string; value: string }> =
    msg.payload?.headers || [];
  const getH = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ||
    "";
  const rawDate = getH("Date");
  const parsedDate = rawDate
    ? new Date(rawDate)
    : new Date(Number(msg.internalDate) || Date.now());
  const isoDate = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();
  const labels: string[] = Array.isArray(msg.labelIds) ? msg.labelIds : [];
  const bodyText =
    extractGmailBodyText(msg.payload) || (msg.snippet || "").trim();

  return {
    id: msg.id,
    threadId: msg.threadId,
    provider: "gmail",
    accountEmail: conn.email,
    from: getH("From") || "Unknown sender",
    to: getH("To") || undefined,
    subject: getH("Subject") || "(No subject)",
    snippet: (msg.snippet || "").trim(),
    date: isoDate,
    isUnread: labels.includes("UNREAD"),
    labels,
    bodyText: bodyText.slice(0, 6000),
  };
}

export async function fetchAllConnectedMail(
  connections: MailConnectionRecord[],
  opts: {
    query?: string;
    daysBack?: number;
    unreadOnly?: boolean;
    maxPerAccount?: number;
    filterSensitive?: boolean;
  } = {}
): Promise<{
  messages: MailMessageSummary[];
  skippedSensitiveCount: number;
  updatedConnections: MailConnectionRecord[];
  anyRefreshed: boolean;
}> {
  const targetConns = connections.filter(
    (c) => c.active && c.provider === "gmail"
  );

  let anyRefreshed = false;
  const updatedConnections = [...connections];
  const allMessages: MailMessageSummary[] = [];

  await Promise.all(
    targetConns.map(async (conn) => {
      try {
        const { connection: freshConn, refreshed } =
          await refreshAccessTokenIfNeeded(conn);
        if (refreshed) {
          anyRefreshed = true;
          const idx = updatedConnections.findIndex((x) => x.id === conn.id);
          if (idx !== -1) updatedConnections[idx] = freshConn;
        }
        const fetched = await fetchGmailMessages(freshConn, {
          query: opts.query,
          daysBack: opts.daysBack ?? 7,
          unreadOnly: opts.unreadOnly,
          maxResults: opts.maxPerAccount ?? 15,
        });
        allMessages.push(...fetched);
      } catch (err) {
        console.warn(`[Mail] Failed fetching Gmail (${conn.email}):`, err);
      }
    })
  );

  allMessages.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  if (opts.filterSensitive) {
    let skippedSensitiveCount = 0;
    const safeMessages = allMessages.filter((m) => {
      if (isSensitiveEmail(m.subject, m.snippet, m.from)) {
        skippedSensitiveCount++;
        return false;
      }
      return true;
    });
    return {
      messages: safeMessages,
      skippedSensitiveCount,
      updatedConnections,
      anyRefreshed,
    };
  }

  return {
    messages: allMessages,
    skippedSensitiveCount: 0,
    updatedConnections,
    anyRefreshed,
  };
}
