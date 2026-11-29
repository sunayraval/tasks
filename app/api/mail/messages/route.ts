import { NextResponse } from "next/server";
import type { MailProvider } from "@/types/mail";
import {
  fetchAllConnectedMail,
  fetchGmailMessageDetail,
  fetchOutlookMessageDetail,
  refreshAccessTokenIfNeeded,
} from "@/utils/mail/providers";
import {
  MAIL_VAULT_COOKIE,
  getMailVaultCookieOptions,
  loadMailConnectionsFromCookies,
  serializeMailVaultCookie,
} from "@/utils/mail/storage";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const connections = loadMailConnectionsFromCookies();

    if (connections.length === 0) {
      return NextResponse.json({
        messages: [],
        skippedSensitiveCount: 0,
        connectedCount: 0,
      });
    }

    // Read single message full plain-text body
    if (body.action === "read" && body.messageId && body.provider) {
      const targetConn = connections.find(
        (c) =>
          c.provider === body.provider &&
          (!body.accountEmail ||
            c.email.toLowerCase() === String(body.accountEmail).toLowerCase())
      );
      if (!targetConn) {
        return NextResponse.json(
          { error: "Matching mail account not connected" },
          { status: 404 }
        );
      }

      const { connection: freshConn, refreshed } =
        await refreshAccessTokenIfNeeded(targetConn);
      const detail =
        freshConn.provider === "gmail"
          ? await fetchGmailMessageDetail(freshConn, String(body.messageId))
          : await fetchOutlookMessageDetail(freshConn, String(body.messageId));

      const response = NextResponse.json({ message: detail });
      if (refreshed) {
        const nextList = connections.map((c) =>
          c.id === freshConn.id ? freshConn : c
        );
        response.cookies.set(
          MAIL_VAULT_COOKIE,
          serializeMailVaultCookie(nextList),
          getMailVaultCookieOptions()
        );
      }
      return response;
    }

    // List / search messages across connected providers
    const provider: MailProvider | "all" =
      body.provider === "gmail" || body.provider === "outlook"
        ? body.provider
        : "all";
    const daysBack = Math.min(30, Math.max(1, Number(body.daysBack) || 7));
    const maxPerAccount = Math.min(
      25,
      Math.max(1, Number(body.maxPerAccount) || 15)
    );
    const query = typeof body.query === "string" ? body.query : "";
    const unreadOnly = Boolean(body.unreadOnly);

    const { messages, skippedSensitiveCount, updatedConnections, anyRefreshed } =
      await fetchAllConnectedMail(connections, {
        provider,
        daysBack,
        maxPerAccount,
        query,
        unreadOnly,
        filterSensitive: Boolean(body.filterSensitive),
      });

    const response = NextResponse.json({
      messages,
      skippedSensitiveCount,
      connectedCount: connections.length,
    });

    if (anyRefreshed) {
      response.cookies.set(
        MAIL_VAULT_COOKIE,
        serializeMailVaultCookie(updatedConnections),
        getMailVaultCookieOptions()
      );
    }

    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch emails" },
      { status: 500 }
    );
  }
}
