// Drives the lists in a phone-sized browser, with and without a network, against a local server.
// EMPTIES the tasks and projects tables, so it only runs against a local database.
// Usage: NODE_PATH=$(npm root -g) DATABASE_URL=... SESSION_SECRET=... BASE=http://localhost:3100 node scripts/local-e2e.mjs [screenshot dir]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { SignJWT } from "jose";
import postgres from "postgres";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:3100";
const shots = process.argv[2];
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname)) throw new Error("local databases only");
const sql = postgres(process.env.DATABASE_URL);

await sql`truncate tasks, projects, sync_changes`;
const [house] = await sql`insert into projects (name) values ('שיפוץ הבית') returning id`;
const add = async (t) => (await sql`insert into tasks ${sql({ status: "next", ...t })} returning id`)[0].id;
const parent = await add({ title: "לתאם את השיפוץ במטבח עם הקבלן ולסגור את כל הפרטים", project_id: house.id, sequential: true, notes: "תיאור ארוך" });
const step1 = await add({ title: "לקנות ברז חדש", parent_id: parent, context: "@out" });
await add({ title: "להזמין אינסטלטור", parent_id: parent, context: "@quick" });
const call = await add({ title: "להתקשר לרופא", context: "@quick", notes: "- [ ] להכין שאלות" });
await add({ title: "לכתוב סיכום" });
await add({ title: "פריט באיסוף", status: "inbox" });

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["Pixel 7"], locale: "he-IL", timezoneId: "Asia/Jerusalem" });
const signIn = async () => {
  const token = await new SignJWT({ email: "me@example.com", kind: "session" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(new TextEncoder().encode(process.env.SESSION_SECRET));
  await context.addCookies([{ name: "gtd_session", value: token, url: BASE }]);
};
await signIn();
let page = await context.newPage();
const errors = [];
const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));
watch(page);
context.setDefaultTimeout(8000);
page.on("dialog", (d) => d.accept());

