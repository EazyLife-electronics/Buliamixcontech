/**
 * Buliamix Contech ImageKit upload-auth Worker
 * Deploy this file to https://YOUR-BULIAMIX-MEDIA-WORKER.workers.dev
 *
 * Required Worker settings:
 *   Secret: IMAGEKIT_PRIVATE_KEY
 *   Variable: IMAGEKIT_PUBLIC_KEY
 *
 * Only verified Firebase users with adminAccess/{uid} role=admin,status=approved
 * can obtain short-lived ImageKit upload credentials.
 */
const PROJECT_ID = "smart-homes-buliamix";
const ALLOWED_ORIGINS = new Set([
  "https://raw.githack.com",
  "https://eazylife-electronics.github.io",
  // Add the final Buliamix production domain here when it is registered.
]);
const encoder = new TextEncoder();

function cors(origin) {
  if (!ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", "Pragma": "no-cache", "Expires": "0", ...cors(origin) }
  });
}
function providerMessage(value, fallback) {
  if (typeof value === "string" && value.trim()) return value;
  if (value && typeof value === "object") {
    for (const key of ["message", "error", "description", "detail"]) {
      const item = value[key];
      if (typeof item === "string" && item.trim()) return item;
    }
    try { return JSON.stringify(value).slice(0, 1200); } catch (_) {}
  }
  return fallback;
}

function decodeJwtPayload(token) {
  const part = token.split(".")[1];
  if (!part) throw new Error("Invalid token");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function isApprovedAdmin(idToken) {
  const claims = decodeJwtPayload(idToken);
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== PROJECT_ID ||
      claims.iss !== "https://securetoken.google.com/" + PROJECT_ID ||
      !claims.sub || claims.sub.length > 128 ||
      claims.exp <= now || claims.iat > now ||
      claims.email_verified !== true) return false;

  // Firestore validates the Firebase ID token cryptographically and applies
  // the existing rule allowing a signed-in user to read only their own record.
  const uid = encodeURIComponent(claims.sub);
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/default/documents/adminAccess/${uid}`;
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + idToken }
  });
  if (!response.ok) return false;
  const record = await response.json();
  return record.fields?.role?.stringValue === "admin" &&
         record.fields?.status?.stringValue === "approved";
}
async function signUpload(privateKey) {
  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 300;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(privateKey),
    { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const signatureBytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(token + expire))
  );
  const signature = Array.from(signatureBytes, b => b.toString(16).padStart(2, "0")).join("");
  return { token, expire, signature };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      if (!ALLOWED_ORIGINS.has(origin)) return new Response("Origin not allowed", { status: 403 });
      return new Response(null, { status: 204, headers: cors(origin) });
    }
    const pathname = new URL(request.url).pathname;
    if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
    if (!env.IMAGEKIT_PRIVATE_KEY || !env.IMAGEKIT_PUBLIC_KEY) {
      return json({ error: "ImageKit Worker settings are incomplete." }, 500, origin);
    }
    if (!["/auth", "/files"].includes(pathname)) return json({ error: "Not found" }, 404, origin);
    if (!["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Method not allowed" }, 405, origin);
    const auth = request.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Sign in as an approved admin." }, 401, origin);
    try {
      const ok = await isApprovedAdmin(auth.slice(7));
      if (!ok) return json({ error: "This account is not an approved, verified Buliamix Contech admin." }, 403, origin);
      if (pathname === "/auth" && request.method === "POST") {
        const signed = await signUpload(env.IMAGEKIT_PRIVATE_KEY);
        return json({ ...signed, publicKey: env.IMAGEKIT_PUBLIC_KEY }, 200, origin);
      }
      if (pathname === "/files" && request.method === "GET") {
        const requested = new URL(request.url);
        const path = requested.searchParams.get("path") || "/buliamix-contech/products/";
        if (!path.startsWith("/buliamix-contech/") || path.includes("..")) {
          return json({ error: "Only Buliamix Contech media folders can be browsed." }, 400, origin);
        }
        const limit = Math.min(100, Math.max(1, Number(requested.searchParams.get("limit")) || 100));
        const skip = Math.max(0, Number(requested.searchParams.get("skip")) || 0);
        const apiUrl = "https://api.imagekit.io/v1/files?path=" + encodeURIComponent(path) + "&limit=" + limit + "&skip=" + skip;
        const imageKitResponse = await fetch(apiUrl, {
          headers: { Authorization: "Basic " + btoa(env.IMAGEKIT_PRIVATE_KEY + ":") }
        });
        const result = await imageKitResponse.json().catch(() => ({}));
        if (!imageKitResponse.ok) return json({ error: result.message || "ImageKit could not list this folder." }, imageKitResponse.status, origin);
        return json({ files: Array.isArray(result) ? result : [] }, 200, origin);
      }
      if (pathname === "/files" && request.method === "DELETE") {
        const body = await request.json().catch(() => null);
        const fileId = String(body?.fileId || "");
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(fileId)) return json({ error: "A valid ImageKit file ID is required." }, 400, origin);
        const headers = { Authorization: "Basic " + btoa(env.IMAGEKIT_PRIVATE_KEY + ":") };
        const detailResponse = await fetch("https://api.imagekit.io/v1/files/" + encodeURIComponent(fileId) + "/details", { headers });
        const detail = await detailResponse.json().catch(() => ({}));
        if (!detailResponse.ok) return json({ error: providerMessage(detail, "ImageKit could not verify this file."), providerStatus: detailResponse.status, providerResponse: detail }, detailResponse.status, origin);
        const filePath = String(detail.filePath || "");
        if (!filePath.startsWith("/buliamix-contech/") || filePath.includes("..")) return json({ error: "This file is outside the Buliamix Contech media library. It was not deleted." }, 403, origin);
        const deleteResponse = await fetch("https://api.imagekit.io/v1/files/" + encodeURIComponent(fileId), { method: "DELETE", headers });
        if (!deleteResponse.ok) {
          const failure = await deleteResponse.json().catch(() => ({}));
          return json({ error: providerMessage(failure, "ImageKit could not delete this file."), providerStatus: deleteResponse.status, providerResponse: failure }, deleteResponse.status, origin);
        }
        return json({ deleted: true, fileId, filePath }, 200, origin);
      }
      return json({ error: "Not found" }, 404, origin);
    } catch (error) {
      return json({ error: "Could not verify admin access or load media. Please sign in again and retry." }, 401, origin);
    }
  }
};
