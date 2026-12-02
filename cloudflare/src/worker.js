// Wish list Worker: serves the page from ./public and a small JSON API under /api.
//
// Lists: "main" is the front page. A private list, and everything on it, is
// only ever returned to the signed-in owner; to anyone else it doesn't exist.
//
// Anyone:
//   GET  /api/lists                         public lists (owner: every list, with item counts)
// Shoppers (no account):
//   POST /api/shared   {list, tokens}      a public list's unclaimed items, plus ones this browser claimed
//   POST /api/claim    {item, token, name}  -> {result: claimed|taken|missing}; public lists only
//   POST /api/unclaim  {item, token}        -> {ok}
// Owner (passphrase sign-in, session cookie):
//   GET  /api/me                            -> {owner: bool}
//   POST /api/login    {password}
//   POST /api/logout
//   POST /api/lists    {name, private}      new list
//   PUT  /api/lists/:id {name, private}      rename, or make private/public
//   DELETE /api/lists/:id                   delete a list and its items (not main)
//   GET  /api/items?list=ID[&claims=1]      one list's items, claims only when asked for
//   POST /api/items    {..., list}          add
//   PUT  /api/items/:id {..., list}          edit, or move to another list
//   DELETE /api/items/:id                   remove (its claim goes with it)
//   DELETE /api/claims/:id                  put an item back on the shared list
//
// Secret: OWNER_PASSWORD (set with `npx wrangler secret put OWNER_PASSWORD`), 16+ characters.

const SESSION_COOKIE = "wl_owner";
const SESSION_DAYS = 30;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;
const enc = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: "Something went wrong." }, 500);
    }
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