let passed = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok   ${++passed} ${name}`);
  } catch (error) {
    if (shots) await page.screenshot({ path: `${shots}/failure.png` });
    console.error(`FAIL ${name}\n${error.message}`);
    await browser.close();
    process.exit(1);
  }
};
const until = async (fn, what) => {
  for (let i = 0; i < 40; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.fail(`timed out: ${what}`);
};
const card = (title) => page.locator(".card", { has: page.locator(".card-title", { hasText: title }) });
const status = async (id) => (await sql`select status from tasks where id = ${id}`)[0]?.status;
const shot = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const capture = async (title) => {
  await page.locator("main .capture input[name=title]").fill(title);
  await page.locator("main .capture button.primary").click();
};
const tab = (href) => page.locator(`.tab-bar a[href="${href}"]`).click();

await check("Next shows the parent with only its first step", async () => {
  await page.goto(`${BASE}/next`);
  await card("לתאם את השיפוץ").waitFor();
  assert.deepEqual(await page.locator(".ready-title").allTextContents(), ["לקנות ברז חדש"]);
  assert.equal(await page.locator("h1 .head-count").textContent(), "3");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll");
  await shot("next");
});
await check("filtering shows matching subtasks, without asking the server", async () => {
  const requests = [];
  const log = (r) => requests.push(r.url());
  page.on("request", log);
  await page.locator(".chip-toggle.ctx-out").click();
  await card("לקנות ברז חדש").waitFor();
  assert.match(page.url(), /context=%40out/);
  await page.locator(".chip-toggle.clear").click();
  await card("לכתוב סיכום").waitFor();
  page.off("request", log);
  assert.deepEqual(requests.filter((u) => /_rsc|\/next/.test(u) && !u.includes("/_next/")), []);
});
await check("completing a step reveals the following one and reaches the server", async () => {
  await page.locator(".ready-subtask .checkbox").first().click();
  await page.locator(".ready-title", { hasText: "להזמין אינסטלטור" }).waitFor();
  await until(async () => (await status(step1)) === "done", "server has it");
});
await check("a change made elsewhere arrives when the app comes back to the front", async () => {
  await add({ title: "נוסף מקלוד" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await card("נוסף מקלוד").waitFor();
});
await check("the service worker is ready with every list", async () => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await until(() => page.evaluate(async () => {
    for (const key of await caches.keys()) if (key.startsWith("gtd-pages-") && (await (await caches.open(key)).keys()).length >= 7) return true;
    return false;
  }), "shells cached");
});

await context.setOffline(true);
await check("cold start with no network: a list never opened before works", async () => {
  await page.close();
  page = await context.newPage();
  watch(page);
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/next`);
  await card("להתקשר לרופא").waitFor();
  await page.locator(".pending", { hasText: "אין חיבור" }).waitFor();
});
await check("offline: tick a checklist line, pick a context, complete a task", async () => {
  await card("להתקשר לרופא").locator(".check-line button").click();
  await card("להתקשר לרופא").locator(".check-line .is-checked").waitFor();
  await card("לכתוב סיכום").locator(".ctx-picker .ctx-focus").click();
  await card("לכתוב סיכום").locator(".chips .ctx-focus").waitFor();
  await card("להתקשר לרופא").locator(".checkbox").first().click();
  await card("להתקשר לרופא").waitFor({ state: "detached" });
});
await check("offline: move to the inbox and capture", async () => {
  await tab("/inbox");
  await card("פריט באיסוף").waitFor();
  await capture("נלכד במטוס @בחוץ");
  await card("נלכד במטוס").locator(".ctx-out").waitFor();
  await page.locator(".pending", { hasText: "4 שינויים ממתינים" }).waitFor();
  await shot("inbox-offline");
});
await check("offline: everything survives a restart", async () => {
  await page.reload();
  await card("נלכד במטוס").waitFor();
  await page.goBack();
  await card("לכתוב סיכום").waitFor();
  assert.equal(await card("להתקשר לרופא").count(), 0);
  assert.equal(await status(call), "next");
});
await context.setOffline(false);
await check("back online: the changes reach the server and the notice goes", async () => {
  await until(async () => (await status(call)) === "done", "completion synced");
  await until(async () => (await sql`select 1 from tasks where title = 'נלכד במטוס' and context = '@out' and status = 'inbox'`).length === 1, "capture synced once");
  assert.equal((await sql`select notes from tasks where id = ${call}`)[0].notes, "- [x] להכין שאלות");
  await page.locator(".pending").waitFor({ state: "detached" });
});
await check("completing a parent completes its open subtasks", async () => {
  await card("לתאם את השיפוץ").locator(".checkbox").first().click();
  await until(async () => (await sql`select 1 from tasks where parent_id = ${parent} and status <> 'done'`).length === 0, "cascade");
});
await check("captures left in the old queue are adopted", async () => {
  const id = randomUUID();
  await page.evaluate((id) => new Promise((resolve, reject) => {
    const req = indexedDB.open("gtd-offline", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("captures", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction("captures", "readwrite");
      tx.objectStore("captures").put({ id, title: "מהתור הישן", status: "inbox", capturedAt: new Date().toISOString() });
      tx.oncomplete = () => { req.result.close(); resolve(); };
    };
  }), id);
  await page.goto(`${BASE}/inbox`);
  await card("מהתור הישן").waitFor();
  await until(async () => (await status(id)) === "inbox", "old capture synced");
});

const ptask = (title) => page.locator(".ptask", { has: page.locator(".ptask-title", { hasText: title }) });
const row = async (title) => (await sql`select * from tasks where title = ${title}`)[0];
const project = async (name) => (await sql`select * from projects where name = ${name}`)[0];

const fresh = await add({ title: "משימה שנוצרה עכשיו", notes: "https://docs.google.com/document/d/abc/edit" });
await check("a link to a task this device hasn't seen yet opens it", async () => {
  await page.goto(`${BASE}/tasks/${fresh}`);
  await page.locator(".title-input").waitFor();
  assert.equal(await page.locator(".title-input").inputValue(), "משימה שנוצרה עכשיו");
  assert.equal(await page.locator(".notes-links a").count(), 1);
});
await check("a link to a deleted task says so", async () => {
  await page.goto(`${BASE}/tasks/${randomUUID()}`);
  await page.getByText("המשימה לא נמצאה").waitFor();
  await page.locator(".empty-state .button").click();
  await card("מהתור הישן").waitFor();
});

await context.setOffline(true);
await check("offline: cold start on a task that was never opened", async () => {
  await page.close();
  page = await context.newPage();
  watch(page);
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/tasks/${fresh}?from=%2Fnext`);
  await page.locator(".title-input").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll");
  await shot("task");
});
await check("offline: dates in the wrong order are refused next to the form", async () => {
  await page.locator("input[name=startDate]").evaluate((el) => el.closest("form").setAttribute("novalidate", ""));
  await page.locator("input[name=startDate]").fill("2030-02-02");
  await page.locator("input[name=dueDate]").fill("2030-01-01");
  await page.locator(".detail-actions .primary").click();
  await page.locator(".form-error").waitFor();
  await page.locator("input[name=startDate]").fill("");
});
await check("offline: edit a task and return to the list", async () => {
  await page.locator(".title-input").fill("כותרת חדשה");
  await page.locator(".chip-radio.ctx-home").click();
  await page.locator(".detail-actions .primary").click();
  await card("כותרת חדשה").locator(".ctx-home").first().waitFor();
  assert.match(page.url(), /\/next$/);
});
await check("offline: add subtasks, reorder them and put them in sequence", async () => {
  await card("כותרת חדשה").locator(".card-title").click();
  for (const title of ["צעד א", "צעד ב"]) {
    await page.locator(".subtask-add input").fill(title);
    await page.locator(".subtask-add button").click();
    await page.locator(".subtask", { hasText: title }).waitFor();
  }
  await page.locator(".subtask", { hasText: "צעד ב" }).getByLabel("הזזה למעלה").click();
  await until(async () => /צעד ב/.test(await page.locator(".subtask").first().textContent()), "reordered");
  await page.locator(".sequence-toggle button").click();
  await page.locator(".subtask.is-blocked", { hasText: "צעד א" }).waitFor();
});
await check("offline: create a project, add a task and complete it", async () => {
  await tab("/projects");
  await page.locator(".new-project summary").click();
  await page.locator(".new-project input[name=name]").fill("פרויקט במטוס");
  await page.locator(".new-project .stack .primary").click();
  await page.locator(".project-hero h1", { hasText: "פרויקט במטוס" }).waitFor();
  await page.locator(".stalled-box").waitFor();
  await capture("פעולה ראשונה");
  await capture("פעולה שנייה");
  await ptask("פעולה ראשונה").locator(".now-tag").waitFor();
  await shot("project");
  await ptask("פעולה ראשונה").locator(".checkbox").click();
  await ptask("פעולה שנייה").locator(".now-tag").waitFor();
});
await check("offline: edit the project", async () => {
  await page.locator(".project-mobile-bar summary").click();
  await page.locator(".menu-item", { hasText: "עריכה" }).click();
  await page.locator("#edit-project textarea").fill("תוצאה טובה");
  await page.locator("#edit-project .stack .primary").click();
  await page.locator(".hero-outcome", { hasText: "תוצאה טובה" }).waitFor();
});
await check("offline: the weekly review sorts the inbox and marks projects reviewed", async () => {
  await tab("/review");
  await page.locator(".step-mobile", { hasText: "ריקון תיבת איסוף" }).waitFor();
  assert.equal(await page.locator(".tab-bar").count(), 0);
  await page.locator(".triage-item", { hasText: "מהתור הישן" }).locator(".triage-someday").click();
  await page.locator(".triage-item", { hasText: "מהתור הישן" }).waitFor({ state: "detached" });
  await page.evaluate(() => window.history.pushState(null, "", "/review?step=projects"));
  await page.locator(".review-project-head").waitFor();
  await shot("review");
  for (let n = await page.locator(".review-footer .primary").count(); n; n = await page.getByText("סמן כנסקר והמשך").count()) await page.getByText("סמן כנסקר והמשך").click();
  await page.locator(".review-exit").click();
  await page.locator(".project-card", { hasText: "פרויקט במטוס" }).locator(".review-badge", { hasText: "נסקר היום" }).waitFor({ state: "attached" }); // phones show only overdue badges
  assert.equal(await page.locator(".tab-badge").count(), 0);
  await shot("projects");
});
await check("offline: back and forward walk through the screens", async () => {
  await page.locator(".project-card", { hasText: "פרויקט במטוס" }).locator(".card-link").click();
  await page.locator(".project-hero h1", { hasText: "פרויקט במטוס" }).waitFor();
  await page.goBack();
  await page.locator(".project-grid").waitFor();
  await page.goForward();
  await page.locator(".project-hero h1", { hasText: "פרויקט במטוס" }).waitFor();
});
await check("offline: delete a task", async () => {
  await ptask("פעולה שנייה").locator(".ptask-title").click();
  await page.locator(".danger").click();
  await page.locator(".project-hero h1").waitFor();
  assert.equal(await ptask("פעולה שנייה").count(), 0);
});

// Meanwhile someone edits another field of the same task.
await sql`update tasks set notes = 'הערה ממקום אחר' where id = ${fresh}`;
await context.setOffline(false);
await check("back online: all of it reaches the server, next to edits made elsewhere", async () => {
  await until(async () => (await project("פרויקט במטוס"))?.last_reviewed_at, "project synced");
  await page.locator(".pending").waitFor({ state: "detached" });
  const task = await row("כותרת חדשה");
  assert.deepEqual([task.id, task.context, task.notes, task.sequential], [fresh, "@home", "הערה ממקום אחר", true]);
  assert.ok((await row("צעד ב")).position < (await row("צעד א")).position, "order kept");
  const p = await project("פרויקט במטוס");
  assert.deepEqual([p.outcome, (await row("פעולה ראשונה")).status, (await row("פעולה ראשונה")).project_id, await row("פעולה שנייה")], ["תוצאה טובה", "done", p.id, undefined]);
});
await check("going to a server screen and back", async () => {
  await tab("/projects");
  await page.locator(".topbar button").click();
  await page.locator('.sidebar a[href="/finance"]').click();
  await page.waitForURL(/\/finance/);
  await page.goBack();
  await page.locator(".project-grid").waitFor();
  await tab("/inbox");
  await page.locator("main .capture").waitFor();
});
await check("inside the Android app: shared text lands in the inbox, and the widget's list follows the data", async () => {
  const web = page;
  page = await context.newPage();
  watch(page);
  // Stands in for the app's native side.
  await page.addInitScript(() => {
    window.calls = { items: [{ text: "https://example.com/a", subject: "כתבה ששותפה" }], updates: [], cleared: 0 };
    const Gtd = {
      update: async ({ snapshot }) => void window.calls.updates.push(JSON.parse(snapshot)),
      clear: async () => void window.calls.cleared++,
      takeShared: async () => ({ items: window.calls.items.splice(0) }),
      addListener: (_event, listener) => (window.calls.shared = listener),
    };
    window.Capacitor = { Plugins: { Gtd } };
  });
  await page.goto(`${BASE}/inbox`);
  await card("כתבה ששותפה").waitFor();
  await page.evaluate(() => { window.calls.items.push({ text: "עוד משהו" }); window.calls.shared(); });
  await card("עוד משהו").waitFor();
  assert.equal(await card("כתבה ששותפה").count(), 1);
  await until(async () => (await sql`select notes from tasks where title = 'כתבה ששותפה'`)[0]?.notes === "https://example.com/a", "sent");
  await tab("/next");
  const listed = () => page.evaluate(() => window.calls.updates.at(-1)?.days[0].next.map((t) => t.title) ?? []);
  await until(async () => (await listed()).includes("לכתוב סיכום"), "first list");
  await card("לכתוב סיכום").locator(".checkbox").first().click();
  await until(async () => !(await listed()).includes("לכתוב סיכום"), "list without the finished task");
  await page.close();
  page = web;
});
await check("an ended session leads to sign-in and removes the data, but keeps unsent changes", async () => {
  await context.setOffline(true);
  await capture("לפני שנותקתי");
  await card("לפני שנותקתי").waitFor();
  await context.clearCookies();
  await context.setOffline(false);
  await page.waitForURL(/\/login/);
  const left = () => page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("gtd-local");
    req.onsuccess = () => {
      const tx = req.result.transaction(["tasks", "changes"]);
      const [tasks, changes] = [tx.objectStore("tasks").count(), tx.objectStore("changes").count()];
      tx.oncomplete = () => { req.result.close(); resolve([tasks.result, changes.result]); };
    };
  }));
  assert.deepEqual(await left(), [0, 1]);
  await signIn();
  await page.goto(`${BASE}/inbox`);
  await card("לפני שנותקתי").waitFor();
  await until(async () => (await sql`select 1 from tasks where title = 'לפני שנותקתי'`).length === 1, "sent after signing in");
});
await check("signing out empties the device", async () => {
  await page.locator(".topbar button").click();
  await page.locator(".sidebar-foot form button.nav-item").click();
  await page.waitForURL(/\/login/);
  const pages = await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("gtd-pages-")));
  assert.deepEqual(pages, []);
});
await check("no script errors", async () => assert.deepEqual(errors, []));
await browser.close();
await sql.end();
