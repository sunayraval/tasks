import { NextResponse } from "next/server";
import crypto from "crypto";
import { buildGmailAuthorizeUrl } from "@/utils/mail/providers";
import { MAIL_OAUTH_STATE_COOKIE } from "@/utils/mail/storage";

export async function GET(
  request: Request,
  context: { params: { provider: string } }
) {
  const rawProvider = (context.params?.provider || "").toLowerCase();
  if (rawProvider !== "gmail") {
    return NextResponse.json(
      { error: "Unsupported mail provider. Use 'gmail'." },
      { status: 400 }
    );
  }

  const { origin } = new URL(request.url);
  const redirectUri = `${origin}/api/mail/callback/gmail`;
  const state = crypto.randomBytes(24).toString("base64url");

  const authUrl = buildGmailAuthorizeUrl(redirectUri, state);
  if (!authUrl) {
    return NextResponse.redirect(
      `${origin}/?tab=mail&mail_error=${encodeURIComponent(
        "Missing server Gmail OAuth credentials (GOOGLE_MAIL_CLIENT_ID / GOOGLE_MAIL_CLIENT_SECRET)."
      )}`
    );
  }

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(MAIL_OAUTH_STATE_COOKIE, `gmail:${state}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return response;
}
