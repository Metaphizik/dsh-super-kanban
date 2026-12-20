import assert from "node:assert/strict";

export async function verifyDeadlineShortcut(page, fixture, language) {
  const state = await (await page.request.get(fixture.url + "/super-kanban/api/state")).json();
  const base = state.tasks[1];
  const today = await page.evaluate(() => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  });
  const tasks = [
    { ...base, id: "past", title: "Release checklist", dueDate: "2001-02-03",
      primarySessionId: "quiet", sessions: [{ id: "quiet", title: "Follow-up" }] },
    { ...base, id: "past2", title: "Review deployment", dueDate: "2001-01-01" },
    { ...base, id: "today", title: "Release report", dueDate: today },
    { ...base, id: "later", title: "Release planning", dueDate: "2099-09-09" },
    { ...base, id: "undated", title: "Release backlog", dueDate: null },
    { ...base, id: "finished", title: "Release summary", dueDate: "2001-01-01", status: "done" },
  ];
  await page.route(/\/super-kanban\/api\/state(?:\?.*)?$/, route => route.fulfill({ json: { ...state, tasks } }));
  await page.goto(fixture.url + "/?lang=" + language);
  const shortcut = page.locator(".sk-deadline-shortcut");
  await shortcut.waitFor();
  assert.match(await shortcut.innerText(), /2/);
  assert.equal(await page.locator(".sk-card [data-deadline=overdue]").count(), 2);
  assert.equal(await page.locator(".sk-card [data-deadline=today]").count(), 1);
  const search = page.locator(".sk-header-actions input");
  await page.setViewportSize({ width: 980, height: 720 });
  await page.locator(".sk-tight-header").waitFor();
  assert.equal(await search.getAttribute("title"), await search.getAttribute("aria-label"));
  assert.ok(await search.evaluate(input => {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = getComputedStyle(input).font;
    return ctx.measureText(input.placeholder).width <= input.clientWidth;
  }));
  await search.fill("report");
  await page.locator(".sk-deadline-shortcut[data-deadline=today]").waitFor();
  await search.fill("Release");
  await page.locator(".sk-deadline-shortcut[data-deadline=overdue]").waitFor();
  assert.match(await shortcut.innerText(), /1/);
  await shortcut.press("Enter");
  await page.locator(".sk-schedule-group").first().waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('.sk-list-controls .sk-pill[aria-pressed="true"]'));
  assert.equal(await search.inputValue(), "Release");
  assert.equal(await page.locator(".sk-task-row").count(), 2);
  assert.match(await page.locator(".sk-stats-total").innerText(), /2/);
  // The actual row can already be narrow before ResizeObserver changes the
  // board's tier, e.g. when dragging the edge of the DSH side pane.
  const sample = page.locator('.sk-schedule-group[data-deadline="overdue"]');
  await sample.locator(".sk-session-badge-text").waitFor();
  assert.ok(await sample.evaluate(group => {
    const original = group.style.width;
    try {
      return [276, 320, 372, 430].every(width => {
        group.style.width = width + "px";
        const row = group.querySelector(".sk-task-row");
        const main = row.querySelector(".sk-task-row-main");
        const dates = row.querySelector(".sk-row-due-quick");
        const badge = row.querySelector(".sk-session-badge");
        const a = badge.getBoundingClientRect(), b = dates.getBoundingClientRect();
        return [group, row, main, dates, badge, ...dates.children].every(el => el.scrollWidth <= el.clientWidth + 1)
          && (a.right <= b.left + 1 || a.bottom <= b.top + 1);
      });
    } finally { group.style.width = original; }
  }), "session status and both quick-date actions fit independently of the outer board tier");
  const dueFilter = page.locator(".sk-due-filter input");
  assert.ok(await dueFilter.isChecked());
  await dueFilter.uncheck();
  await page.locator('.sk-schedule-group[data-deadline=later]').waitFor();
  assert.match(await page.locator(".sk-stats-total").innerText(), /4/);
  await dueFilter.check();
  assert.equal(await page.locator(".sk-task-row").count(), 2);
  await page.locator('[data-sk-view="board"]').click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await page.locator(".sk-status-tabs").waitFor();
    assert.ok(await page.locator(".sk-header-v3").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  // A real revision-bound save, separate from the fixed grouping sample above.
  await page.unroute(/\/super-kanban\/api\/state(?:\?.*)?$/);
  await page.setViewportSize({ width: 980, height: 720 });
  await page.reload();
  // Titles end in a single digit that can also match another task’s date.
  await search.fill(base.id);
  await shortcut.click();
  const overdue = page.locator('.sk-schedule-group[data-deadline="overdue"]');
  await overdue.waitFor();
  await page.setViewportSize({ width: 320, height: 720 });
  const move = overdue.getByRole("button", { name: language === "en" ? "Move to today" : "改到今天", exact: true });
  await move.waitFor();
  assert.ok(await overdue.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const update = page.waitForRequest(request => request.method() === "POST" && request.postDataJSON()?.op === "task.update");
  await move.press("Enter");
  const { payload } = (await update).postDataJSON();
  assert.equal(payload.expectedUpdatedAt, base.updatedAt);
  assert.equal(payload.patch.dueDate, today);
  await page.waitForFunction(() => document.activeElement?.matches('.sk-schedule-group[data-deadline=today] .sk-task-row-main'));
  const saved = await (await page.request.get(fixture.url + "/super-kanban/api/state")).json();
  assert.equal(saved.tasks.find(task => task.id === base.id).dueDate, today);
  await page.setViewportSize({ width: 980, height: 720 });
  await search.waitFor();
  assert.equal(await search.inputValue(), base.id);
  await search.fill(state.tasks[2].id);
  const tomorrow = overdue.getByRole("button", { name: language === "en" ? "Move to tomorrow" : "改到明天", exact: true });
  await tomorrow.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches(".sk-due-filter input"));
  await page.getByRole("button", { name: language === "en" ? "Show full schedule" : "查看完整日程" }).click();
  await page.locator('.sk-schedule-group[data-deadline=week]').waitFor();
  assert.equal(await dueFilter.isChecked(), false);
  assert.equal(await search.inputValue(), state.tasks[2].id);
}
