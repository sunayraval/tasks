import { NextResponse } from "next/server";
import crypto from "crypto";
import type { MailProvider } from "@/types/mail";
import { buildOAuthAuthorizeUrl } from "@/utils/mail/providers";
import { MAIL_OAUTH_STATE_COOKIE } from "@/utils/mail/storage";

export async function GET(
  request: Request,
  context: { params: { provider: string } }
) {
  const rawProvider = (context.params?.provider || "").toLowerCase();
  if (rawProvider !== "gmail" && rawProvider !== "outlook") {
    return NextResponse.json(
      { error: "Unsupported mail provider. Use 'gmail' or 'outlook'." },
      { status: 400 }
    );
  }

  const provider: MailProvider = rawProvider;
  const { origin } = new URL(request.url);
  const redirectUri = `${origin}/api/mail/callback/${provider}`;
  const state = crypto.randomBytes(24).toString("base64url");

  const authUrl = buildOAuthAuthorizeUrl(provider, redirectUri, state);
  if (!authUrl) {
    const missingEnv =
      provider === "gmail"
        ? "GOOGLE_MAIL_CLIENT_ID / GOOGLE_MAIL_CLIENT_SECRET"
        : "MICROSOFT_MAIL_CLIENT_ID / MICROSOFT_MAIL_CLIENT_SECRET";
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent(
        `Missing server OAuth credentials (${missingEnv}). Open the Setup Guide in my mail.`
      )}`
    );
  }

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(MAIL_OAUTH_STATE_COOKIE, `${provider}:${state}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600, // 10 minutes
  });
  return response;
}
