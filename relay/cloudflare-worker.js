const ECNU_ENDPOINT = "https://chat.ecnu.edu.cn/open/api/v1/responses";
const DEFAULT_ORIGIN = "https://szzcaxdk.github.io";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Title",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
    const requestOrigin = request.headers.get("Origin") || "";
    if (requestOrigin !== allowedOrigin) {
      return new Response("Origin not allowed", { status: 403 });
    }
    const headers = corsHeaders(allowedOrigin);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { ...headers, Allow: "POST, OPTIONS" },
      });
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization || !authorization.startsWith("Bearer ")) {
      return new Response("Missing Authorization header", {
        status: 401,
        headers,
      });
    }
    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.startsWith("application/json")) {
      return new Response("Content-Type must be application/json", {
        status: 415,
        headers,
      });
    }

    const body = await request.text();
    if (body.length > 256 * 1024) {
      return new Response("Request body too large", {
        status: 413,
        headers,
      });
    }

    const upstream = await fetch(ECNU_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        ...headers,
        "Content-Type":
          upstream.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
      },
    });
  },
};
