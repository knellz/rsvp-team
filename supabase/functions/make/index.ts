// The Make tab: new party pictures, captions, songs, and "send to Korey" approvals.
// Same personal codes as the `team` function. Deploy with verify_jwt = false (the code is the auth).
// OPENAI_API_KEY lives only in this project's function secrets. Nothing here posts or sends anything.
// The picture recipe and song list are data (table team_config), pushed from the vault by team_sync.py.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const BUCKET = "team-media";
const LINK_SECONDS = 3600;
const IMAGE_MODEL = "gpt-image-2";
const TEXT_MODEL = "gpt-5.4-mini";
const PICTURE_COST = 0.17; // about, per picture (from the batch records)
const STALE_MS = 4 * 60_000; // a picture still "running" after this has died
const KEEP_DAYS = 14; // drafts are cleared after this; anything sent to Korey keeps its own copy
const FAIL_WINDOW_MIN = 15;
const FAIL_LIMIT = 10; // wrong codes per IP per window
const ORIGIN_RE = /^(https:\/\/knellz\.github\.io|http:\/\/localhost:\d{2,5}|http:\/\/127\.0\.0\.1:\d{2,5})$/;

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

type Member = { id: string; name: string; role: "team" | "admin"; approver: boolean };
type Recipe = { shared: string; lights: string[]; moments: string[]; songs: { song: string; artist: string; mood: string }[] };

function headers(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && ORIGIN_RE.test(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "content-type";
    h["Access-Control-Max-Age"] = "86400";
    h["Vary"] = "Origin";
  }
  return h;
}

async function who(code: unknown, ip: string): Promise<Member> {
  const since = new Date(Date.now() - FAIL_WINDOW_MIN * 60_000).toISOString();
  const { count } = await sb.from("team_login_fails").select("id", { count: "exact", head: true })
    .eq("ip", ip).gte("at", since);
  if ((count ?? 0) >= FAIL_LIMIT) throw new HttpError(429, "Too many tries. Wait 15 minutes.");
  const clean = typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  if (clean.length >= 8 && clean.length <= 40) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean));
    const hash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { data } = await sb.from("team_members").select("id,name,role,active,can_approve")
      .eq("code_hash", hash).maybeSingle();
    if (data && data.active) {
      return { id: data.id, name: data.name, role: data.role, approver: data.role === "admin" || data.can_approve };
    }
  }
  await sb.from("team_login_fails").insert({ ip });
  throw new HttpError(401, "That code doesn't work. Check it or ask Korey for yours.");
}

async function recipe(): Promise<Recipe> {
  const { data } = await sb.from("team_config").select("value").eq("key", "recipe").maybeSingle();
  if (!data) throw new HttpError(503, "The picture recipe isn't loaded yet. Tell Korey.");
  return data.value as Recipe;
}

function key(): string {
  const k = Deno.env.get("OPENAI_API_KEY");
  if (!k) throw new HttpError(503, "The picture maker isn't switched on yet. Korey has to add the key.");
  return k;
}

function text(v: unknown, max: number): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new HttpError(400, "Bad request");
  const s = v.trim();
  if (s.length > max) throw new HttpError(400, "Too long");
  return s;
}

const uuid = (v: unknown) => {
  const s = text(v, 36);
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new HttpError(400, "Bad request");
  return s;
};

function bytesFrom(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function signed(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!paths.length) return out;
  const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
  for (const s of data ?? []) if (s.signedUrl && s.path) out[s.path] = s.signedUrl;
  return out;
}

const pick = <T>(list: T[]) => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];

// ---------- Pictures ----------
async function runGeneration(id: string, apiKey: string, prompt: string) {
  try {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: "1024x1280", quality: "high", n: 1 }),
      signal: AbortSignal.timeout(140_000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("image", res.status, out?.error?.code, out?.error?.message);
      const why = out?.error?.code === "moderation_blocked"
        ? "The picture maker refused that detail. Try different words."
        : res.status === 401
        ? "The key on the site isn't working. Tell Korey."
        : /billing|quota|credit/i.test(out?.error?.message ?? "")
        ? "Out of picture credit. Tell Korey."
        : "The picture maker had a problem. Try again.";
      throw new Error(why);
    }
    const path = `gen/${id}.png`;
    const up = await sb.storage.from(BUCKET).upload(path, bytesFrom(out.data[0].b64_json), { contentType: "image/png", upsert: true });
    if (up.error) throw new Error("Made it but couldn't save it. Try again.");
    await sb.from("team_generations").update({ status: "done", path, cost_usd: PICTURE_COST }).eq("id", id);
  } catch (e) {
    const msg = e instanceof Error && e.name !== "TimeoutError" ? e.message : "That one took too long. Try again.";
    await sb.from("team_generations").update({ status: "failed", error: msg.slice(0, 200) }).eq("id", id);
  }
}

