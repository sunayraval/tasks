import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";
import type { MailConnectionRecord, MailProvider } from "@/types/mail";
import { exchangeOAuthCode } from "@/utils/mail/providers";
import {
  MAIL_OAUTH_STATE_COOKIE,
  MAIL_VAULT_COOKIE,
  getMailVaultCookieOptions,
  loadMailConnectionsFromCookies,
  serializeMailVaultCookie,
  upsertConnectionInList,
} from "@/utils/mail/storage";

export async function GET(
  request: Request,
  context: { params: { provider: string } }
) {
  const rawProvider = (context.params?.provider || "").toLowerCase();
  const { searchParams, origin } = new URL(request.url);

  if (rawProvider !== "gmail" && rawProvider !== "outlook") {
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent("Invalid mail provider")}`
    );
  }

  const provider: MailProvider = rawProvider;
  const errorParam =
    searchParams.get("error_description") || searchParams.get("error");
  if (errorParam) {
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent(errorParam)}`
    );
  }

  const code = searchParams.get("code");
  const returnedState = searchParams.get("state");
  const expectedCookie = cookies().get(MAIL_OAUTH_STATE_COOKIE)?.value || "";

  if (!code || !returnedState || expectedCookie !== `${provider}:${returnedState}`) {
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent(
        "OAuth state mismatch or missing authorization code. Please try connecting again."
      )}`
    );
  }

  try {
    const redirectUri = `${origin}/api/mail/callback/${provider}`;
    const exchanged = await exchangeOAuthCode(provider, code, redirectUri);
    const nowISO = new Date().toISOString();

    const existing = loadMailConnectionsFromCookies();
    const newRecord: MailConnectionRecord = {
      id: crypto.randomUUID(),
      provider,
      email: exchanged.email,
      displayName: exchanged.displayName,
      connectedAt: nowISO,
      lastSyncedAt: nowISO,
      active: true,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken,
      expiresAt: exchanged.expiresAt,
    };

    const nextList = upsertConnectionInList(existing, newRecord);
    const response = NextResponse.redirect(
      `${origin}/?tab=mail&mail_connected=${encodeURIComponent(
        `${provider}:${exchanged.email}`
      )}`
    );
    response.cookies.set(
      MAIL_VAULT_COOKIE,
      serializeMailVaultCookie(nextList),
      getMailVaultCookieOptions()
    );
    response.cookies.delete(MAIL_OAUTH_STATE_COOKIE);
    return response;
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to connect mail account";
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent(msg)}`
    );
  }
}
