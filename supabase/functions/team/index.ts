// RSVP team page backend. One function, called by the team site (team actions) and by the
// laptop sync script (admin actions). Teammates hold a personal access code; the function checks
// its sha256 against team_members. The service role key is injected by Supabase and never leaves
// this function. Deploy with verify_jwt = false (the access code is the auth).
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const BUCKET = "team-media";
const LINK_SECONDS = 3600;
const FAIL_WINDOW_MIN = 15;
const FAIL_LIMIT = 10; // wrong codes per IP per window
const REQ_PER_DAY = 10; // picture requests per teammate per 24 hours
const ORIGIN_RE =
  /^(https:\/\/knellz\.github\.io|https:\/\/rsvp-team[a-z0-9-]*\.vercel\.app|http:\/\/localhost:\d{2,5}|http:\/\/127\.0\.0\.1:\d{2,5})$/;
const EXTRA_ORIGINS = (Deno.env.get("TEAM_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

function headers(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && (ORIGIN_RE.test(origin) || EXTRA_ORIGINS.includes(origin))) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "content-type";
    h["Access-Control-Max-Age"] = "86400";
    h["Vary"] = "Origin";
  }
  return h;
}

const norm = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

async function sha(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function str(v: unknown, max: number): string {
  if (typeof v !== "string") throw new HttpError(400, "Bad request");
  const s = v.trim();
  if (s.length > max) throw new HttpError(400, "Too long");
  return s;
}

type Member = { id: string; name: string; role: "team" | "admin" };

async function who(code: unknown, ip: string): Promise<Member> {
  const since = new Date(Date.now() - FAIL_WINDOW_MIN * 60_000).toISOString();
  const { count } = await sb.from("team_login_fails").select("id", { count: "exact", head: true })
    .eq("ip", ip).gte("at", since);
  if ((count ?? 0) >= FAIL_LIMIT) throw new HttpError(429, "Too many tries. Wait 15 minutes.");

  const clean = typeof code === "string" ? norm(code) : "";
  if (clean.length >= 8 && clean.length <= 40) {
    const { data } = await sb.from("team_members").select("id,name,role,active")
      .eq("code_hash", await sha(clean)).maybeSingle();
    if (data && data.active) {
      sb.from("team_members").update({ last_seen: new Date().toISOString() }).eq("id", data.id).then(() => {});
      return { id: data.id, name: data.name, role: data.role };
    }
  }
  await sb.from("team_login_fails").insert({ ip });
  sb.from("team_login_fails").delete().lt("at", new Date(Date.now() - 86_400_000).toISOString()).then(() => {});
  throw new HttpError(401, "That code doesn't work. Check it or ask Korey for yours.");
}

async function myRequests(memberId: string) {
  const { data } = await sb.from("team_requests").select("id,kind,body,status,note,created_at")
    .eq("member_id", memberId).order("created_at", { ascending: false }).limit(10);
  return data ?? [];
}

async function media(m: Member) {
  const { data: rows, error } = await sb.from("team_media")
    .select("id,source_name,title,category,group_key,path,thumb_path,width,height,sort")
    .order("sort", { ascending: false });
  if (error) throw new HttpError(500, "Could not load pictures");
  const paths = (rows ?? []).flatMap((r) => [r.path, r.thumb_path]);
  const signed: Record<string, string> = {};
  for (let i = 0; i < paths.length; i += 200) {
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 200), LINK_SECONDS);
    for (const s of data ?? []) if (s.signedUrl && s.path) signed[s.path] = s.signedUrl;
  }
  const items = (rows ?? []).filter((r) => signed[r.path] && signed[r.thumb_path]).map((r) => {
    const file = r.source_name.replace(/\.[a-z]+$/i, "") + (r.path.endsWith(".png") ? ".png" : ".jpg");
    return {
      id: r.id,
      title: r.title,
      category: r.category,
      group: r.group_key,
      width: r.width,
      height: r.height,
      file,
      thumb: signed[r.thumb_path],
      full: signed[r.path],
      download: signed[r.path] + "&download=" + encodeURIComponent(file),
    };
  });
  return { member: { name: m.name }, items, requests: await myRequests(m.id), expires_in: LINK_SECONDS };
}

async function request(m: Member, body: Record<string, unknown>) {
  if (typeof body.website === "string" && body.website.length > 0) return { ok: true }; // honeypot
  const kind = str(body.kind, 10);
  if (!["new", "edit", "other"].includes(kind)) throw new HttpError(400, "Pick what you need");
  const text = str(body.text, 500);
  if (text.length < 3) throw new HttpError(400, "Say a little more");
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await sb.from("team_requests").select("id", { count: "exact", head: true })
    .eq("member_id", m.id).gte("created_at", since);
  if ((count ?? 0) >= REQ_PER_DAY) throw new HttpError(429, "That's 10 requests today. Send more tomorrow.");
  const { error } = await sb.from("team_requests").insert({ member_id: m.id, kind, body: text });
  if (error) throw new HttpError(500, "Could not send it. Try again.");
  return { ok: true, requests: await myRequests(m.id) };
}

