import { NextResponse } from "next/server";
import { getMailProviderConfigStatus } from "@/utils/mail/providers";
import {
  MAIL_VAULT_COOKIE,
  getMailVaultCookieOptions,
  loadMailConnectionsFromCookies,
  removeConnectionFromList,
  serializeMailVaultCookie,
  toPublicConnection,
} from "@/utils/mail/storage";

export async function GET() {
  const connections = loadMailConnectionsFromCookies().map(toPublicConnection);
  const configStatus = getMailProviderConfigStatus();
  return NextResponse.json({
    connections,
    configStatus,
  });
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json(
        { error: "Missing connection id" },
        { status: 400 }
      );
    }

    const existing = loadMailConnectionsFromCookies();
    const nextList = removeConnectionFromList(existing, id);

    const response = NextResponse.json({
      success: true,
      connections: nextList.map(toPublicConnection),
    });

    if (nextList.length === 0) {
      response.cookies.delete(MAIL_VAULT_COOKIE);
    } else {
      response.cookies.set(
        MAIL_VAULT_COOKIE,
        serializeMailVaultCookie(nextList),
        getMailVaultCookieOptions()
      );
    }
    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to disconnect account",
      },
      { status: 500 }
    );
  }
}
