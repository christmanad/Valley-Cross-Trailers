/* Valley Cross Trailers: dance photos (used by worker.js).

   Visitors share photos from the Photos page. Each one waits for an officer's approval
   before it shows on the website.

   Storage
   - Pictures live in the R2 storage bound as PHOTOS:
       pending/ID.jpg, pending/ID-t.jpg   waiting for approval (never shown publicly)
       public/ID.jpg,  public/ID-t.jpg    approved (served at /photos/ID.jpg and /photos/ID-t.jpg)
   - Details (dance, name, caption) live in the calendar storage (CALENDAR):
       pending:ID        one key per photo waiting, details kept as the key's metadata
       photos-approved   the list of approved photos shown on the Photos page

   Routes
     GET  /api/photos                    approved photos (public)
     POST /api/photos                    share photos (needs a Turnstile robot check)
     GET  /api/photos/pending            photos waiting for approval (passcode)
     GET  /api/photos/pending/ID.jpg     one waiting picture (passcode)
     POST /api/photos/approve            { ids: [...] } (passcode)
     POST /api/photos/delete             { ids: [...], from: "pending" | "approved" } (passcode)
     POST /api/photos/update             { id, date, title, caption, name } for an approved photo (passcode)
     GET  /photos/ID.jpg, /photos/ID-t.jpg   approved pictures (public)

   Settings in Cloudflare: the secret TURNSTILE_SECRET (from the Turnstile widget) and the R2 binding PHOTOS. */

const MAX_PHOTOS = 12;
const MAX_PHOTO = 3 * 1024 * 1024;
const MAX_THUMB = 400 * 1024;
const MAX_PENDING = 400;
const ID_RE = /^[a-f0-9]{16}$/;

function reply(data, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" },
  });
}

function newId() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function text(v, max) {
  return String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function localToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

async function isJpeg(file) {
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

async function approvedList(env) {
  return (await env.CALENDAR.get("photos-approved", "json")) || [];
}

function sortPhotos(list) {
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title) || a.added.localeCompare(b.added));
}

/* ---------- robot check ---------- */

async function robotCheck(token, request, env) {
  if (!token) return { ok: false, codes: ["missing-input-response"] };
  const form = new FormData();
  form.append("secret", String(env.TURNSTILE_SECRET).trim());
  form.append("response", token);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) form.append("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const j = await r.json();
    return { ok: j.success === true, codes: j["error-codes"] || [] };
  } catch (e) {
    return { ok: false, codes: ["could-not-reach-cloudflare"] };
  }
}

function robotMessage(codes) {
  if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) {
    return "Photo sharing has a setup problem on our end (the robot-check secret key). Please try again later.";
  }
  if (codes.includes("timeout-or-duplicate")) {
    return "The “I’m not a robot” check expired. Please wait for a new check mark, then tap Send photos again.";
  }
  return "The “I’m not a robot” check didn’t go through. Please try it again.";
}

/* ---------- sharing photos ---------- */

async function share(request, env) {
  if (!env.PHOTOS || !env.TURNSTILE_SECRET) {
    return reply({ error: "Photo sharing isn’t switched on yet. Please try again soon." }, 503);
  }
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_PHOTOS * (MAX_PHOTO + MAX_THUMB) + 100000) return reply({ error: "That’s too much at once. Try fewer photos." }, 413);

  let form;
  try { form = await request.formData(); } catch (e) { return reply({ error: "Your photos could not be read. Please try again." }, 400); }

  const robot = await robotCheck(form.get("token"), request, env);
  if (!robot.ok) {
    console.log("Turnstile check failed:", robot.codes.join(", "));
    return reply({ error: robotMessage(robot.codes), robot: true, codes: robot.codes }, 403);
  }

  const date = text(form.get("date"), 10);
  const title = text(form.get("title"), 80);
  if (!isDate(date) || date > localToday()) return reply({ error: "Choose the dance the photos are from." }, 400);
  if (!title) return reply({ error: "Give the event a name, like “Christmas Stocking Dance”." }, 400);
  const name = text(form.get("name"), 60);
  const caption = text(form.get("caption"), 200);

  const photos = form.getAll("photo");
  const thumbs = form.getAll("thumb");
  let sizes = [];
  try { sizes = JSON.parse(form.get("sizes") || "[]"); } catch (e) { /* sizes are optional */ }
  if (!photos.length) return reply({ error: "Choose at least one photo." }, 400);
  if (photos.length > MAX_PHOTOS || thumbs.length !== photos.length) return reply({ error: "Please share up to " + MAX_PHOTOS + " photos at a time." }, 400);

  for (let i = 0; i < photos.length; i++) {
    const p = photos[i], t = thumbs[i];
    if (typeof p === "string" || typeof t === "string" || !p.size || !t.size) return reply({ error: "One of the photos could not be read." }, 400);
    if (p.size > MAX_PHOTO || t.size > MAX_THUMB) return reply({ error: "One of the photos is too large." }, 400);
    if (!(await isJpeg(p)) || !(await isJpeg(t))) return reply({ error: "One of the files isn’t a photo." }, 400);
  }

  const waiting = await env.CALENDAR.list({ prefix: "pending:", limit: MAX_PENDING });
  if (waiting.keys.length + photos.length > MAX_PENDING) {
    return reply({ error: "Lots of photos are waiting for approval right now. Please try again in a few days." }, 429);
  }

  const uploaded = new Date().toISOString();
  for (let i = 0; i < photos.length; i++) {
    const id = newId();
    const s = sizes[i] || {};
    const meta = { id, date, title, name, caption, w: Math.round(Number(s.w) || 0), h: Math.round(Number(s.h) || 0), uploaded };
    const jpeg = { httpMetadata: { contentType: "image/jpeg" } };
    await env.PHOTOS.put("pending/" + id + ".jpg", photos[i].stream(), jpeg);
    await env.PHOTOS.put("pending/" + id + "-t.jpg", thumbs[i].stream(), jpeg);
    await env.CALENDAR.put("pending:" + id, "", { metadata: meta });
  }
  return reply({ ok: true, count: photos.length });
}

