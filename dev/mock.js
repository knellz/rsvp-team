// Local preview only (never deployed: dev/ is in .vercelignore). Fakes the team function.
(() => {
  const real = window.fetch.bind(window);
  let reqs = [];
  // Make tab: nothing real is generated or sent.
  const PIC = "/dev/mock-media/make-bg.png";
  const subs = [];
  let startedAt = 0;
  async function fakeMake(b) {
    await new Promise((r) => setTimeout(r, 250));
    const j = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
    const spend = { today: 3, total: 3, each: 0.17 };
    const pend = () => ({ waiting: subs.filter((x) => x.status === "new"), decided: subs.filter((x) => x.status !== "new"), spend });
    switch (b.action) {
      case "options": return j({ ready: true, approver: true, songs: [{ song: "Honor Roll", artist: "Masicka ft. Kraff Gad", mood: "Get Money" }, { song: "360", artist: "Jada Kingdom", mood: "Sexy Gal" }, { song: "Shakazulu", artist: "Masicka", mood: "Party-Fete" }] });
      case "gen_list": return j({ items: [], running: null });
      case "gen_start": startedAt = Date.now(); return j({ id: "11111111-1111-1111-1111-111111111111" });
      case "gen_status": return j(Date.now() - startedAt > 5000 ? { status: "done", url: PIC } : { status: "running" });
      case "caption": return j({ caption: ["Brooklyn, we outside 🔊", "", "R.S.V.P. 🔥 Saturday, December 19th", "📍 TnR Loft", "💅🏾 Ladies FREE before 11", "", "Send this to the group chat 🔗 Link in Bio", "", "#RSVPDec19 #DancehallNYC"].join(String.fromCharCode(10)) });
      case "submit": subs.unshift({ id: String(subs.length), destination: b.destination, caption: b.caption, song: b.song, note: b.note, status: "new", reply: null, created_at: new Date().toISOString(), from: "Test", url: "data:image/png;base64," + b.image_b64 }); return j({ ok: true });
      case "my_submissions": return j({ items: subs });
      case "pending": return j(pend());
      case "decide": { const x = subs.find((y) => y.id === b.id); x.status = b.status; x.reply = b.reply; return j(pend()); }
    }
    return j({});
  }
  window.fetch = async (url, opts) => {
    if (typeof url === "string" && url.includes("/functions/v1/make")) return fakeMake(JSON.parse(opts.body));
    if (typeof url === "string" && url.includes("/functions/v1/team")) {
      const b = JSON.parse(opts.body);
      await new Promise((r) => setTimeout(r, 350));
      const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
      if (b.code.replace(/[^A-Z0-9]/gi, "").toUpperCase() !== "TEST2345TEST") return j({ error: "That code doesn't work. Check it or ask Korey for yours." }, 401);
      if (b.action === "media") { const d = await (await real("/dev/mock-media/mock.json")).json(); d.requests = reqs; return j(d); }
      if (b.action === "request") {
        reqs = [{ id: String(Date.now()), kind: b.kind, body: b.text, status: "new", note: null, created_at: new Date().toISOString() }, ...reqs];
        if (reqs.length === 1) reqs.push({ id: "x", kind: "edit", body: "Party #12 but as a Story size please", status: "done", note: "Added as Party #12 Story. Check Pictures.", created_at: "2026-12-04T19:20:00Z" });
        return j({ ok: true, requests: reqs });
      }
    }
    return real(url, opts);
  };
})();
