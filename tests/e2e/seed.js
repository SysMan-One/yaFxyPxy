/* e2e only (added to the test build): store the test config, restart the
   extension so it starts from stored settings, then open the test pages. */
"use strict";
(async () => {
  /* every start of the background page: how much log it got back */
  logReady.then(() => dump("E2E LOGSTART " + log.length + " at " + Date.now() + "\n"));
  browser.runtime.onSuspend.addListener(() => dump("E2E SUSPEND " + log.length + " at " + Date.now() + "\n"));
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
  /* open the pages once, not again when Firefox wakes the suspended page */
  if ((await browser.storage.session.get("e2eOpened")).e2eOpened) return;
  await browser.storage.session.set({ e2eOpened: true });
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

  /* the log page: column resize / move / fit / reset, persistence, window geometry */
  const T = (ok, what) => dump("E2E COLS " + (ok ? "ok" : "FAIL") + " " + what + "\n");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const lt = await browser.tabs.create({ url: browser.runtime.getURL("log/log.html") });
  await wait(1500);
  const view = () => browser.extension.getViews({ type: "tab" }).find((v) => v.location.pathname.endsWith("log/log.html"));
  const view2 = (wid) => browser.extension.getViews({ windowId: wid })[0];
  let w = view(), d = w.document;
  const heads = () => [...d.querySelectorAll("#head th[data-col]")].map((t) => t.dataset.col).join();
  const cw = (id) => d.querySelector("#head th[data-col=" + id + "]").getBoundingClientRect().width;
  T(heads() === "time,route,method,url,type,result,reason", "default order " + heads());
  T(d.querySelectorAll("#rows tr").length > 0, "rows present");
  T(d.querySelector("#scroll").scrollWidth <= d.querySelector("#scroll").clientWidth + 1, "table fits the window by default");
  const ptr = (type, el, x) => el.dispatchEvent(new w.PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x }));
  /* resize the Route column by +60 px */
  const grip = d.querySelector("#head th[data-col=route] .grip");
  const w0 = cw("route");
  ptr("pointerdown", grip, 500); ptr("pointermove", grip, 560); ptr("pointerup", grip, 560);
  T(Math.abs(cw("route") - (w0 + 60)) < 2, "resize +60: " + w0 + " -> " + cw("route"));
  ptr("pointerdown", grip, 500); ptr("pointermove", grip, 0); ptr("pointerup", grip, 0);
  T(cw("route") >= 30 && cw("route") < 40, "resize clamps at the minimum: " + cw("route"));
  /* fit to content */
  grip.dispatchEvent(new w.MouseEvent("dblclick", { bubbles: true }));
  T(cw("route") > 40, "fit to content: " + cw("route"));
  /* drag Result before Time */
  const dt = new w.DataTransfer();
  const th = (id) => d.querySelector("#head th[data-col=" + id + "]");
  const dnd = (type, el, x) => el.dispatchEvent(new w.DragEvent(type, { bubbles: true, cancelable: true, clientX: x, dataTransfer: dt }));
  dnd("dragstart", th("result"), 0);
  const tr = th("time").getBoundingClientRect();
  dnd("dragover", th("time"), tr.left + 2);
  T(th("time").classList.contains("drop-before"), "drop indicator shown");
  dnd("drop", th("time"), tr.left + 2); dnd("dragend", th("result"), 0);
  T(heads() === "result,time,route,method,url,type,reason", "drag-and-drop order " + heads());
  const row = d.querySelector("#rows tr:not([hidden])");
  T(row && row.children[0].classList.contains("result"), "rows follow the new order");
  /* keyboard */
  th("result").dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }));
  T(heads() === "time,result,route,method,url,type,reason", "Alt+Right order " + heads());
  await wait(1500);
  let st = (await browser.storage.local.get("logCols")).logCols;
  T(st && st.order.join() === heads() && st.widths.route >= 30, "persisted " + JSON.stringify(st));
  /* reload: layout comes back */
  const saved = heads(), savedW = Math.round(cw("route"));
  await browser.tabs.reload(lt.id); await wait(1500);
  w = view(); d = w.document;
  T(heads() === saved && Math.abs(cw("route") - savedW) < 2, "restored after reload " + heads() + " " + cw("route"));
  /* window geometry */
  const pw = await browser.windows.create({ type: "popup", width: 820, height: 540, url: browser.runtime.getURL("log/log.html") });
  await wait(1500);
  await view2(pw.id).geoSave();
  const g = (await browser.storage.local.get("logWindow")).logWindow;
  T(g && g.width > 200 && g.height > 200, "window geometry stored " + JSON.stringify(g));
  /* reset */
  d.getElementById("resetcols").click(); await wait(300);
  st = (await browser.storage.local.get("logCols")).logCols;
  T(heads() === "time,route,method,url,type,result,reason" && st === undefined, "reset");
  /* an error code gets its explanation */
  T(w.errorTip("NS_ERROR_ABORT").includes("\n"), "error tooltip");
  dump("E2E DONE\n");
})();
