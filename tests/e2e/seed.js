/* e2e only (added to the test build): store the test config, restart the
   extension so it starts from stored settings, then open the test pages. */
"use strict";
(async () => {
  if (!(await browser.storage.local.get("config")).config) {
    await browser.storage.local.set({ config: {
      proxies: [{ id: "t", name: "test", type: "http", host: "127.0.0.1", port: Number("@PORT@"),
                  username: "u", password: "pw" }],
      ruleSets: [
        { name: "direct", action: "direct", patterns: ".ru\n" },
        { name: "proxy", action: "proxy", patterns: "*alpha*\n" }
      ],
      siteToggles: { "gamma.test": "proxy", "alpha-off.test": "direct" }
    } });
    browser.runtime.reload();
    return;
  }
  for (const u of ["http://www.alpha.test/a", "http://beta.test/b", "http://sub.gamma.test/g",
                   "http://alpha.ru/r", "http://alpha-off.test/o"])
    await browser.tabs.create({ url: u });

  /* the request log of background.js (same global scope) */
  await new Promise((r) => setTimeout(r, 6000));
  for (const e of log)
    if (/\.test\/|alpha\.ru/.test(e.url))
      dump("E2E LOG " + [e.action, e.url, e.error || e.status, e.reason, e.auth || 0].join(" ") + "\n");

  /* pictures of the log window and the settings page */
  for (const [name, page] of [["log", "log/log.html"], ["options", "options/options.html"]]) {
    const t = await browser.tabs.create({ url: browser.runtime.getURL(page) });
    await new Promise((r) => setTimeout(r, 1500));
    const png = await browser.tabs.captureVisibleTab(t.windowId, { format: "png" });
    dump("E2E SHOT " + name + " " + png.replace(/^data:image\/png;base64,/, "") + "\n");
  }
  dump("E2E DONE\n");
})();
