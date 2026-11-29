import { NextResponse } from "next/server";
import {
  fetchAllConnectedMail,
  fetchGmailMessageDetail,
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
    const connections = loadMailConnectionsFromCookies().filter(
      (c) => c.provider === "gmail"
    );

    if (connections.length === 0) {
      return NextResponse.json({
        messages: [],
        skippedSensitiveCount: 0,
        connectedCount: 0,
      });
    }

    if (body.action === "read" && body.messageId) {
      const targetConn = connections.find(
        (c) =>
          !body.accountEmail ||
          c.email.toLowerCase() === String(body.accountEmail).toLowerCase()
      );
      if (!targetConn) {
        return NextResponse.json(
          { error: "Matching Gmail account not connected" },
          { status: 404 }
        );
      }

      const { connection: freshConn, refreshed } =
        await refreshAccessTokenIfNeeded(targetConn);
      const detail = await fetchGmailMessageDetail(
        freshConn,
        String(body.messageId)
      );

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

    const rawDaysBack =
      typeof body.daysBack === "number" ? body.daysBack : undefined;
    const daysBack =
      rawDaysBack !== undefined
        ? Math.min(365, Math.max(0, rawDaysBack))
        : undefined;
    const maxPerAccount = Math.min(
      35,
      Math.max(1, Number(body.maxPerAccount) || 25)
    );
    const query = typeof body.query === "string" ? body.query : "";
    const fromFilter = typeof body.fromFilter === "string" ? body.fromFilter : "";
    const unreadOnly = Boolean(body.unreadOnly);
    const hasAttachment = Boolean(body.hasAttachment);

    const {
      messages,
      skippedSensitiveCount,
      updatedConnections,
      anyRefreshed,
      wantsLatest,
      resolvedQuery,
    } = await fetchAllConnectedMail(connections, {
      daysBack,
      maxPerAccount,
      query,
      fromFilter,
      unreadOnly,
      hasAttachment,
      filterSensitive: Boolean(body.filterSensitive),
    });

    const response = NextResponse.json({
      messages,
      skippedSensitiveCount,
      connectedCount: connections.length,
      wantsLatest,
      resolvedQuery,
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