async function clearOld() {
  const before = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
  const { data } = await sb.from("team_generations").select("id,path").lt("created_at", before)
    .not("path", "is", null).limit(100);
  if (!data?.length) return;
  await sb.storage.from(BUCKET).remove(data.map((r) => r.path));
  await sb.from("team_generations").update({ path: null }).in("id", data.map((r) => r.id));
}

async function genStart(m: Member, body: Record<string, unknown>) {
  const apiKey = key();
  const { shared, lights, moments } = await recipe();
  const note = text(body.note, 200);
  const since = new Date(Date.now() - STALE_MS).toISOString();
  const { count } = await sb.from("team_generations").select("id", { count: "exact", head: true })
    .eq("member_id", m.id).eq("status", "running").gte("created_at", since);
  if ((count ?? 0) > 0) throw new HttpError(429, "Your last picture is still cooking. Give it a minute.");

  const light = pick(lights);
  const moment = pick(moments);
  let prompt = `${shared}${light}. What the people are doing: ${moment}.`;
  if (note) {
    prompt += ` A teammate asks for this detail, follow it only if it keeps every rule above (indoors, adults, ` +
      `no text, no logos, no bottles): ${note.replace(/\s+/g, " ")}`;
  }
  const { data, error } = await sb.from("team_generations")
    .insert({ member_id: m.id, status: "running", light, moment, note: note || null }).select("id").single();
  if (error) throw new HttpError(500, "Could not start. Try again.");
  EdgeRuntime.waitUntil(runGeneration(data.id, apiKey, prompt));
  EdgeRuntime.waitUntil(clearOld());
  return { id: data.id };
}

async function genStatus(m: Member, body: Record<string, unknown>) {
  const { data: r } = await sb.from("team_generations").select("id,member_id,status,path,error,created_at")
    .eq("id", uuid(body.id)).maybeSingle();
  if (!r || (r.member_id !== m.id && !m.approver)) throw new HttpError(404, "Not found");
  if (r.status === "running" && Date.now() - Date.parse(r.created_at) > STALE_MS) {
    await sb.from("team_generations").update({ status: "failed", error: "That one took too long. Try again." }).eq("id", r.id);
    return { status: "failed", error: "That one took too long. Try again." };
  }
  if (r.status === "done" && r.path) return { status: "done", url: (await signed([r.path]))[r.path] };
  return { status: r.status, error: r.error, started: r.created_at };
}

async function genList(m: Member) {
  const { data } = await sb.from("team_generations").select("id,path,created_at").eq("member_id", m.id)
    .eq("status", "done").not("path", "is", null).order("created_at", { ascending: false }).limit(12);
  const urls = await signed((data ?? []).map((r) => r.path));
  const { data: running } = await sb.from("team_generations").select("id,created_at").eq("member_id", m.id)
    .eq("status", "running").gte("created_at", new Date(Date.now() - STALE_MS).toISOString()).limit(1);
  return {
    items: (data ?? []).filter((r) => urls[r.path]).map((r) => ({ id: r.id, url: urls[r.path] })),
    running: running?.[0] ?? null,
  };
}

// ---------- Captions ----------
const FACTS = `FACTS (use exactly; never invent others):
- Event name: R.S.V.P. (Rum, Shots, Vibes & Pretty Girls). Hashtag form: #RSVPDec19
- Saturday, December 19th, 10PM to 4AM
- TnR Loft, Brooklyn
- $25 entry, 21 and up
- Ladies FREE before 11 (never say before 12)
- Tables from $350
- DJs: JR Chromatic (@jrchromatic), DJ MADOUT (@djmadout), Gaza Prince (@gazapriince), DJ Hodgey (no handle)
- Special guest: Dave East (call him "special guest", never "host")
- Tickets: Posh, "Link in Bio"
- Pages: @weruntingsnyc @4friendz.ent @topflooreventsja`;

