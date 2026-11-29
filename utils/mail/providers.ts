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

function decodeHtmlEntities(str: string): string {
  if (!str) return "";
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    });
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

function hasGmailAttachments(payload: GmailPart | undefined): boolean {
  if (!payload) return false;
  if (payload.filename && payload.filename.trim().length > 0) return true;
  if (payload.parts) {
    return payload.parts.some((p) => hasGmailAttachments(p));
  }
  return false;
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

function extractGmailBodyHtml(payload: GmailPart | undefined): string {
  if (!payload) return "";
  if (payload.mimeType === "text/html" && payload.body?.data) {
    return decodeBase64Url(payload.body.data).trim();
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/html" && part.body?.data) {
        return decodeBase64Url(part.body.data).trim();
      }
    }
    for (const part of payload.parts) {
      const nested = extractGmailBodyHtml(part);
      if (nested) return nested;
    }
  }
  return "";
}

/**
 * Strips scripts, iframes, meta redirects, and inline JS event handlers from raw
 * email HTML so it renders cleanly and safely inside a sandboxed iframe.
 */
function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[^>]*>/gi, "")
    .replace(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "blocked:");
}

/**
 * Translates natural-language searches like "find my last message from UMD",
 * "latest unread email from Berkeley with attachments", or "amazon receipt last month"
 * into clean Gmail search syntax.
 */
export function parseSmartMailQuery(rawInput: string): {
  gmailQuery: string;
  wantsLatest: boolean;
  inferredDaysBack?: number;
  inferredUnread?: boolean;
  inferredHasAttachment?: boolean;
} {
  const raw = (rawInput || "").trim();
  if (!raw) return { gmailQuery: "", wantsLatest: false };

  // If user already typed Gmail operators (from:, subject:, has:, label:, after:, etc.), keep as-is
  if (/\b(?:from|to|subject|has|is|in|label|after|before|newer_than|older_than):/i.test(raw)) {
    return { gmailQuery: raw, wantsLatest: false };
  }

  let q = raw;
  const wantsLatest =
    /\b(?:last|latest|most recent|newest)\s+(?:message|email|mail|reply|update)\b/i.test(
      q
    );
  const inferredUnread = /\bunread\b/i.test(q);
  const inferredHasAttachment =
    /\b(?:with\s+)?attachments?\b|\bpdf\b|\bfile\b/i.test(q);

  let inferredDaysBack: number | undefined;
  if (/\btoday\b/i.test(q)) inferredDaysBack = 1;
  else if (/\byesterday\b/i.test(q)) inferredDaysBack = 2;
  else if (/\bthis week|past week|last 7 days\b/i.test(q)) inferredDaysBack = 7;
  else if (/\bthis month|last month|past month|last 30 days\b/i.test(q))
    inferredDaysBack = 30;

  // Strip conversational filler prefixes
  q = q
    .replace(
      /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:find|show|get|pull\s+up|search\s+for|look\s+for|check|open|read)\s+(?:me\s+)?/i,
      ""
    )
    .replace(
      /\b(?:my\s+)?(?:last|latest|most\s+recent|newest|recent|all|any)\s+(?:unread\s+)?(?:messages?|emails?|mails?|replies|updates?)\b/i,
      ""
    )
    .replace(/\b(?:with\s+)?attachments?\b/gi, "")
    .replace(/\b(?:unread|today|yesterday|this week|past week|last 7 days|this month|last month|past month|last 30 days)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  // Handle "from X about Y" or "from X"
  const fromAboutMatch = /^from\s+(.+?)\s+(?:about|regarding|re:|on)\s+(.+)$/i.exec(q);
  if (fromAboutMatch) {
    const sender = fromAboutMatch[1].trim();
    const topic = fromAboutMatch[2].trim();
    const senderPart = sender.includes(" ") ? `"${sender}"` : sender;
    return {
      gmailQuery: `(${senderPart} OR from:${senderPart}) ${topic}`,
      wantsLatest,
      inferredDaysBack,
      inferredUnread,
      inferredHasAttachment,
    };
  }

  const fromOnlyMatch = /^from\s+(.+)$/i.exec(q);
  if (fromOnlyMatch) {
    const sender = fromOnlyMatch[1].trim().replace(/[?.!]+$/, "");
    const senderPart = sender.includes(" ") ? `"${sender}"` : sender;
    // Match both sender header AND body/subject mentions (e.g. "UMD" might be in display name, domain umd.edu, or subject)
    return {
      gmailQuery: `(from:${senderPart} OR ${senderPart})`,
      wantsLatest,
      inferredDaysBack,
      inferredUnread,
      inferredHasAttachment,
    };
  }

  const cleaned = q.replace(/^(?:about|regarding|for|of)\s+/i, "").replace(/[?.!]+$/, "").trim();
  return {
    gmailQuery: cleaned || raw,
    wantsLatest,
    inferredDaysBack,
    inferredUnread,
    inferredHasAttachment,
  };
}

