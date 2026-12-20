import { photoRoutes } from "./photos-api.js";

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


/* ---------- Event details for Google (schema.org Event, JSON-LD) ---------- */

const SITE = "https://www.valleycrosstrailers.com";
const HALL = {
  "@type": "Place",
  name: "Western Dance Center",
  address: { "@type": "PostalAddress", streetAddress: "1901 N Sullivan Rd", addressLocality: "Spokane Valley", addressRegion: "WA", postalCode: "99216", addressCountry: "US" },
};
const CLUB = { "@type": "Organization", name: "Valley Cross Trailers Square & Round Dance Club", url: SITE + "/" };
const SEO_PAGES = { "/": "all", "/index": "all", "/index.html": "all", "/dances": "dance", "/dances.html": "dance", "/lessons": "lesson", "/lessons.html": "lesson", "/calendar": "all", "/calendar.html": "all" };

function offsetFor(date) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(new Date(date + "T19:00:00Z")).find((p) => p.type === "timeZoneName").value; // e.g. GMT-8
  const m = /GMT([+-])(\d{1,2})(?::(\d\d))?/.exec(name);
  if (!m) return "-08:00";
  return m[1] + m[2].padStart(2, "0") + ":" + (m[3] || "00");
}

/* "7:00–9:00 PM" -> ["19:00", "21:00"] */
function times(text) {
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*[–—-]\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(text || "");
  if (!m) return null;
  const end = m[6].toLowerCase();
  const start = (m[3] || end).toLowerCase();
  const h24 = (h, ap) => (Number(h) % 12) + (ap === "pm" ? 12 : 0);
  const fmt = (h, mm) => String(h).padStart(2, "0") + ":" + (mm || "00");
  let sh = h24(m[1], start), eh = h24(m[4], end);
  if (!m[3] && sh > eh) sh -= 12; // "11:30–1:00 pm"
  return [fmt(sh, m[2]), fmt(eh, m[5])];
}

function addDays(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function absolute(path) {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  const m = /^flyers\/([^/]+)\.(png|jpe?g)$/i.exec(path);
  const p = m ? "flyers/previews/" + m[1] + ".webp" : path;
  return SITE + "/" + encodeURI(p.replace(/^\//, ""));
}

function eventData(events, kind) {
  const now = today();
  const out = [];
  for (const e of events) {
    if (kind !== "all" && e.type !== kind) continue;
    const n = e.repeat === "weekly" && e.count ? e.count : 1;
    for (let i = 0; i < n; i++) {
      const date = addDays(e.date, i * 7);
      if (date < now) continue;
      const t = times(e.time);
      const off = offsetFor(date);
      const ev = {
        "@context": "https://schema.org",
        "@type": "Event",
        name: e.title + (n > 1 ? " (week " + (i + 1) + " of " + n + ")" : ""),
        startDate: t ? date + "T" + t[0] + ":00" + off : date,
        endDate: t ? date + "T" + t[1] + ":00" + off : date,
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: !e.location || /western dance center/i.test(e.location) ? HALL : { "@type": "Place", name: e.location, address: e.location + ", Spokane Valley, WA" },
        image: [absolute(e.flyer) || SITE + "/images/share.jpg"],
        description: [e.description, e.dancing, e.admission].filter(Boolean).map((x) => x.trim().replace(/([^.!?])$/, "$1.")).join(" ").slice(0, 300) ||
          (e.type === "dance" ? "Square dance with the Valley Cross Trailers." : "Beginner square dance lessons. No partner or experience needed."),
        organizer: CLUB,
        url: SITE + (e.type === "dance" ? "/dances.html" : "/lessons.html"),
      };
      const price = /\$\s*(\d+(?:\.\d\d)?)/.exec([e.admission, e.description].filter(Boolean).join(" "));
      if (price) ev.offers = { "@type": "Offer", price: price[1], priceCurrency: "USD", availability: "https://schema.org/InStock", url: ev.url, validFrom: e.date + "T00:00:00" + off };
      if (e.caller) ev.performer = { "@type": "Person", name: e.caller };
      out.push(ev);
      if (out.length >= 30) return out;
    }
  }
  return out;
}

/* Adds the event details to a page, just before </head> */
async function withEventData(response, kind, env, request) {
  const type = response.headers.get("content-type") || "";
  if (response.status !== 200 || !type.includes("text/html")) return response;
  let html = await response.text();
  const c = await load(env, request);
  const blocks = eventData(c.events, kind);
  if (kind === "all" && /^\/(index(\.html)?)?$/.test(new URL(request.url).pathname)) {
    blocks.unshift({ "@context": "https://schema.org", ...CLUB, logo: SITE + "/images/logo.webp", location: HALL });
  }
  if (blocks.length) {
    const tag = '<script type="application/ld+json">' + JSON.stringify(blocks.length === 1 ? blocks[0] : blocks).replace(/</g, "\\u003c") + "</script>\n";
    html = html.replace("</head>", tag + "</head>");
  }
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(html, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    /* short address for club officers */
    if (path === "/admin" || path === "/admin/") {
      return Response.redirect(new URL("/edit.html", url).toString(), 302);
    }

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
      if (path === "/api/photos" || path.startsWith("/api/photos/") || path.startsWith("/photos/")) {
        const r = await photoRoutes(request, env, path, checkPasscode);
        if (r) return r;
      }
      if (path.startsWith("/files/") && request.method === "GET") return sendFile(path.slice(7), env);
    } catch (e) {
      return json({ error: "Something went wrong on the website. Please try again in a moment." }, 500);
    }

    const asset = await env.ASSETS.fetch(request);
    const kind = request.method === "GET" && SEO_PAGES[path];
    if (kind) {
      try { return await withEventData(asset, kind, env, request); } catch (e) { return env.ASSETS.fetch(request); }
    }
    return asset;
  },
};