/* ---------- approving ---------- */

async function pendingList(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.CALENDAR.list({ prefix: "pending:", cursor, limit: 1000 });
    page.keys.forEach((k) => k.metadata && out.push(k.metadata));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out.sort((a, b) => a.uploaded.localeCompare(b.uploaded));
}

async function copy(env, from, to) {
  const obj = await env.PHOTOS.get(from);
  if (!obj) return false;
  await env.PHOTOS.put(to, obj.body, { httpMetadata: { contentType: "image/jpeg" } });
  return true;
}

async function approve(ids, env) {
  const list = await approvedList(env);
  const have = new Set(list.map((p) => p.id));
  let done = 0;
  for (const id of ids) {
    if (!ID_RE.test(id) || have.has(id)) continue;
    const { metadata } = await env.CALENDAR.getWithMetadata("pending:" + id);
    if (!metadata) continue;
    if (!(await copy(env, "pending/" + id + ".jpg", "public/" + id + ".jpg"))) continue;
    await copy(env, "pending/" + id + "-t.jpg", "public/" + id + "-t.jpg");
    const { uploaded, ...rest } = metadata;
    list.push({ ...rest, added: new Date().toISOString() });
    have.add(id);
    done++;
  }
  await env.CALENDAR.put("photos-approved", JSON.stringify(sortPhotos(list)));
  for (const id of ids) {
    if (!ID_RE.test(id) || !have.has(id)) continue;
    await env.PHOTOS.delete(["pending/" + id + ".jpg", "pending/" + id + "-t.jpg"]);
    await env.CALENDAR.delete("pending:" + id);
  }
  return reply({ ok: true, approved: done });
}

async function remove(ids, from, env) {
  ids = ids.filter((id) => ID_RE.test(id));
  if (from === "approved") {
    const list = await approvedList(env);
    const drop = new Set(ids);
    await env.CALENDAR.put("photos-approved", JSON.stringify(list.filter((p) => !drop.has(p.id))));
    for (const id of ids) await env.PHOTOS.delete(["public/" + id + ".jpg", "public/" + id + "-t.jpg"]);
  } else {
    for (const id of ids) {
      await env.PHOTOS.delete(["pending/" + id + ".jpg", "pending/" + id + "-t.jpg"]);
      await env.CALENDAR.delete("pending:" + id);
    }
  }
  return reply({ ok: true, deleted: ids.length });
}

async function update(b, env) {
  if (!ID_RE.test(b.id || "")) return reply({ error: "That photo could not be found." }, 404);
  const list = await approvedList(env);
  const p = list.find((x) => x.id === b.id);
  if (!p) return reply({ error: "That photo could not be found." }, 404);
  if (b.date !== undefined) {
    if (!isDate(b.date)) return reply({ error: "Choose a date for the photo." }, 400);
    p.date = b.date;
  }
  if (b.title !== undefined) {
    const t = text(b.title, 80);
    if (!t) return reply({ error: "Give the event a name." }, 400);
    p.title = t;
  }
  if (b.caption !== undefined) p.caption = text(b.caption, 200);
  if (b.name !== undefined) p.name = text(b.name, 60);
  await env.CALENDAR.put("photos-approved", JSON.stringify(sortPhotos(list)));
  return reply({ ok: true, photo: p });
}

async function picture(key, env, cache) {
  const obj = await env.PHOTOS.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  return new Response(obj.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

/* Returns a Response for photo routes, or null for anything else. */
export async function photoRoutes(request, env, path, checkPasscode) {
  const method = request.method;

  if (path === "/api/photos") {
    if (method === "GET") return reply({ photos: await approvedList(env) }, 200, "public, max-age=30");
    if (method === "POST") return share(request, env);
    return reply({ error: "Not allowed." }, 405);
  }

  const m = /^\/photos\/([a-f0-9]{16})(-t)?\.jpg$/.exec(path);
  if (m && method === "GET") {
    if (!env.PHOTOS) return new Response("Not found", { status: 404 });
    return picture("public/" + m[1] + (m[2] || "") + ".jpg", env, "public, max-age=86400");
  }

  if (!path.startsWith("/api/photos/")) return null;

  const bad = await checkPasscode(request, env);
  if (bad) return bad;
  if (!env.PHOTOS) return reply({ error: "Photo storage isn’t set up yet." }, 503);

  if (path === "/api/photos/pending" && method === "GET") {
    return reply({ photos: await pendingList(env), approvedCount: (await approvedList(env)).length });
  }
  const pm = /^\/api\/photos\/pending\/([a-f0-9]{16})(-t)?\.jpg$/.exec(path);
  if (pm && method === "GET") return picture("pending/" + pm[1] + (pm[2] || "") + ".jpg", env, "private, no-store");

  if (method !== "POST") return reply({ error: "Not allowed." }, 405);
  let b;
  try { b = await request.json(); } catch (e) { return reply({ error: "Could not read the request." }, 400); }
  const ids = Array.isArray(b.ids) ? b.ids.slice(0, 200) : [];
  if (path === "/api/photos/approve") return approve(ids, env);
  if (path === "/api/photos/delete") return remove(ids, b.from, env);
  if (path === "/api/photos/update") return update(b, env);
  return reply({ error: "Not found." }, 404);
}