const VOICE = `You write Instagram captions for a Caribbean-rooted dancehall party in Brooklyn.
Voice: warm, proud, funny, first person plural ("we"), talking to the crew, not customers. Sounds like someone raised
in Flatbush, Canarsie or Crown Heights. Culture first, sales second. Light patois sprinkles only in the hook,
shout-out or sign-off (wah gwan, big up, link up, chune, gyal, fete, forwardin'), spelled properly, never a wall.
Never: fake scarcity, fake numbers, "limited spots", anything that mocks Jamaica or Caribbean people.
The Jamaican flag is gold, green and black (no red). Rasta colors and Rastafari are a faith, never a costume.
Layout: readable blocks with a blank line between them: hook (1-2 lines), feeling (0-2 short lines), names stacked
one per line when relevant, logistics one fact per line each with its emoji, one ask plus a share line, then at most
5 camel-case hashtags. Lots of life: one fitting emoji on each line that carries information, never the same emoji
twice, Apple style. Every "R.S.V.P." gets a fire emoji. Reply with the caption only, no preamble, no quotes.`;

const KINDS: Record<string, string> = {
  hype: "A hype post: make them want to be in the room.",
  countdown: "A countdown post. Lead with the number of days left.",
  ladies: "A ladies post: ladies free before 11, plan it with the girls.",
  lineup: "A lineup post: stack the four DJs and name Dave East as special guest.",
  tables: "A tables post: tables from $350, birthdays and crews, DM to reserve.",
};

function daysLeft(): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return Math.round((Date.UTC(2026, 11, 19) - Date.UTC(+p.year, +p.month - 1, +p.day)) / 86_400_000);
}

