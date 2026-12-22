import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { zstdCompressSync } from "node:zlib";
import { createSessionSource, SESSION_FILE_NAME } from "../server/sessions.mjs";
import { createKanbanService } from "../server/service.mjs";
import { createEmptyState, createStore } from "../server/store.mjs";
import { cardFixture } from "./helpers/card-write-fixture.mjs";

function branches(t) {
  const f = cardFixture({ createEmptyState, createStore, createKanbanService }, 0);
  t.after(f.dispose);
  const source = createSessionSource({ dshHome: f.home });
  const time = Date.now() - 500;
  function write(id, header, ...suffix) {
    const dir = path.join(f.home, "sessions", "example", id);
    fs.mkdirSync(dir, { recursive: true });
    const rows = [{ type: "session", version: 4, id, cwd: f.home, createdAt: time, isSeeded: true, delegationDepth: 0, ...header }];
    const add = (type, data) => rows.push({ type, seq: rows.length - 1, time: time + rows.length, data });
    add("user/message", { content: "Create the inherited report" });
    add("session/end-seed", { inherited: true });
    add("user/message", { content: "Publish the inherited release" });
    add("session/title", { title: "Inherited title" });
    add("turn/start", { turn: 1 });
    add("todo/write", { todos: [{ content: "Inherited check", status: "completed" }] });
    add("deliverables/presented", { files: [{ path: "inherited.md" }] });
    add("assistant/message", { message: { content: "Inherited work completed." } });
    add("turn/end", { turn: 1, reason: { kind: "completed" } });
    add("session/end-seed", { inherited: true });
    for (const [type, data] of suffix) add(type, data);
    fs.writeFileSync(path.join(dir, SESSION_FILE_NAME), zstdCompressSync(Buffer.from(rows.map(JSON.stringify).join("\n") + "\n")));
    return source.discover().sessions.find(row => row.id === id);
  }
  async function scan() {
    assert.equal((await f.command("scan.start", { mode: "incremental" })).status, 200);
    for (let i = 0; i < 50000; i++) {
      const { data } = await f.board();
      if (data.scan.state !== "running") return data;
      await tick();
    }
    assert.fail("scan did not settle");
  }
  function projection(id, current) {
    const dir = path.join(f.home, "storages", "session_projcache", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    const record = { rows: { goal: { val: { current, seenGoalIds: [], failure: null } } } };
    fs.writeFileSync(path.join(dir, id + ".json"), JSON.stringify({ record }));
  }
  return { write, source, scan, projection };
}

const branchWork = [
  ["user/message", { content: "Build a keyboard navigation checklist and validate it" }],
  ["session/end-seed", {}],
  ["turn/start", { turn: 2 }],
  ["assistant/message", { message: { content: "Keyboard navigation plan ready." } }],
  ["turn/end", { turn: 2, reason: { kind: "completed" } }],
];

test("a DSH SQLite routing marker excludes the stale JSONL copy even on a warm read", async t => {
  const { write, scan, source } = branches(t);
  const meta = write("migrated", {}, ...branchWork);
  assert.equal(source.loadParsed(meta).users.length, 1);
  const root = path.join(source.sessionsRoot, ".segments");
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, createHash("sha256").update(meta.id).digest("hex") + ".json"), "{}");
  assert.throws(() => source.loadParsed(meta), /session-migrated/);
  const onlyMigrated = await scan();
  assert.equal(onlyMigrated.scan.resultKind, "partial");
  assert.match(onlyMigrated.scan.message, /SQLite/);
  assert.equal(onlyMigrated.tasks.length, 0);
  write("ordinary", {}, ...branchWork);
  const mixed = await scan();
  assert.equal(mixed.scan.resultKind, "partial");
  assert.deepEqual(mixed.tasks.map(task => task.primarySessionId), ["ordinary"]);
  assert.equal(source.nativeArchiveReason("migrated"), "unverified");
});

test("v4 inherited history cannot supply new tasks, evidence, completion or model context", async t => {
  const { write, source, scan } = branches(t);
  write("empty-fork", {});
  const meta = write("side", { origin: "side", parentSession: "root" }, ...branchWork);
  const parsed = source.loadParsed({ ...meta, title: "Inherited title", goalText: "Inherited goal", goalStatus: "done" });
  assert.equal(parsed.goal.text, null);
  assert.equal(parsed.origin, "main");
  assert.equal(parsed.parentSession, null);
  assert.equal(parsed.turnCount, 1);
  assert.deepEqual(parsed.users.map(row => row.seq), [10]);
  assert.deepEqual(parsed.deliverables, []);
  assert.deepEqual(parsed.todoSnapshots, []);
  assert.doesNotMatch(source.buildDigest(parsed), /inherited/i);
  assert.doesNotMatch(JSON.stringify(source.collectEvidence(parsed)), /inherited/i);
  write("agent", { origin: "subagent", parentSession: "root", delegationDepth: 1 }, ...branchWork);
  const board = await scan();
  assert.deepEqual(board.tasks.map(task => task.primarySessionId), ["side"]);
  assert.notEqual(board.tasks[0].status, "done");
  assert.doesNotMatch(JSON.stringify(board.tasks[0]), /inherited/i);
  assert.equal((await scan()).tasks.length, 1);
});

