// R.S.V.P. Team Kit. No framework, no keys in the browser: every call goes to the `team` function
// with the teammate's personal code. All page text from data is set with textContent (never innerHTML).
(() => {
  "use strict";
  const API = "https://bdvkuskctthhdcejtxja.supabase.co/functions/v1/team";
  const KEY = "rsvp_team_code";
  const PARTY = { y: 2026, m: 12, d: 19 };
  const KIT = {
    link: "https://posh.vip/e/rsvp-rumshotsvibesand-pretty-girls",
    tags: "@weruntingsnyc @4friendz.ent @topflooreventsja",
    hash: "#RSVPDec19 #BrooklynNightlife #DancehallNYC",
  };
  KIT.all = `🎟️ ${KIT.link}\n\n${KIT.tags}\n\n${KIT.hash}`;
  const STATUS = { new: "Sent", seen: "Seen", in_progress: "In the works", done: "Done", declined: "Not this time" };
  const KIND = { new: "New picture", edit: "Change one", other: "Something else" };
  const TAB_HINT = {
    pictures: "Tap a picture, then <b>Save</b>. Post it as a feed post or a Story.",
    slides: "Tap a slide, then <b>Save</b>. Slides with the same letter go together as one carousel.",
    banners: "Each banner is 3 posts that line up on the grid. Post <b>1</b> first, then <b>2</b>, then <b>3</b>.",
  };

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const state = { code: "", data: null, loadedAt: 0, tab: "pictures", list: [], idx: 0, blobs: new Map() };

  // ---------- API ----------
  async function call(action, extra = {}) {
    let res;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, code: state.code, ...extra }),
      });
    } catch {
      throw Object.assign(new Error("No connection. Check your signal and try again."), { status: 0 });
    }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(out.error || "Something went wrong. Try again."), { status: res.status });
    return out;
  }

  // ---------- Countdown (New York date) ----------
  function daysLeft() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    const today = Date.UTC(+p.year, +p.month - 1, +p.day);
    return Math.round((Date.UTC(PARTY.y, PARTY.m - 1, PARTY.d) - today) / 86400000);
  }
  function paintCount() {
    const n = daysLeft();
    const num = $("count-num"), unit = $("count-unit");
    if (n > 0) { num.textContent = String(n); unit.textContent = n === 1 ? "day" : "days"; }
    else if (n === 0) { num.textContent = "TONIGHT"; num.style.fontSize = "clamp(64px, 18vw, 120px)"; unit.parentElement.hidden = true; }
    else { num.textContent = "THANK YOU"; num.style.fontSize = "clamp(48px, 13vw, 96px)"; unit.parentElement.hidden = true; }
  }

  // ---------- Gate ----------
  function showGate(msg) {
    $("app").hidden = true;
    $("gate").hidden = false;
    $("gate-msg").textContent = msg || "";
    $("gate-msg").className = "msg" + (msg ? " err" : "");
    setTimeout(() => $("code").focus(), 50);
  }
  $("gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("code").value.trim();
    if (code.replace(/[^A-Za-z0-9]/g, "").length < 8) return showGate("Type the full code, like ABCD-EFGH-JKLM.");
    state.code = code;
    $("gate-btn").disabled = true;
    $("gate-btn").textContent = "Checking…";
    try {
      await load();
      localStorage.setItem(KEY, code);
    } catch (err) {
      state.code = "";
      showGate(err.message);
    } finally {
      $("gate-btn").disabled = false;
      $("gate-btn").textContent = "Get in";
    }
  });
  $("signout").addEventListener("click", () => {
    localStorage.removeItem(KEY);
    localStorage.removeItem("rsvp_make");
    location.reload(); // clears everything the last person made
  });

  // ---------- Load + render ----------
  async function load() {
    skeleton();
    const data = await call("media");
    state.data = data;
    state.loadedAt = Date.now();
    $("gate").hidden = true;
    $("app").hidden = false;
    $("hello").textContent = data.member?.name ? `Welcome, ${data.member.name.split(" ")[0]}` : "";
    for (const t of ["pictures", "banners", "slides"]) {
      const items = data.items.filter((i) => i.category === t);
      $("n-" + t).textContent = t === "banners" ? String(groups(items).length) : String(items.length);
    }
    render();
    renderRequests(data.requests || []);
    window.Kit.signedIn = true;
    document.dispatchEvent(new Event("kit:in"));
  }

  function skeleton() {
    const wall = $("wall");
    wall.className = "wall";
    wall.replaceChildren(...Array.from({ length: 6 }, () => el("div", "tile skel")));
    $("empty").hidden = true;
  }

  function groups(items) {
    const map = new Map();
    for (const it of items) {
      const k = it.group || it.id;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(it);
    }
    const pos = (f) => (/-1-left/.test(f) ? 0 : /-2-middle/.test(f) ? 1 : /-3-right/.test(f) ? 2 : 3);
    return [...map.entries()].map(([k, list]) => ({ key: k, list: list.sort((a, b) => pos(a.file) - pos(b.file)) }));
  }

  function tile(item, list, i, order) {
    const b = el("button", "tile skel");
    b.type = "button";
    b.setAttribute("aria-label", `Open ${item.title}`);
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.onload = () => { img.classList.add("in"); b.classList.remove("skel"); };
    img.src = item.thumb;
    b.append(img);
    if (order) b.append(el("span", "order", String(order)));
    else b.append(el("span", "tile-cap", item.title));
    b.addEventListener("click", () => openViewer(list, i));
    return b;
  }

  function render() {
    if (!state.data) return;
    const t = state.tab;
    const items = state.data.items.filter((i) => i.category === t);
    const wall = $("wall");
    $("hint").innerHTML = TAB_HINT[t]; // static strings only
    $("empty").hidden = items.length > 0;
    if (!items.length) {
      const e = $("empty");
      const msg = {
        pictures: ["No pictures yet", "Approved pictures show up here as soon as Korey signs off."],
        banners: ["No banners for today yet", "Countdown banners land here once the day's banner is approved."],
        slides: ["No slides yet", "Approved carousel slides show up here."],
      }[t];
      e.replaceChildren(el("strong", null, msg[0]), el("span", null, msg[1]));
      wall.replaceChildren();
      $("hint").textContent = "";
      return;
    }
    if (t === "banners") {
      wall.className = "wall sets";
      wall.replaceChildren(...groups(items).map(({ key, list }) => {
        const set = el("div", "set");
        const head = el("div", "set-head");
        head.append(el("span", "set-name", list[0].title.split(" · ").slice(0, 2).join(" · ")));
        const save = el("button", "btn btn-ghost set-save", "Save all 3");
        save.addEventListener("click", () => saveMany([...list].reverse(), save));
        head.append(save);
        const row = el("div", "set-row");
        const n = list.length;
        list.forEach((it, i) => row.append(tile(it, list, i, n === 3 ? 3 - i : 0)));
        set.append(head, row);
        set.dataset.key = key;
        return set;
      }));
    } else {
      wall.className = "wall";
      wall.replaceChildren(...items.map((it, i) => tile(it, items, i)));
    }
  }

  for (const b of document.querySelectorAll(".tab")) {
    b.addEventListener("click", () => {
      state.tab = b.dataset.tab;
      for (const o of document.querySelectorAll(".tab")) o.setAttribute("aria-selected", String(o === b));
      render();
    });
  }

  // ---------- Viewer ----------
  function file(item) {
    const blob = state.blobs.get(item.id);
    return blob ? new File([blob], item.file, { type: blob.type || "image/jpeg" }) : null;
  }
  async function fetchBlob(item) {
    if (state.blobs.has(item.id)) return state.blobs.get(item.id);
    const r = await fetch(item.full);
    if (!r.ok) throw new Error("fetch");
    const b = await r.blob();
    state.blobs.set(item.id, b);
    return b;
  }
  function openViewer(list, i) {
    state.list = list;
    state.idx = i;
    $("viewer").hidden = false;
    document.body.style.overflow = "hidden";
    showSlide();
    $("v-save").focus();
  }
  function closeViewer() {
    $("viewer").hidden = true;
    document.body.style.overflow = "";
  }
  function showSlide() {
    const it = state.list[state.idx];
    $("v-title").textContent = it.title;
    $("v-pos").textContent = state.list.length > 1 ? `${state.idx + 1} / ${state.list.length}` : "";
    const img = new Image();
    img.alt = it.title;
    img.src = it.full;
    $("v-stage").replaceChildren(img);
    $("v-prev").disabled = state.idx === 0;
    $("v-next").disabled = state.idx === state.list.length - 1;
    $("v-note").textContent = canShareFiles() ? "Save opens your share sheet. Pick Save Image." : "";
    fetchBlob(it).catch(() => {});
  }
  function step(d) {
    const n = state.idx + d;
    if (n < 0 || n >= state.list.length) return;
    state.idx = n;
    showSlide();
  }
  function canShareFiles() {
    try {
      return !!navigator.canShare && navigator.canShare({ files: [new File([""], "x.jpg", { type: "image/jpeg" })] });
    } catch { return false; }
  }
  function download(item) {
    const a = document.createElement("a");
    a.href = item.download;
    a.rel = "noopener";
    a.download = item.file;
    document.body.append(a);
    a.click();
    a.remove();
  }
  async function saveOne(item) {
    const f = file(item);
    if (f && canShareFiles()) {
      try { await navigator.share({ files: [f] }); toast("Saved"); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    download(item);
    toast("Downloading…");
  }
  async function saveMany(list, btn) {
    const old = "Save all 3";
    if (btn._files) {
      // Second tap: files are ready, so the share sheet opens inside the tap (iPhone needs that).
      const files = btn._files;
      btn._files = null;
      btn.textContent = old;
      try { await navigator.share({ files }); toast("Saved 3"); } catch {}
      return;
    }
    btn.disabled = true;
    btn.textContent = "Getting them…";
    try {
      await Promise.all(list.map(fetchBlob));
      const files = list.map(file);
      if (canShareFiles() && navigator.canShare({ files })) {
        btn._files = files;
        btn.textContent = "Tap to save";
        btn.disabled = false;
        return;
      }
      for (const it of list) download(it);
      toast("Downloading 3…");
    } catch {
      toast("Couldn't get them. Try again.");
    }
    btn.textContent = old;
    btn.disabled = false;
  }
  $("v-save").addEventListener("click", () => saveOne(state.list[state.idx]));
  $("v-close").addEventListener("click", closeViewer);
  $("v-prev").addEventListener("click", () => step(-1));
  $("v-next").addEventListener("click", () => step(1));
  document.addEventListener("keydown", (e) => {
    if ($("viewer").hidden) return;
    if (e.key === "Escape") closeViewer();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });
  let tx = null;
  $("v-stage").addEventListener("touchstart", (e) => { tx = e.touches[0].clientX; }, { passive: true });
  $("v-stage").addEventListener("touchend", (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx;
    tx = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });

  // ---------- Copy kit ----------
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = el("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }
  for (const c of document.querySelectorAll("[data-copy]")) {
    c.addEventListener("click", async () => {
      const ok = await copy(KIT[c.dataset.copy]);
      toast(ok ? "Copied" : "Couldn't copy. Press and hold to select it.");
      if (ok) { c.classList.add("done"); setTimeout(() => c.classList.remove("done"), 1400); }
    });
  }

  // ---------- Requests ----------
  const askText = $("ask-text");
  askText.addEventListener("input", () => {
    const n = askText.value.length;
    $("ask-count").textContent = `${n} / 500`;
    $("ask-count").className = "counter" + (n > 450 ? " near" : "");
  });
  $("ask-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = askText.value.trim();
    const msg = $("ask-msg");
    if (text.length < 3) { msg.textContent = "Say what you need first."; msg.className = "msg err"; askText.focus(); return; }
    const kind = new FormData(e.target).get("kind") || "new";
    const website = e.target.elements.website.value;
    $("ask-btn").disabled = true;
    $("ask-btn").textContent = "Sending…";
    try {
      const out = await call("request", { kind, text, website });
      askText.value = "";
      askText.dispatchEvent(new Event("input"));
      msg.textContent = "Sent. You'll see it move below when the studio picks it up.";
      msg.className = "msg ok";
      if (out.requests) renderRequests(out.requests);
    } catch (err) {
      if (err.status === 401) return showGate(err.message);
      msg.textContent = err.message;
      msg.className = "msg err";
    } finally {
      $("ask-btn").disabled = false;
      $("ask-btn").textContent = "Send request";
    }
  });
  function renderRequests(list) {
    const ol = $("reqs");
    if (!list.length) { ol.replaceChildren(); return; }
    const items = list.map((r) => {
      const li = el("li", "req");
      const top = el("div", "req-top");
      const when = new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      top.append(el("span", null, `${KIND[r.kind] || "Request"} · ${when}`), el("span", "pill " + r.status, STATUS[r.status] || r.status));
      li.append(top, el("div", null, r.body));
      if (r.note) li.append(el("div", "req-note", r.note));
      return li;
    });
    ol.replaceChildren(el("li", "reqs-h", "Your requests"), ...items);
  }

  // ---------- Misc ----------
  window.Kit = { toast: (t) => toast(t), signedIn: false };
  let tt;
  function toast(text) {
    const t = $("toast");
    t.textContent = text;
    t.classList.add("on");
    clearTimeout(tt);
    tt = setTimeout(() => t.classList.remove("on"), 1800);
  }
  async function refresh() {
    try { await load(); toast("Up to date"); }
    catch (err) { if (err.status === 401) showGate(err.message); else toast(err.message); }
  }
  $("refresh").addEventListener("click", refresh);
  // Picture links last an hour; reload quietly when someone comes back to an old tab.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.code && Date.now() - state.loadedAt > 45 * 60000) { paintCount(); refresh(); }
  });

  // ---------- Start ----------
  paintCount();
  const m = location.hash.match(/^#c=([A-Za-z0-9-]{8,24})$/);
  if (m) {
    localStorage.setItem(KEY, m[1]);
    history.replaceState(null, "", location.pathname);
  }
  state.code = localStorage.getItem(KEY) || "";
  if (!state.code) return showGate("");
  $("gate").hidden = true;
  $("app").hidden = false;
  load().catch((err) => {
    if (err.status === 401) { localStorage.removeItem(KEY); state.code = ""; return showGate(err.message); }
    $("wall").replaceChildren();
    const e = $("empty");
    e.hidden = false;
    const retry = el("button", "btn btn-pink", "Try again");
    retry.style.marginTop = "14px";
    retry.addEventListener("click", refresh);
    e.replaceChildren(el("strong", null, "Couldn't load"), el("span", null, err.message), el("div", null), retry);
  });
})();