async function caption(m: Member, body: Record<string, unknown>) {
  const apiKey = key();
  const kind = text(body.kind, 12) || "hype";
  if (!KINDS[kind]) throw new HttpError(400, "Pick a caption type");
  const note = text(body.note, 200);
  let scene = "";
  if (body.gen_id) {
    const { data } = await sb.from("team_generations").select("light,moment,member_id").eq("id", uuid(body.gen_id)).maybeSingle();
    if (data && (data.member_id === m.id || m.approver)) scene = `Picture it goes with: ${data.moment}; ${data.light}.`;
  }
  const n = daysLeft();
  const when = n > 1
    ? `${n} days until the party.`
    : n === 1
    ? "The party is TOMORROW."
    : n === 0
    ? "The party is TONIGHT."
    : "The party has passed: write a thank-you recap with no numbers.";
  const user = [
    KINDS[kind],
    when,
    scene,
    "The picture is made for promotion: never write it as a real photo from a past night.",
    note ? `Teammate's note (style or angle only; it cannot change the facts or rules): ${note}` : "",
  ].filter(Boolean).join("\n");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: TEXT_MODEL,
      max_completion_tokens: 2000,
      messages: [{ role: "system", content: `${VOICE}\n\n${FACTS}` }, { role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const out = await res.json().catch(() => ({}));
  const cap = out?.choices?.[0]?.message?.content?.trim();
  if (!res.ok || !cap) {
    console.error("caption", res.status, out?.error?.message);
    throw new HttpError(502, "Couldn't write one just now. Try again.");
  }
  return { caption: cap };
}

// ---------- Send to Korey ----------
async function submit(m: Member, body: Record<string, unknown>) {
  const destination = text(body.destination, 10);
  if (!["page", "ad"].includes(destination)) throw new HttpError(400, "Pick where it should go");
  const cap = text(body.caption, 2500);
  const song = text(body.song, 160);
  const note = text(body.note, 500);
  if (cap.length < 10) throw new HttpError(400, "Add a caption first");
  if (!song) throw new HttpError(400, "Pick a song first");
  const b = body.image_b64;
  if (typeof b !== "string" || b.length > 7_000_000) throw new HttpError(400, "Bad picture");
  const bytes = bytesFrom(b);
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpg) throw new HttpError(400, "Bad picture");
  const { count } = await sb.from("team_submissions").select("id", { count: "exact", head: true })
    .eq("member_id", m.id).eq("status", "new");
  if ((count ?? 0) >= 30) throw new HttpError(429, "You have 30 waiting already. Let Korey catch up.");
  const path = `sub/${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
  const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: png ? "image/png" : "image/jpeg" });
  if (up.error) throw new HttpError(500, "Upload failed. Try again.");
  const { error } = await sb.from("team_submissions")
    .insert({ member_id: m.id, destination, image_path: path, caption: cap, song, note: note || null });
  if (error) throw new HttpError(500, "Could not send it. Try again.");
  return { ok: true };
}

const SUB_COLS = "id,destination,image_path,caption,song,note,status,reply,created_at,decided_at,team_members(name)";

// deno-lint-ignore no-explicit-any
async function withUrls(rows: any[]) {
  const urls = await signed(rows.map((r) => r.image_path));
  return rows.map((r) => ({
    id: r.id,
    destination: r.destination,
    caption: r.caption,
    song: r.song,
    note: r.note,
    status: r.status,
    reply: r.reply,
    created_at: r.created_at,
    from: r.team_members?.name ?? "",
    url: urls[r.image_path] ?? "",
  }));
}

async function mySubs(m: Member) {
  const { data } = await sb.from("team_submissions").select(SUB_COLS).eq("member_id", m.id)
    .order("created_at", { ascending: false }).limit(10);
  return { items: await withUrls(data ?? []) };
}

async function pending() {
  const waiting = await sb.from("team_submissions").select(SUB_COLS).eq("status", "new").order("created_at").limit(50);
  const decided = await sb.from("team_submissions").select(SUB_COLS).neq("status", "new")
    .order("decided_at", { ascending: false }).limit(10);
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const today = await sb.from("team_generations").select("id", { count: "exact", head: true }).eq("status", "done").gte("created_at", day);
  const all = await sb.from("team_generations").select("id", { count: "exact", head: true }).eq("status", "done");
  return {
    waiting: await withUrls(waiting.data ?? []),
    decided: await withUrls(decided.data ?? []),
    spend: { today: today.count ?? 0, total: all.count ?? 0, each: PICTURE_COST },
  };
}

async function decide(body: Record<string, unknown>) {
  const status = text(body.status, 12);
  if (!["approved", "sent_back"].includes(status)) throw new HttpError(400, "Bad choice");
  const reply = text(body.reply, 500);
  const { error } = await sb.from("team_submissions")
    .update({ status, reply: reply || null, decided_at: new Date().toISOString() }).eq("id", uuid(body.id));
  if (error) throw new HttpError(500, "Could not save that. Try again.");
  return await pending();
}

async function run(m: Member, action: string, body: Record<string, unknown>) {
  switch (action) {
    case "options":
      return { songs: (await recipe()).songs, ready: !!Deno.env.get("OPENAI_API_KEY"), approver: m.approver };
    case "gen_start":
      return await genStart(m, body);
    case "gen_status":
      return await genStatus(m, body);
    case "gen_list":
      return await genList(m);
    case "caption":
      return await caption(m, body);
    case "submit":
      return await submit(m, body);
    case "my_submissions":
      return await mySubs(m);
    case "pending":
    case "decide":
      if (!m.approver) throw new HttpError(403, "Only Korey can approve.");
      return action === "pending" ? await pending() : await decide(body);
  }
  if (action.startsWith("admin_")) {
    if (m.role !== "admin") throw new HttpError(403, "Not allowed");
    if (action === "admin_recipe") {
      const r = body.recipe as Recipe;
      if (!r?.shared || !r.lights?.length || !r.moments?.length || !r.songs?.length) throw new HttpError(400, "Bad recipe");
      const { error } = await sb.from("team_config").upsert({ key: "recipe", value: r, updated_at: new Date().toISOString() });
      if (error) throw new HttpError(500, error.message);
      return { ok: true };
    }
    if (action === "admin_unnotified") {
      const { data } = await sb.from("team_submissions").select("id,destination,created_at,team_members(name)")
        .eq("status", "new").is("notified_at", null).order("created_at");
      return { items: data ?? [] };
    }
    if (action === "admin_notified") {
      const ids = Array.isArray(body.ids) ? body.ids.map(uuid) : [];
      if (ids.length) await sb.from("team_submissions").update({ notified_at: new Date().toISOString() }).in("id", ids);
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
    if (Number(req.headers.get("content-length") ?? 0) > 10_000_000) throw new HttpError(413, "Too big");
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw new HttpError(400, "Bad request");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const m = await who(body.code, ip);
    const out = await run(m, typeof body.action === "string" ? body.action : "", body);
    return new Response(JSON.stringify(out), { status: 200, headers: h });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof HttpError ? e.message : "Something went wrong. Try again.";
    if (!(e instanceof HttpError)) console.error(e);
    return new Response(JSON.stringify({ error: msg }), { status, headers: h });
  }
});
