// R.S.V.P. Team Kit: the Make tab and Korey's approval screen.
// Pictures are made by the `make` function; the words on the picture are drawn here in the browser,
// so changing them is instant and free. Text from the server is only ever set with textContent.
(() => {
  "use strict";
  const API = "https://bdvkuskctthhdcejtxja.supabase.co/functions/v1/make";
  const CODE = "rsvp_team_code";
  const DRAFT = "rsvp_make";
  const LINK = "https://posh.vip/e/rsvp-rumshotsvibesand-pretty-girls";
  const W = 1080, H = 1350, M = 70;
  const PINK = "#ff2d95", WHITE = "#fff", BLACK = "#000";

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // The words that can go on a picture. strips: [line, size]. box: heading + lines.
  const WORDS = {
    none: { label: "Logo only" },
    date: {
      label: "Date & place",
      strips: [["SAT DEC 19", 100], ["TNR LOFT · BROOKLYN", 58], ["10PM – 4AM · 21+", 58]],
      box: ["SAT DEC 19", ["10PM – 4AM · TNR LOFT, BROOKLYN", "$25 · 21+ · LADIES FREE BEFORE 11"]],
    },
    ladies: {
      label: "Ladies free",
      strips: [["LADIES FREE", 118], ["BEFORE 11", 118], ["SAT DEC 19 · TNR LOFT", 52]],
      box: ["LADIES FREE BEFORE 11", ["SAT DEC 19 · 10PM – 4AM", "TNR LOFT, BROOKLYN · 21+"]],
    },
    djs: {
      label: "DJs",
      strips: [["MUSIC BY", 54], ["JR CHROMATIC · DJ MADOUT", 66], ["GAZA PRINCE · DJ HODGEY", 66], ["SAT DEC 19", 54]],
      box: ["FOUR DJS", ["JR CHROMATIC · DJ MADOUT", "GAZA PRINCE · DJ HODGEY", "SAT DEC 19 · TNR LOFT"]],
    },
    tables: {
      label: "Tables",
      strips: [["TABLES FROM $350", 96], ["BIRTHDAYS & CREWS", 58], ["SAT DEC 19 · TNR LOFT", 52]],
      box: ["TABLES FROM $350", ["BIRTHDAYS AND CREWS", "SAT DEC 19 · LINK IN BIO"]],
    },
    custom: { label: "My words" },
  };
  const STYLES = { strips: "Pink strips", box: "Black box" };
  const KINDS = { hype: "Hype", countdown: "Countdown", ladies: "Ladies", lineup: "Lineup", tables: "Tables" };
  const SUB = { new: "Waiting on Korey", approved: "Approved", sent_back: "Sent back" };
  const WHERE = { page: "Our pages", ad: "Our ads" };

  const state = {
    ready: false, approver: false, songs: [], base: null, blob: null, polling: 0, view: "make",
    draft: { genId: null, words: "date", style: "strips", custom: "", kind: "hype", caption: "", mood: "Any", song: "" },
  };

  async function call(action, extra = {}) {
    let res;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, code: localStorage.getItem(CODE) || "", ...extra }),
      });
    } catch {
      throw new Error("No connection. Check your signal and try again.");
    }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(out.error || "Something went wrong. Try again."), { status: res.status });
    return out;
  }

  const save = () => localStorage.setItem(DRAFT, JSON.stringify(state.draft));
  const toast = (t) => window.Kit.toast(t);
  function msg(id, text, kind) {
    const n = $(id);
    n.textContent = text || "";
    n.className = "msg" + (kind ? " " + kind : "");
  }

  // ---------- Views ----------
  function show(view) {
    state.view = view;
    for (const v of ["make", "kit", "approve"]) $("view-" + v).hidden = v !== view;
    for (const b of document.querySelectorAll(".view-btn")) b.setAttribute("aria-selected", String(b.dataset.view === view));
    if (view === "approve") loadPending();
  }

  // ---------- Drawing ----------
  const logo = new Image();
  const HERE = document.currentScript ? document.currentScript.src : location.href;
  const logoReady = new Promise((r) => { logo.onload = r; logo.onerror = r; logo.src = new URL("logo-mark.png", HERE).href; });
  const fontReady = () => document.fonts.load('100px "Anton"');

  // Same fix as the agents' pictures: pull down bright whites in the lower part of the frame.
  function tame(ctx) {
    const top = Math.round(H * 0.55);
    const img = ctx.getImageData(0, top, W, H - top);
    const d = img.data;
    for (let y = 0; y < H - top; y++) {
      const t = Math.min(1, Math.max(0, ((y + top) / H - 0.55) / 0.25));
      if (!t) continue;
      for (let i = y * W * 4, end = i + W * 4; i < end; i += 4) {
        for (let c = 0; c < 3; c++) {
          const v = d[i + c];
          if (v > 150) d[i + c] = v - (v - 150) * 0.6 * t;
        }
      }
    }
    ctx.putImageData(img, 0, top);
  }

  const font = (ctx, size) => { ctx.font = `${size}px "Anton", sans-serif`; };
  function fit(ctx, text, size, max) {
    font(ctx, size);
    while (size > 30 && ctx.measureText(text).width > max) { size -= 4; font(ctx, size); }
    return size;
  }

  function drawStrips(ctx, lines) {
    const pad = 16, gap = 14;
    const rows = lines.map(([text, size]) => {
      const s = fit(ctx, text, size, W - 2 * M - 2 * pad);
      const m = ctx.measureText(text);
      return { text, size: s, w: m.width, up: m.actualBoundingBoxAscent, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent };
    });
    const total = rows.reduce((n, r) => n + r.h + 2 * pad + gap, -gap);
    let y = H - M - total;
    const shade = ctx.createLinearGradient(0, H * 0.35, 0, H);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.5, "rgba(0,0,0,.24)");
    shade.addColorStop(1, "rgba(0,0,0,.59)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, H * 0.35, W, H * 0.65);
    for (const r of rows) {
      ctx.fillStyle = PINK;
      ctx.fillRect(M, y, r.w + 2 * pad, r.h + 2 * pad);
      font(ctx, r.size);
      ctx.fillStyle = BLACK;
      ctx.fillText(r.text, M + pad, y + pad + r.up);
      y += r.h + 2 * pad + gap;
    }
    // one pink star, top right
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? 31 : 70;
      ctx.lineTo(W - 150 + rad * Math.cos(a), 200 + rad * Math.sin(a));
    }
    ctx.closePath();
    ctx.fillStyle = PINK;
    ctx.fill();
  }

  function drawBox(ctx, heading, lines) {
    const x0 = M, x1 = W - M, y1 = H - M;
    const head = fit(ctx, heading, 92, x1 - x0 - 80);
    const body = Math.min(40, ...lines.map((l) => fit(ctx, l, 40, x1 - x0 - 80)));
    const y0 = y1 - (head + lines.length * 50 + 90);
    ctx.fillStyle = BLACK;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.lineWidth = 6;
    ctx.strokeStyle = PINK;
    ctx.strokeRect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6);
    font(ctx, head);
    ctx.fillStyle = PINK;
    ctx.fillText(heading, x0 + 40, y0 + 30 + head);
    font(ctx, body);
    ctx.fillStyle = WHITE;
    lines.forEach((l, i) => ctx.fillText(l, x0 + 40, y0 + 30 + head + 62 + i * 50));
  }

  async function draw() {
    const canvas = $("m-canvas");
    const empty = !state.base;
    $("m-empty").hidden = !empty;
    $("m-save").disabled = empty;
    $("m-send").disabled = empty;
    if (empty) { state.blob = null; canvas.getContext("2d").clearRect(0, 0, W, H); return; }
    await Promise.all([logoReady, fontReady()]);
    const ctx = canvas.getContext("2d");
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(state.base, 0, 0, W, H);
    tame(ctx);
    ctx.textBaseline = "alphabetic";
    const d = state.draft;
    let w = WORDS[d.words] || WORDS.none;
    if (d.words === "custom") {
      const line = d.custom.trim().toUpperCase();
      w = line ? { strips: [[line, 100], ["SAT DEC 19 · TNR LOFT", 52]], box: [line, ["SAT DEC 19 · TNR LOFT, BROOKLYN"]] } : {};
    }
    if (d.style === "box" && w.box) drawBox(ctx, w.box[0], w.box[1]);
    else if (w.strips) drawStrips(ctx, w.strips);
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(logo, M, M, 320, Math.round((320 * logo.height) / logo.width));
    ctx.globalCompositeOperation = "source-over";
    canvas.toBlob((b) => { state.blob = b; }, "image/png");
  }

  async function useBase(url, genId) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("Couldn't load that picture. Try again.");
    state.base = await createImageBitmap(await r.blob());
    state.draft.genId = genId;
    save();
    await draw();
    markRecent();
  }

  // ---------- Pictures ----------
  function waiting(on, started) {
    $("m-wait").hidden = !on;
    $("m-new").disabled = on;
    $("m-new").textContent = on ? "Making it…" : state.base ? "New picture" : "Make a picture";
    clearInterval(state.tick);
    if (!on) return;
    $("m-empty").hidden = true;
    const t0 = started ? Date.parse(started) : Date.now();
    const paint = () => { $("m-secs").textContent = `${Math.max(0, Math.round((Date.now() - t0) / 1000))}s · usually about 2 minutes`; };
    paint();
    state.tick = setInterval(paint, 1000);
  }

  async function poll(id, started) {
    const run = ++state.polling;
    waiting(true, started);
    let misses = 0;
    while (run === state.polling) {
      await new Promise((r) => setTimeout(r, 4000));
      if (run !== state.polling) return;
      try {
        const s = await call("gen_status", { id });
        misses = 0;
        if (s.status === "done") {
          await useBase(s.url, id);
          waiting(false);
          msg("m-msg", "Done. Look at hands and faces before you use it.", "ok");
          loadRecent();
          return;
        }
        if (s.status === "failed") throw Object.assign(new Error(s.error || "That didn't work. Try again."), { final: true });
      } catch (e) {
        if (!e.final && ++misses < 5) continue;
        waiting(false);
        draw();
        msg("m-msg", e.message, "err");
        return;
      }
    }
  }

  async function newPicture() {
    msg("m-msg", "");
    $("m-new").disabled = true;
    try {
      const out = await call("gen_start", { note: $("m-note").value.trim() });
      poll(out.id);
    } catch (e) {
      $("m-new").disabled = false;
      msg("m-msg", e.message, "err");
    }
  }

  function markRecent() {
    for (const b of $("m-recent").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.id === state.draft.genId));
  }
  async function loadRecent() {
    const out = await call("gen_list");
    $("m-recent-h").hidden = !out.items.length;
    $("m-recent").replaceChildren(...out.items.map((it) => {
      const b = el("button", "recent-b");
      b.type = "button";
      b.dataset.id = it.id;
      b.setAttribute("aria-label", "Use this picture");
      const img = new Image();
      img.alt = "";
      img.loading = "lazy";
      img.src = it.url;
      b.append(img);
      b.addEventListener("click", () => useBase(it.url, it.id).catch((e) => msg("m-msg", e.message, "err")));
      return b;
    }));
    markRecent();
    return out;
  }

  // ---------- Choice chips ----------
  function chips(box, options, current, onPick) {
    box.replaceChildren(...Object.entries(options).map(([key, label]) => {
      const b = el("button", "pick", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(key === current));
      b.addEventListener("click", () => {
        for (const o of box.children) o.setAttribute("aria-pressed", String(o === b));
        onPick(key);
      });
      return b;
    }));
  }

  // ---------- Caption and song ----------
  async function writeCaption() {
    msg("m-cap-msg", "");
    $("m-write").disabled = true;
    $("m-write").textContent = "Writing…";
    try {
      const extra = { kind: state.draft.kind, note: $("m-note").value.trim() };
      if (state.draft.genId) extra.gen_id = state.draft.genId;
      const out = await call("caption", extra);
      $("m-cap").value = state.draft.caption = out.caption;
      save();
    } catch (e) {
      msg("m-cap-msg", e.message, "err");
    } finally {
      $("m-write").disabled = false;
      $("m-write").textContent = state.draft.caption ? "Write another" : "Write caption";
    }
  }

  function paintSong() {
    const s = state.draft.song;
    $("m-song").textContent = s || "No song yet";
    $("m-song").classList.toggle("none", !s);
    $("m-another").textContent = s ? "Another" : "Pick one";
  }
  function pickSong() {
    const mood = state.draft.mood;
    const list = state.songs.filter((s) => mood === "Any" || s.mood === mood)
      .map((s) => `${s.song} · ${s.artist}`).filter((s) => s !== state.draft.song);
    if (!list.length) return;
    state.draft.song = list[Math.floor(Math.random() * list.length)];
    save();
    paintSong();
  }

  // ---------- Save, copy, send ----------
  function saveBlob(blob, name) {
    const file = new File([blob], name, { type: blob.type || "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { toast("Couldn't copy. Press and hold to select it."); }
  }
  const b64 = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });

  async function send() {
    const caption = $("m-cap").value.trim();
    if (!state.blob) return msg("m-send-msg", "Make a picture first.", "err");
    if (caption.length < 10) return msg("m-send-msg", "Add a caption first (step 3).", "err");
    if (!state.draft.song) return msg("m-send-msg", "Pick a song first (step 4).", "err");
    $("m-send").disabled = true;
    $("m-send").textContent = "Sending…";
    try {
      await call("submit", {
        destination: $("m-where").value, caption, song: state.draft.song,
        note: $("m-sendnote").value.trim(), image_b64: await b64(state.blob),
      });
      $("m-sendnote").value = "";
      msg("m-send-msg", "Sent to Korey. Nothing posts until he says yes.", "ok");
      loadSubs();
    } catch (e) {
      msg("m-send-msg", e.message, "err");
    } finally {
      $("m-send").disabled = false;
      $("m-send").textContent = "Send to Korey";
    }
  }

  async function loadSubs() {
    const { items } = await call("my_submissions");
    const ol = $("m-subs");
    if (!items.length) return ol.replaceChildren();
    ol.replaceChildren(el("li", "reqs-h", "What you sent"), ...items.map((s) => {
      const li = el("li", "req sub-row");
      const img = new Image();
      img.alt = "";
      img.src = s.url;
      const text = el("div");
      const top = el("div", "req-top");
      top.append(el("span", null, WHERE[s.destination]), el("span", "pill " + (s.status === "approved" ? "done" : s.status === "new" ? "new" : "seen"), SUB[s.status]));
      text.append(top, el("div", "sub-first", s.caption.split("\n")[0]));
      if (s.reply) text.append(el("div", "req-note", s.reply));
      li.append(img, text);
      return li;
    }));
  }

  // ---------- Korey's approvals ----------
  function card(s, decidedAlready) {
    const c = el("article", "ap");
    const img = new Image();
    img.alt = "Picture waiting for approval";
    img.src = s.url;
    const side = el("div", "ap-side");
    const when = new Date(s.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    side.append(el("div", "ap-who", `${s.from} · for ${WHERE[s.destination].toLowerCase()}`), el("div", "ap-when", when));
    if (s.note) side.append(el("div", "req-note", `Their note: ${s.note}`));
    side.append(el("pre", "ap-cap", s.caption), el("div", "ap-song", `Song: ${s.song}`));
    const row = el("div", "ap-row");
    const btn = (label, cls, fn) => {
      const b = el("button", "btn " + cls, label);
      b.type = "button";
      b.addEventListener("click", () => fn(b));
      row.append(b);
      return b;
    };
    if (!decidedAlready) {
      const why = el("input", "field");
      why.placeholder = "What should they change?";
      why.maxLength = 500;
      why.hidden = true;
      btn("Approve", "btn-pink", (b) => decide(b, s.id, "approved", ""));
      btn("Send back", "btn-ghost", (b) => {
        if (why.hidden) { why.hidden = false; why.focus(); return; }
        decide(b, s.id, "sent_back", why.value.trim());
      });
      side.append(why, row);
    } else {
      side.append(el("div", "pill " + (s.status === "approved" ? "done" : "seen"), SUB[s.status]));
      if (s.status === "approved") {
        // fetched up front so the share sheet can open straight from the tap
        let blob = null;
        fetch(s.url).then((r) => r.blob()).then((b) => { blob = b; }).catch(() => {});
        btn("Save picture", "btn-pink", () => (blob ? saveBlob(blob, "RSVP-approved.png") : toast("Still loading. Tap again.")));
        btn("Copy caption", "btn-ghost", () => copy(s.caption, "Caption copied"));
        side.append(row);
      }
    }
    c.append(img, side);
    return c;
  }

  function paintPending(p) {
    $("a-count").textContent = p.waiting.length ? String(p.waiting.length) : "";
    $("a-spend").textContent = `Pictures made: ${p.spend.today} in the last 24 hours, ${p.spend.total} in all (about $${(p.spend.total * p.spend.each).toFixed(2)}).`;
    $("a-list").replaceChildren(...(p.waiting.length
      ? p.waiting.map((s) => card(s, false))
      : [el("div", "empty", "Nothing waiting on you.")]));
    $("a-done-h").hidden = !p.decided.length;
    $("a-done").replaceChildren(...p.decided.map((s) => card(s, true)));
  }
  async function loadPending() {
    try { paintPending(await call("pending")); }
    catch (e) { $("a-list").replaceChildren(el("div", "empty", e.message)); }
  }
  async function decide(button, id, status, reply) {
    button.disabled = true;
    try {
      paintPending(await call("decide", { id, status, reply }));
      toast(status === "approved" ? "Approved" : "Sent back");
    } catch (e) {
      button.disabled = false;
      toast(e.message);
    }
  }

  // ---------- Start ----------
  async function start() {
    try { Object.assign(state.draft, JSON.parse(localStorage.getItem(DRAFT) || "{}")); } catch {}
    const d = state.draft;
    chips($("m-words"), Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, v.label])), d.words, (k) => {
      d.words = k; $("m-custom").hidden = k !== "custom"; save(); draw();
    });
    chips($("m-style"), STYLES, d.style, (k) => { d.style = k; save(); draw(); });
    chips($("m-kind"), KINDS, d.kind, (k) => { d.kind = k; save(); });
    $("m-custom").value = d.custom;
    $("m-custom").hidden = d.words !== "custom";
    $("m-cap").value = d.caption;
    paintSong();
    draw();

    const options = await call("options");
    state.songs = options.songs;
    state.approver = options.approver;
    const moods = ["Any", ...new Set(options.songs.map((s) => s.mood))];
    chips($("m-mood"), Object.fromEntries(moods.map((m) => [m, m])), d.mood, (k) => { d.mood = k; d.song = ""; save(); pickSong(); });
    if (!options.ready) msg("m-msg", "The picture maker isn't switched on yet. Korey has to add the key.", "err");
    if (state.approver) {
      $("view-btn-approve").hidden = false;
      call("pending").then(paintPending).catch(() => {});
      if (location.hash === "#approvals") show("approve");
    }
    const list = await loadRecent();
    if (list.running) poll(list.running.id, list.running.created_at);
    else {
      const mine = list.items.find((i) => i.id === d.genId) || list.items[0];
      if (mine) await useBase(mine.url, mine.id);
    }
    waiting(!!list.running, list.running?.created_at);
    loadSubs();
  }

  for (const b of document.querySelectorAll(".view-btn")) b.addEventListener("click", () => show(b.dataset.view));
  $("m-new").addEventListener("click", newPicture);
  $("m-custom").addEventListener("input", (e) => { state.draft.custom = e.target.value; save(); draw(); });
  $("m-write").addEventListener("click", writeCaption);
  $("m-cap").addEventListener("input", (e) => { state.draft.caption = e.target.value; save(); });
  $("m-another").addEventListener("click", pickSong);
  $("m-save").addEventListener("click", () => state.blob && saveBlob(state.blob, "RSVP-post.png"));
  $("m-copy").addEventListener("click", () => copy($("m-cap").value, "Caption copied"));
  $("m-link").addEventListener("click", () => copy(LINK, "Ticket link copied"));
  $("m-send").addEventListener("click", send);
  setInterval(() => {
    if (state.approver && !document.hidden) call("pending").then((p) => {
      if (state.view === "approve" && !$("a-list").contains(document.activeElement)) paintPending(p);
      else $("a-count").textContent = p.waiting.length ? String(p.waiting.length) : "";
    }).catch(() => {});
  }, 60000);

  let started = false;
  const go = () => {
    if (started) return;
    started = true;
    start().catch((e) => msg("m-msg", e.message, "err"));
  };
  document.addEventListener("kit:in", go);
  if (window.Kit?.signedIn) go();
})();
