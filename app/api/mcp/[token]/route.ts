import {
  DELETE as baseDelete,
  GET as baseGet,
  OPTIONS as baseOptions,
  POST as basePost,
} from "../route";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface RouteContext {
  params: { token: string };
}

export async function OPTIONS() {
  return baseOptions();
}

export async function DELETE() {
  return baseDelete();
}

export async function GET(request: Request, context: RouteContext) {
  const headers = new Headers(request.headers);
  const token = decodeURIComponent(context.params?.token || "").trim();
  if (token && !headers.has("x-kite-mcp-key")) {
    headers.set("x-kite-mcp-key", token);
  }
  return baseGet(new Request(request.url, { method: "GET", headers }));
}

export async function POST(request: Request, context: RouteContext) {
  const headers = new Headers(request.headers);
  const token = decodeURIComponent(context.params?.token || "").trim();
  if (token && !headers.has("x-kite-mcp-key")) {
    headers.set("x-kite-mcp-key", token);
  }
  const rawBody = await request.text();
  return basePost(
    new Request(request.url, {
      method: "POST",
      headers,
      body: rawBody,
    })
  );
}
