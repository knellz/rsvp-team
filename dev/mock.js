// Local preview only (never deployed: dev/ is in .vercelignore). Fakes the team function.
(() => {
  const real = window.fetch.bind(window);
  let reqs = [];
  window.fetch = async (url, opts) => {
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