const snapshot = (phase, revision = 1) => ({
  goal: { id: "goal-1", objective: "Verify keyboard support", phase, revision, maxGoalRounds: 5,
    ...(phase === "blocked" ? { blockedReason: { code: "needs-input", message: "Which platform?" } } : {}) },
  roundsStarted: 0, createdAt: 1000, updatedAt: 1000 + revision,
});
const change = (operation, phase, revision) => ["goal/change", { kind: "goal/change", version: 1, operation,
  ...snapshot(phase, revision) }];

test("v4 goal changes beat stale projections, including clears and later user requests", async t => {
  const { write, source, scan, projection } = branches(t);
  const completed = [...branchWork.slice(0, 3), change("create", "active", 1), change("complete", "complete", 2), ...branchWork.slice(3)];
  projection("goal", { goal: { ...snapshot("active").goal, objective: "Stale checkpoint" } });
  write("goal", {}, ...completed);
  const card = (await scan()).tasks[0];
  assert.equal(card.completionBasis, "session_goal");
  assert.equal(card.goal.text, "Verify keyboard support");
  assert.equal((await scan()).tasks[0].status, "done");
  const clear = ["goal/change", { kind: "goal/change", version: 1, operation: "clear",
    cleared: { id: "goal-1", revision: 2 }, clearedAt: 2000 }];
  const meta = write("goal", {}, ...completed, clear);
  assert.equal(source.loadParsed(meta).goal.text, null);
  const reopened = (await scan()).tasks[0];
  assert.equal(reopened.status, "in_progress");
  assert.notEqual(reopened.goal.source, "session");
  assert.equal(reopened.completionBasis, null);
  write("followup", {}, ...completed, ...branchWork);
  assert.equal((await scan()).tasks.find(row => row.primarySessionId === "followup").status, "in_progress");
});

test("nested v4 goal projection updates without a log append, including explicit removal", async t => {
  const { write, scan, projection } = branches(t);
  write("projected", { isSeeded: false }, ...branchWork);
  for (const [phase, expected] of [["blocked", "blocked"], ["paused", "backlog"], ["active", "in_progress"], ["complete", "done"], [null, "in_progress"]]) {
    projection("projected", phase && snapshot(phase));
    const task = (await scan()).tasks[0];
    assert.equal(task.status, expected, String(phase));
    assert.equal(task.goal.source, phase ? "session" : "task");
    assert.equal(task.completionBasis, phase === "complete" ? "session_goal" : null);
  }
});

test("editing a completed v4 goal preserves its original completion, never certifying a later request", async t => {
  const { write, scan } = branches(t);
  const completed = [...branchWork.slice(0, 3), change("create", "active", 1), change("complete", "complete", 2)];
  const edit = change("edit", "complete", 3);
  edit[1].goal.objective = "Verify keyboard shortcuts";
  write("renamed", {}, ...completed, edit, ...branchWork.slice(3));
  write("follow-up", {}, ...completed, ["user/message", { content: "Also validate focus in the dialog" }],
    edit, ...branchWork.slice(3));
  write("invalid-edit", {}, ...completed, change("edit", "complete", 9), ...branchWork.slice(3));
  const board = await scan();
  const card = id => board.tasks.find(task => task.primarySessionId === id);
  assert.equal(card("renamed").completionBasis, "session_goal");
  assert.equal(card("renamed").goal.text, "Verify keyboard shortcuts");
  for (const id of ["follow-up", "invalid-edit"]) {
    assert.notEqual(card(id).status, "done");
    assert.equal(card(id).completionBasis, null);
  }
});

test("a later owner step in one turn supersedes the earlier checklist and assistant question", async t => {
  const { write, scan, source } = branches(t);
  const first = [...branchWork.slice(0, 3),
    ["todo/write", { todos: [{ content: "Initial sign-off", status: "completed" }] }],
    ["assistant/message", { message: { content: "Please confirm the target" } }],
    ["step/end", { turn: 2, step: 1 }], ["step/start", { turn: 2, step: 2 }],
    ["user/message", { source: { kind: "user" }, content: "Check focus behavior in the browser as well" }]];
  const meta = write("later", {}, ...first, branchWork.at(-1));
  const parsed = source.loadParsed(meta);
  assert.match(source.buildDigest(parsed), /older 1\/1/);
  assert.equal(source.extractSubtasks(parsed, { forceAll: true }).length, 1);
  const task = (await scan()).tasks[0];
  assert.equal(task.status, "in_progress");
  assert.equal(task.attention, null, "a normal completed turn stays off the attention queue in the Russian fork");
  assert.equal(task.completionBasis, null);
  assert.equal(task.progress, null);
  assert.ok(!task.keyFacts.some(fact => fact.kind === "progress"));
  write("later", {}, ...first, ["todo/write", { todos: [{ content: "Browser focus verified", status: "completed" }] }],
    ...branchWork.slice(3));
  assert.equal((await scan()).tasks[0].completionBasis, "session_todos");
});