export async function fetchGmailMessages(
  conn: MailConnectionRecord,
  opts: {
    query?: string;
    fromFilter?: string;
    daysBack?: number;
    unreadOnly?: boolean;
    hasAttachment?: boolean;
    maxResults?: number;
  }
): Promise<MailMessageSummary[]> {
  const queryParts: string[] = ["-in:spam", "-in:trash"];
  const smart = parseSmartMailQuery(opts.query || "");

  // Only apply newer_than when daysBack > 0 (0 = All Time, which is default during search!)
  const effectiveDays =
    smart.inferredDaysBack ??
    (opts.daysBack !== undefined ? opts.daysBack : smart.gmailQuery ? 0 : 14);
  if (effectiveDays > 0) {
    queryParts.push(`newer_than:${effectiveDays}d`);
  }
  if (opts.unreadOnly || smart.inferredUnread) {
    queryParts.push("is:unread");
  }
  if (opts.hasAttachment || smart.inferredHasAttachment) {
    queryParts.push("has:attachment");
  }
  if (opts.fromFilter?.trim()) {
    const f = opts.fromFilter.trim();
    queryParts.push(`from:${f.includes(" ") ? `"${f}"` : f}`);
  }
  if (smart.gmailQuery) {
    queryParts.push(smart.gmailQuery);
  }

  const maxResults = Math.min(35, Math.max(1, opts.maxResults || 20));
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
            from: decodeHtmlEntities(getH("From") || "Unknown sender"),
            subject: decodeHtmlEntities(getH("Subject") || "(No subject)"),
            snippet: decodeHtmlEntities((msg.snippet || "").trim()),
            date: isoDate,
            isUnread: labels.includes("UNREAD"),
            labels,
            hasAttachments: hasGmailAttachments(msg.payload),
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
  const rawHtml = extractGmailBodyHtml(msg.payload);
  const bodyHtml = rawHtml ? sanitizeEmailHtml(rawHtml) : undefined;
  const bodyText =
    extractGmailBodyText(msg.payload) ||
    decodeHtmlEntities((msg.snippet || "").trim());

  return {
    id: msg.id,
    threadId: msg.threadId,
    provider: "gmail",
    accountEmail: conn.email,
    from: decodeHtmlEntities(getH("From") || "Unknown sender"),
    to: getH("To") ? decodeHtmlEntities(getH("To")) : undefined,
    subject: decodeHtmlEntities(getH("Subject") || "(No subject)"),
    snippet: decodeHtmlEntities((msg.snippet || "").trim()),
    date: isoDate,
    isUnread: labels.includes("UNREAD"),
    labels,
    hasAttachments: hasGmailAttachments(msg.payload),
    bodyText: bodyText.slice(0, 12000),
    bodyHtml,
  };
}

export async function fetchAllConnectedMail(
  connections: MailConnectionRecord[],
  opts: {
    query?: string;
    fromFilter?: string;
    daysBack?: number;
    unreadOnly?: boolean;
    hasAttachment?: boolean;
    maxPerAccount?: number;
    filterSensitive?: boolean;
  } = {}
): Promise<{
  messages: MailMessageSummary[];
  skippedSensitiveCount: number;
  updatedConnections: MailConnectionRecord[];
  anyRefreshed: boolean;
  wantsLatest: boolean;
  resolvedQuery: string;
}> {
  const targetConns = connections.filter(
    (c) => c.active && c.provider === "gmail"
  );

  const smart = parseSmartMailQuery(opts.query || "");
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
          fromFilter: opts.fromFilter,
          daysBack: opts.daysBack,
          unreadOnly: opts.unreadOnly,
          hasAttachment: opts.hasAttachment,
          maxResults: opts.maxPerAccount ?? 20,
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
      wantsLatest: smart.wantsLatest,
      resolvedQuery: smart.gmailQuery,
    };
  }

  return {
    messages: allMessages,
    skippedSensitiveCount: 0,
    updatedConnections,
    anyRefreshed,
    wantsLatest: smart.wantsLatest,
    resolvedQuery: smart.gmailQuery,
  };
}