function b64(s: unknown): { bytes: Uint8Array; type: string; ext: string } {
  if (typeof s !== "string" || s.length > 7_000_000) throw new HttpError(400, "Bad file");
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  const jpg = out[0] === 0xff && out[1] === 0xd8;
  const png = out[0] === 0x89 && out[1] === 0x50 && out[2] === 0x4e && out[3] === 0x47;
  if (!jpg && !png) throw new HttpError(400, "JPEG or PNG only");
  return { bytes: out, type: png ? "image/png" : "image/jpeg", ext: png ? "png" : "jpg" };
}

const slug = (s: string) => s.replace(/\.[a-z]+$/i, "").replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 120);

async function admin(action: string, body: Record<string, unknown>) {
  switch (action) {
    case "admin_list_media": {
      const { data } = await sb.from("team_media").select("source_name,category,title");
      return { items: data ?? [] };
    }
    case "admin_upload": {
      const source = str(body.source_name, 160);
      const category = str(body.category, 10);
      if (!["pictures", "banners", "slides"].includes(category)) throw new HttpError(400, "Bad category");
      const full = b64(body.full_b64); // the original file, stored exactly as sent
      const small = b64(body.thumb_b64);
      const path = `${category}/${slug(source)}.${full.ext}`;
      const thumb = `thumbs/${slug(source)}.${small.ext}`;
      const { data: old } = await sb.from("team_media").select("path").eq("source_name", source).maybeSingle();
      for (const [p, f] of [[path, full], [thumb, small]] as const) {
        const { error } = await sb.storage.from(BUCKET).upload(p, f.bytes, {
          contentType: f.type,
          upsert: true,
          cacheControl: "3600",
        });
        if (error) throw new HttpError(500, "Upload failed: " + error.message);
      }
      const { error } = await sb.from("team_media").upsert({
        source_name: source,
        title: str(body.title, 80),
        category,
        group_key: body.group_key ? str(body.group_key, 80) : null,
        path,
        thumb_path: thumb,
        width: Number(body.width) || null,
        height: Number(body.height) || null,
        sort: Number(body.sort) || 0,
      }, { onConflict: "source_name" });
      if (error) throw new HttpError(500, "Row failed: " + error.message);
      if (old && old.path !== path) await sb.storage.from(BUCKET).remove([old.path]);
      return { ok: true };
    }
    case "admin_remove": {
      const names = Array.isArray(body.source_names) ? body.source_names.map((n) => str(n, 160)) : [];
      if (!names.length) return { ok: true, removed: 0 };
      const { data } = await sb.from("team_media").select("path,thumb_path").in("source_name", names);
      const files = (data ?? []).flatMap((r) => [r.path, r.thumb_path]);
      if (files.length) await sb.storage.from(BUCKET).remove(files);
      await sb.from("team_media").delete().in("source_name", names);
      return { ok: true, removed: data?.length ?? 0 };
    }
    case "admin_requests": {
      const status = body.status ? str(body.status, 12) : "new";
      const { data } = await sb.from("team_requests").select("id,kind,body,status,note,created_at,team_members(name)")
        .eq("status", status).order("created_at");
      return { items: data ?? [] };
    }
    case "admin_mark": {
      const status = str(body.status, 12);
      if (!["seen", "in_progress", "done", "declined"].includes(status)) throw new HttpError(400, "Bad status");
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (body.note !== undefined) patch.note = str(body.note, 300);
      const ids = Array.isArray(body.ids) ? body.ids.map((i) => str(i, 40)) : [str(body.id, 40)];
      const { error } = await sb.from("team_requests").update(patch).in("id", ids);
      if (error) throw new HttpError(500, error.message);
      return { ok: true };
    }
    case "admin_add_member": {
      const name = str(body.name, 60);
      if (!name) throw new HttpError(400, "Name needed");
      const code = newCode();
      const { error } = await sb.from("team_members").insert({ name, role: "team", code_hash: await sha(norm(code)) });
      if (error) throw new HttpError(500, error.message);
      return { ok: true, name, code }; // shown once; only the hash is kept
    }
    case "admin_members": {
      const { data } = await sb.from("team_members").select("id,name,role,active,created_at,last_seen").order("created_at");
      return { items: data ?? [] };
    }
    case "admin_set_active": {
      const { error } = await sb.from("team_members").update({ active: body.active === true })
        .eq("id", str(body.id, 40)).neq("role", "admin");
      if (error) throw new HttpError(500, error.message);
      return { ok: true };
    }
  }
  throw new HttpError(400, "Unknown action");
}

Deno.serve(async (req) => {
  const h = headers(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers: h });
  try {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > 10_000_000) throw new HttpError(413, "Too big");
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw new HttpError(400, "Bad request");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const action = typeof body.action === "string" ? body.action : "";
    const m = await who(body.code, ip);
    let out: unknown;
    if (action === "media" || action === "login") out = await media(m);
    else if (action === "request") out = await request(m, body);
    else if (action.startsWith("admin_")) {
      if (m.role !== "admin") throw new HttpError(403, "Not allowed");
      out = await admin(action, body);
    } else throw new HttpError(400, "Unknown action");
    return new Response(JSON.stringify(out), { status: 200, headers: h });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof HttpError ? e.message : "Something went wrong. Try again.";
    if (!(e instanceof HttpError)) console.error(e);
    return new Response(JSON.stringify({ error: msg }), { status, headers: h });
  }
});