test("malformed native statuses and error payloads cannot certify completion or abort analysis", async t => {
  const { write, scan, source } = branches(t);
  const meta = write("bad-status", {}, ...branchWork.slice(0, 3),
    ["todo/write", { todos: [{ content: "Verify browser focus", status: ["completed"] }] }], ...branchWork.slice(3));
  const parsed = source.loadParsed(meta);
  assert.equal(source.latestTodos(parsed).todoIncomplete, true);
  assert.equal(source.latestTodos(parsed).todoDone, 0);
  assert.ok(!source.collectEvidence(parsed).some(item => item.kind === "todo"));
  write("bad-error", {}, ...branchWork.slice(0, 3),
    ["turn/end", { turn: 2, reason: { kind: "error", error: { message: { code: "invalid" } } } }]);
  const board = await scan();
  assert.equal(board.tasks.find(task => task.primarySessionId === "bad-error").status, "blocked");
  const task = board.tasks.find(task => task.primarySessionId === "bad-status");
  assert.equal(task.sessionContext.todoCoverage, "partial");
  assert.equal(task.progress, null);
  assert.notEqual(task.status, "done");
});

test("v4 rewind keeps the original history while catalog delegation overrides a zero depth", t => {
  const { write, source } = branches(t);
  const meta = write("rewind", { origin: "rewind", parentSession: "retired" }, ...branchWork);
  const parsed = source.loadParsed(meta);
  assert.equal(parsed.origin, "main");
  assert.equal(parsed.users.length, 3);
  assert.equal(parsed.deliverables.length, 1);
  const child = source.loadParsed({ ...meta, parentSession: "owner", delegationDepth: 1 });
  assert.equal(child.origin, "subagent");
  assert.equal(child.parentSession, "owner");
  const legacy = write("fork", { parentSession: "retired" }, ...branchWork);
  assert.equal(source.loadParsed(legacy).origin, "main");
});

test("conflicting appended session headers cannot donate work to the first id", t => {
  const { write, source } = branches(t);
  const meta = write("first", {}, ["session", { id: "second" }], ...branchWork);
  assert.throws(() => source.loadParsed(meta), /session-identity-mismatch/);
});

test("blocked, token-limited and malformed turn ends cannot certify completion even with a finished checklist", async t => {
  const { write, scan } = branches(t);
  for (const kind of ["blocked", "max-tokens", "future", "missing"]) {
    write(kind, { isSeeded: false }, ...branchWork.slice(0, 3),
      ["todo/write", { todos: [{ content: "Last check", status: "completed" }] }],
      ["turn/end", { turn: 2, reason: kind === "missing" ? {} : { kind } }]);
  }
  const { tasks } = await scan();
  assert.equal(tasks.length, 4);
  for (const task of tasks) {
    const blocked = task.primarySessionId === "blocked";
    assert.equal(task.status, blocked ? "blocked" : "in_progress");
    assert.equal(task.sessionContext.lastTurnEnd, blocked ? "error" : "interrupted");
    assert.equal(task.completionBasis, null);
    if (!blocked) assert.equal(task.attention, "interrupted");
  }
});

test("a timed-out continuation cannot borrow a previous end marker for fresh todos", async t => {
  const { write, source, scan } = branches(t);
  const meta = write("unfinished", {}, ...branchWork,
    ["turn/start", { turn: 3 }],
    ["todo/write", { todos: [{ content: "Second pass", status: "completed" }] }]);
  const parsed = source.loadParsed(meta);
  assert.equal(parsed.hasOpenTurn, true);
  assert.equal(parsed.lastTurnEnd.kind, "completed"); // retained for history
  assert.doesNotMatch(source.buildDigest(parsed), /end:completed/);
  const { mock } = t;
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 3600000 });
  const { analyzeSessionRules } = await import("../server/analyzer-rules.mjs");
  const { sessionContextFromMeta } = await import("../server/session-task-read.mjs");
  const idle = source.loadParsed(meta);
  assert.equal(idle.isLive, false);
  const rule = analyzeSessionRules(idle).tasks[0];
  assert.equal(rule.completionBasis, null);
  assert.equal(rule.status, "in_progress");
  assert.equal(rule.attention, "interrupted");
  assert.equal(sessionContextFromMeta(source.metaFromParsed(idle)).lastTurnEnd, null);
  mock.timers.reset();
  assert.equal((await scan()).tasks[0].completionBasis, null);
});

test("an unsupported assistant content object does not hide later valid events", t => {
  const { write, source } = branches(t);
  const meta = write("mixed-content", {}, ...branchWork.slice(0, 3),
    ["assistant/message", { message: { content: { type: "unknown" } } }], ...branchWork.slice(3));
  const parsed = source.loadParsed(meta);
  assert.equal(parsed.assistants.length, 1);
  assert.equal(parsed.lastTurnEnd.kind, "completed");
});
