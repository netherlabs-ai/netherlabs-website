// 2026-11-30: open log for the unlisted /v/guard/ page. The page's script posts one small event per milestone
// (opened, played, watched half, watched to end); each is stored as one Netlify Blob in the "guard-opens" site store.
// Link-preview fetchers do not run the script, so only real browser opens are counted. Stored per event: time, event,
// device type (from the user-agent, which is not kept), approximate city/country (Netlify geo) and the link tag (?r=).
// No IP address, no full user-agent and no cookies. Events older than 90 days are deleted by opens.py --prune.
// Raw Blobs protocol (as in @netlify/blobs connectLambda) to avoid a new dependency.

const EVENTS = new Set(["opened", "played", "watched half", "watched to end"]);

function deviceType(ua) {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "other";
}
const MAX_BODY_BYTES = 2048;

export async function handler(event, context = {}) {
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: { Allow: "POST" }, body: "" };
  if (Buffer.byteLength(event.body || "", "utf8") > MAX_BODY_BYTES) return { statusCode: 413, body: "" };

  let data;
  try {
    data = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body || "{}");
  } catch {
    return { statusCode: 400, body: "" };
  }
  if (!EVENTS.has(data.event)) return { statusCode: 422, body: "" };

  const headers = event.headers || {};
  let geo = {};
  try {
    geo = JSON.parse(Buffer.from(headers["x-nf-geo"] || "", "base64").toString("utf8") || "{}");
  } catch {
    geo = {};
  }
  const record = {
    at: new Date().toISOString(),
    event: data.event,
    ref: String(data.ref || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40),
    device: deviceType(String(headers["user-agent"] || "")),
    city: String(geo.city || "").slice(0, 64),
    country: String(geo.country?.code || headers["x-country"] || "").slice(0, 8),
  };

  try {
    const blobs = JSON.parse(Buffer.from(event.blobs || "", "base64").toString("utf8"));
    const siteID = headers["x-nf-site-id"];
    if (!blobs.url || !blobs.token || !siteID) return { statusCode: 503, body: "" };
    const key = `${record.at.replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 8)}`;
    const fetchImpl = context.fetch || globalThis.fetch;
    const res = await fetchImpl(new URL(`/${siteID}/site:guard-opens/${key}`, blobs.url), {
      method: "PUT", headers: { authorization: `Bearer ${blobs.token}` }, body: JSON.stringify(record),
    });
    return { statusCode: res.ok ? 204 : 502, body: "" };
  } catch {
    return { statusCode: 503, body: "" };
  }
}