async function api(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  // Every write must be same-origin JSON. With the SameSite=Strict cookie this
  // shuts out cross-site form posts.
  if (method !== "GET" && method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) throw new HttpError(403, "Cross-site request refused.");
    if (!(request.headers.get("content-type") || "").includes("application/json")) {
      throw new HttpError(415, "Send JSON.");
    }
  }

  // ---- shoppers
  if (path === "/api/shared" && method === "POST") {
    const { tokens, list } = await body(request);
    const listRow = await publicList(env, list === undefined || list === null ? "main" : list);
    if (!listRow) throw new HttpError(404, "That list is private or doesn't exist.");
    const hashes = [];
    if (Array.isArray(tokens)) {
      for (const t of tokens.slice(0, 200)) if (validToken(t)) hashes.push(await sha256hex(t));
    }
    const placeholders = hashes.map(() => "?").join(",");
    const mineExpr = hashes.length ? `c.token_hash IN (${placeholders})` : "0";
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.list_id, i.name, i.url, i.image_url, i.price_cents, i.notes, i.priority, i.kind, i.created_at,
              (c.item_id IS NOT NULL) AS mine
         FROM items i LEFT JOIN claims c ON c.item_id = i.id
        WHERE i.list_id = ? AND (c.item_id IS NULL OR ${mineExpr})
        ORDER BY i.kind, i.priority, i.created_at`
    ).bind(listRow.id, ...hashes).all();
    return json({ list: outList(listRow), items: results.map(outItem) });
  }

  if (path === "/api/claim" && method === "POST") {
    const { item, token, name } = await body(request);
    if (typeof item !== "string" || !validToken(token)) throw new HttpError(400, "Bad request.");
    // An item on a private list is treated as missing, so its id leaks nothing.
    const exists = await env.DB.prepare(
      "SELECT 1 FROM items i JOIN lists l ON l.id = i.list_id WHERE i.id = ? AND l.is_private = 0"
    ).bind(item).first();
    if (!exists) return json({ result: "missing" });
    const cleanName = typeof name === "string" ? name.trim().slice(0, 80) || null : null;
    const r = await env.DB.prepare(
      "INSERT INTO claims (item_id, claimer_name, token_hash) VALUES (?, ?, ?) ON CONFLICT (item_id) DO NOTHING"
    ).bind(item, cleanName, await sha256hex(token)).run();
    return json({ result: r.meta.changes > 0 ? "claimed" : "taken" });
  }

  if (path === "/api/unclaim" && method === "POST") {
    const { item, token } = await body(request);
    if (typeof item !== "string" || !validToken(token)) throw new HttpError(400, "Bad request.");
    const r = await env.DB.prepare("DELETE FROM claims WHERE item_id = ? AND token_hash = ?")
      .bind(item, await sha256hex(token)).run();
    return json({ ok: r.meta.changes > 0 });
  }

  if (path === "/api/lists" && method === "GET") {
    if (await isOwner(request, env)) {
      const { results } = await env.DB.prepare(
        `SELECT l.*, (SELECT COUNT(*) FROM items i WHERE i.list_id = l.id) AS item_count
           FROM lists l ORDER BY l.is_main DESC, l.created_at`
      ).all();
      return json({ lists: results.map(outList) });
    }
    const { results } = await env.DB.prepare(
      "SELECT * FROM lists WHERE is_private = 0 ORDER BY is_main DESC, created_at"
    ).all();
    return json({ lists: results.map(outList) });
  }

  // ---- owner session
  if (path === "/api/me" && method === "GET") {
    return json({ owner: await isOwner(request, env) });
  }

  if (path === "/api/login" && method === "POST") {
    const secret = ownerSecret(env);
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const since = Date.now() - LOGIN_WINDOW_MS;
    const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at > ?")
      .bind(ip, since).first("n");
    if (fails >= LOGIN_MAX_FAILS) throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
    const { password } = await body(request);
    const ok = typeof password === "string" && (await safeEqual(password, secret));
    if (!ok) {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO login_failures (ip, at) VALUES (?, ?)").bind(ip, Date.now()),
        env.DB.prepare("DELETE FROM login_failures WHERE at < ?").bind(Date.now() - 24 * 3600 * 1000),
      ]);
      throw new HttpError(401, "That passphrase didn't match.");
    }
    await env.DB.prepare("DELETE FROM login_failures WHERE ip = ?").bind(ip).run();
    const exp = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
    const value = `${exp}.${await sign(String(exp), secret)}`;
    return json({ owner: true }, 200, { "set-cookie": cookie(value, SESSION_DAYS * 24 * 3600) });
  }

  if (path === "/api/logout" && method === "POST") {
    return json({ owner: false }, 200, { "set-cookie": cookie("", 0) });
  }

  // ---- owner only from here on
  if (path === "/api/items" || path.startsWith("/api/items/") || path.startsWith("/api/claims/") ||
      path.startsWith("/api/lists")) {
    if (!(await isOwner(request, env))) throw new HttpError(401, "Sign in first.");
  }

  // ---- lists (owner)
  if (path === "/api/lists" && method === "POST") {
    const row = cleanList(await body(request));
    const id = newListId();
    await env.DB.prepare("INSERT INTO lists (id, name, is_private) VALUES (?, ?, ?)")
      .bind(id, row.name, row.is_private).run();
    return json({ id }, 201);
  }

  const listMatch = path.match(/^\/api\/lists\/([a-z0-9]{1,32})$/);
  if (listMatch && method === "PUT") {
    const row = cleanList(await body(request));
    const r = await env.DB.prepare(
      `UPDATE lists SET name = ?, is_private = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
    ).bind(row.name, row.is_private, listMatch[1]).run();
    if (!r.meta.changes) throw new HttpError(404, "That list is gone.");
    return json({ ok: true });
  }
  if (listMatch && method === "DELETE") {
    const l = await env.DB.prepare("SELECT is_main FROM lists WHERE id = ?").bind(listMatch[1]).first();
    if (!l) return json({ ok: true });
    if (l.is_main) throw new HttpError(400, "Your main list can't be deleted.");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM claims WHERE item_id IN (SELECT id FROM items WHERE list_id = ?)").bind(listMatch[1]),
      env.DB.prepare("DELETE FROM items WHERE list_id = ?").bind(listMatch[1]),
      env.DB.prepare("DELETE FROM lists WHERE id = ? AND is_main = 0").bind(listMatch[1]),
    ]);
    return json({ ok: true });
  }

  // ---- items (owner)
  if (path === "/api/items" && method === "GET") {
    const listId = url.searchParams.get("list") || "main";
    const listRow = validListId(listId) && await env.DB.prepare("SELECT * FROM lists WHERE id = ?").bind(listId).first();
    if (!listRow) throw new HttpError(404, "That list is gone.");
    const { results } = await env.DB.prepare(
      "SELECT * FROM items WHERE list_id = ? ORDER BY kind, priority, created_at"
    ).bind(listId).all();
    const out = { list: outList(listRow), items: results.map(outItem) };
    // Claims stay hidden unless the owner asks for them ("Show what's been claimed").
    if (url.searchParams.get("claims") === "1") {
      const c = await env.DB.prepare(
        `SELECT c.item_id, c.claimer_name, c.created_at FROM claims c
           JOIN items i ON i.id = c.item_id WHERE i.list_id = ?`
      ).bind(listId).all();
      out.claims = c.results;
    }
    return json(out);
  }

  if (path === "/api/items" && method === "POST") {
    const row = cleanItem(await body(request));
    row.list_id ??= "main";
    await requireList(env, row.list_id);
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO items (id, name, url, image_url, price_cents, notes, priority, kind, list_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, row.name, row.url, row.image_url, row.price_cents, row.notes, row.priority, row.kind, row.list_id).run();
    return json({ id }, 201);
  }

  const itemMatch = path.match(/^\/api\/items\/([A-Za-z0-9-]{1,64})$/);
  if (itemMatch && method === "PUT") {
    const row = cleanItem(await body(request));
    if (row.list_id !== null) await requireList(env, row.list_id);
    const r = await env.DB.prepare(
      `UPDATE items SET name = ?, url = ?, image_url = ?, price_cents = ?, notes = ?, priority = ?, kind = ?,
              list_id = COALESCE(?, list_id),
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
    ).bind(row.name, row.url, row.image_url, row.price_cents, row.notes, row.priority, row.kind, row.list_id, itemMatch[1]).run();
    if (!r.meta.changes) throw new HttpError(404, "That item is gone.");
    return json({ ok: true });
  }
  if (itemMatch && method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM claims WHERE item_id = ?").bind(itemMatch[1]),
      env.DB.prepare("DELETE FROM items WHERE id = ?").bind(itemMatch[1]),
    ]);
    return json({ ok: true });
  }

  const claimMatch = path.match(/^\/api\/claims\/([A-Za-z0-9-]{1,64})$/);
  if (claimMatch && method === "DELETE") {
    await env.DB.prepare("DELETE FROM claims WHERE item_id = ?").bind(claimMatch[1]).run();
    return json({ ok: true });
  }

  throw new HttpError(404, "Not found.");
}

// ---------------------------------------------------------------- helpers

async function body(request) {
  const text = await request.text();
  if (text.length > 20000) throw new HttpError(413, "Too big.");
  try {
    const v = JSON.parse(text || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {}
  throw new HttpError(400, "Bad JSON.");
}

function validToken(t) {
  return typeof t === "string" && t.length >= 20 && t.length <= 100;
}

function validListId(id) {
  return typeof id === "string" && /^[a-z0-9]{1,32}$/.test(id);
}

// Short random id for a new list. It shows up in share links (?list=...), and is
// unguessable, though a private list stays private even if someone has its id.
function newListId() {
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map((x) => a[x % a.length]).join("");
}

async function publicList(env, id) {
  if (!validListId(id)) return null;
  return env.DB.prepare("SELECT * FROM lists WHERE id = ? AND is_private = 0").bind(id).first();
}

async function requireList(env, id) {
  const ok = validListId(id) && await env.DB.prepare("SELECT 1 FROM lists WHERE id = ?").bind(id).first();
  if (!ok) throw new HttpError(400, "That list doesn't exist any more.");
}

function outList(r) {
  const o = { id: r.id, name: r.name, private: !!r.is_private, main: !!r.is_main };
  if ("item_count" in r) o.item_count = r.item_count;
  return o;
}

function cleanList(b) {
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 80) throw new HttpError(400, "Give the list a name (up to 80 characters).");
  return { name, is_private: b.private === true ? 1 : 0 };
}

function outItem(r) {
  const o = {
    id: r.id, list_id: r.list_id, name: r.name, url: r.url, image_url: r.image_url ?? null, notes: r.notes,
    priority: r.priority, kind: r.kind, created_at: r.created_at,
    price: r.price_cents == null ? null : r.price_cents / 100,
  };
  if ("mine" in r) o.mine = !!r.mine;
  return o;
}

function cleanItem(b) {
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 200) throw new HttpError(400, "Give it a name (up to 200 characters).");
  let url = typeof b.url === "string" ? b.url.trim() : "";
  if (url) {
    if (!/^https?:\/\//i.test(url) || url.length > 2000) throw new HttpError(400, "Links need to start with https:// or http://");
  } else url = null;
  let image_url = typeof b.image_url === "string" ? b.image_url.trim() : "";
  if (image_url) {
    if (!/^https:\/\//i.test(image_url) || image_url.length > 2000) throw new HttpError(400, "Picture links need to start with https://");
  } else image_url = null;
  let price_cents = null;
  if (b.price !== null && b.price !== undefined && b.price !== "") {
    const p = Number(b.price);
    if (!Number.isFinite(p) || p < 0 || p > 1e7) throw new HttpError(400, "That price doesn't look right.");
    price_cents = Math.round(p * 100);
  }
  const notes = typeof b.notes === "string" && b.notes.trim() ? b.notes.trim() : null;
  if (notes && notes.length > 1000) throw new HttpError(400, "Notes can be up to 1000 characters.");
  const priority = [1, 2, 3].includes(Number(b.priority)) ? Number(b.priority) : 2;
  const kind = b.kind === "need" ? "need" : "want";
  // No list given: a new item goes on main, an edited one stays where it is.
  const list_id = b.list === undefined || b.list === null || b.list === "" ? null : b.list;
  return { name, url, image_url, price_cents, notes, priority, kind, list_id };
}

function ownerSecret(env) {
  const s = env.OWNER_PASSWORD;
  if (typeof s !== "string" || s.length < 16) {
    throw new HttpError(503, "Owner sign-in isn't set up yet (OWNER_PASSWORD secret missing or under 16 characters).");
  }
  return s;
}

async function isOwner(request, env) {
  const s = env.OWNER_PASSWORD;
  if (typeof s !== "string" || s.length < 16) return false;
  const raw = (request.headers.get("cookie") || "")
    .split(/;\s*/).find((c) => c.startsWith(SESSION_COOKIE + "="));
  if (!raw) return false;
  const [exp, sig] = raw.slice(SESSION_COOKIE.length + 1).split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await sign(exp, s));
}

function cookie(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

// Session signatures use a key derived from the passphrase, so changing the
// passphrase signs every existing session out.
async function sign(data, secret) {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode("wishlist-session:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

async function sha256hex(s) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time compare: hash both sides so lengths match, then compare bytes.
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(x, y);
}

function b64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
