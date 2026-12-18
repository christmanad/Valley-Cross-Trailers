/* Valley Cross Trailers: calendar helper (Cloudflare Worker).
   - GET  /api/events          the club's events (dances and lessons), used by every page
   - PUT  /api/events          save the whole list (needs the editing passcode)
   - POST /api/login           check the editing passcode
   - POST /api/files           upload a flyer picture or PDF (needs the passcode)
   - GET  /files/ID            one uploaded flyer
   Everything else is served from the site's files as usual.
   The passcode is the secret EDIT_PASSCODE, set in Cloudflare.
   Each day the calendar is saved, a dated copy is kept for 90 days (backup-YYYY-MM-DD). */

const TZ = "America/Los_Angeles";
const MAX_BYTES = 5 * 1024 * 1024;
const FILE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const FIELDS = ["title", "type", "date", "repeat", "count", "time", "location", "admission", "dancing", "caller", "cuer", "description", "flyer", "pdf"];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

async function sameText(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const A = new Uint8Array(x), B = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < A.length; i++) diff |= A[i] ^ B[i];
  return diff === 0;
}

/* returns null when the passcode is right, or a Response to send back */
async function checkPasscode(request, env) {
  if (!env.EDIT_PASSCODE) return json({ error: "The editing passcode has not been set up yet. Add the secret EDIT_PASSCODE in Cloudflare." }, 503);
  const given = request.headers.get("x-edit-passcode") || "";
  if (await sameText(given, String(env.EDIT_PASSCODE))) return null;
  await new Promise((r) => setTimeout(r, 700));
  return json({ error: "That passcode is not right." }, 401);
}

/* the saved calendar, or the starting list in data/events.json the first time */
async function load(env, request) {
  const saved = await env.CALENDAR.get("calendar", "json");
  if (saved && Array.isArray(saved.events)) return saved;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/data/events.json", request.url)));
    const events = await r.json();
    return { version: 0, events: Array.isArray(events) ? events : [] };
  } catch (e) {
    return { version: 0, events: [] };
  }
}

function clean(e, i) {
  if (!e || typeof e !== "object") throw new Error("Event " + (i + 1) + " could not be read.");
  const o = {};
  for (const k of FIELDS) {
    if (e[k] === undefined || e[k] === null || e[k] === "") continue;
    o[k] = k === "count" ? Math.max(1, Math.min(52, parseInt(e[k], 10) || 1)) : String(e[k]).trim().slice(0, k === "description" ? 600 : 200);
  }
  if (!o.title) throw new Error("Every event needs a name.");
  if (o.type !== "dance" && o.type !== "lesson") throw new Error("“" + o.title + "” needs to be a club dance or lessons.");
  if (!validDate(o.date)) throw new Error("“" + o.title + "” needs a date.");
  if (o.repeat && o.repeat !== "weekly") delete o.repeat;
  if (!o.repeat || !o.count || o.count < 2) { delete o.repeat; delete o.count; }
  for (const k of ["flyer", "pdf"]) {
    if (o[k] && !/^(flyers\/|\/files\/|images\/)/.test(o[k])) delete o[k];
  }
  return o;
}

function filesIn(events) {
  const s = new Set();
  events.forEach((e) => ["flyer", "pdf"].forEach((k) => {
    const m = String(e[k] || "").match(/^\/files\/([a-z0-9]+)$/);
    if (m) s.add(m[1]);
  }));
  return s;
}

async function save(request, env) {
  const bad = await checkPasscode(request, env);
  if (bad) return bad;
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: "Could not read the calendar." }, 400); }
  if (!body || !Array.isArray(body.events)) return json({ error: "Could not read the calendar." }, 400);
  if (body.events.length > 400) return json({ error: "That is more events than the calendar can hold." }, 400);

  const current = await load(env, request);
  if (Number(body.version) !== Number(current.version)) {
    return json({ error: "Someone else changed the calendar while you were working. Your page will reload with the newest version; please make your change again.", conflict: true }, 409);
  }

  let events;
  try { events = body.events.map(clean); } catch (e) { return json({ error: e.message }, 400); }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const next = { version: Number(current.version) + 1, saved: new Date().toISOString(), events };
  await env.CALENDAR.put("calendar", JSON.stringify(next));
  await env.CALENDAR.put("backup-" + today(), JSON.stringify(next), { expirationTtl: 90 * 24 * 3600 });

  /* remove uploaded flyers that no event uses any more */
  const keep = filesIn(events);
  for (const id of filesIn(current.events)) {
    if (!keep.has(id)) await env.CALENDAR.delete("file:" + id);
  }
  return json(next);
}

async function upload(request, env) {
  const bad = await checkPasscode(request, env);
  if (bad) return bad;
  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES + 200000) return json({ error: "That file is over 5 MB. Try a smaller picture." }, 413);
  let form;
  try { form = await request.formData(); } catch (e) { return json({ error: "Could not read the file." }, 400); }
  const file = form.get("file");
  if (!file || typeof file === "string" || !file.size) return json({ error: "Please choose a file." }, 400);
  if (!FILE_TYPES[file.type]) return json({ error: "The flyer must be a picture (JPG, PNG, WEBP) or a PDF." }, 400);
  if (file.size > MAX_BYTES) return json({ error: "That file is over 5 MB. Try a smaller picture." }, 400);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  await env.CALENDAR.put("file:" + id, await file.arrayBuffer(), { metadata: { type: file.type, name: String(file.name || "").slice(0, 120) } });
  return json({ ok: true, path: "/files/" + id });
}

async function sendFile(id, env) {
  if (!/^[a-z0-9]{6,32}$/.test(id)) return new Response("Not found", { status: 404 });
  const { value, metadata } = await env.CALENDAR.getWithMetadata("file:" + id, { type: "arrayBuffer" });
  if (!value) return new Response("Not found", { status: 404 });
  const type = (metadata && metadata.type) || "application/octet-stream";
  const headers = { "content-type": type, "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" };
  if (type !== "application/pdf") headers["content-security-policy"] = "default-src 'none'; img-src 'self' data:; sandbox";
  return new Response(value, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    /* valleycrosstrailers.com (without www) goes to www.valleycrosstrailers.com */
    if (url.hostname === "valleycrosstrailers.com") {
      url.hostname = "www.valleycrosstrailers.com";
      return Response.redirect(url.toString(), 301);
    }

    try {
      if (path === "/api/events") {
        if (request.method === "GET") {
          const c = await load(env, request);
          return json({ version: c.version, events: c.events });
        }
        if (request.method === "PUT") return save(request, env);
        return json({ error: "Not allowed." }, 405);
      }
      if (path === "/api/login" && request.method === "POST") {
        const bad = await checkPasscode(request, env);
        return bad || json({ ok: true });
      }
      if (path === "/api/files" && request.method === "POST") return upload(request, env);
      if (path.startsWith("/files/") && request.method === "GET") return sendFile(path.slice(7), env);
    } catch (e) {
      return json({ error: "Something went wrong on the website. Please try again in a moment." }, 500);
    }

    return env.ASSETS.fetch(request);
  },
};
