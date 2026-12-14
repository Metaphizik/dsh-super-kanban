import test from "node:test";
import assert from "node:assert/strict";
import { analyzeSessionRules, progressSignals, trustedAnalysis } from "../server/analyzer-rules.mjs";
import { boundedTodoProgress } from "../server/todo-progress.mjs";

function session(text, request = "修改登录流程并验证", extra = {}) {
  return {
    id: "trust", title: "Login", users: [{ seq: 1, text: request }], turnStarts: [{ seq: 2 }],
    assistants: [{ seq: 5, text }], lastTurnEnd: { seq: 6, kind: "completed" },
    todoSnapshots: [{ seq: 4, todos: [{ content: "Code", status: "completed" }] }],
    lastActivityAt: Date.now(), toolCalls: [], toolResults: [], errors: [], deliverables: [], ...extra,
  };
}
const rule = parsed => analyzeSessionRules(parsed).tasks[0];

test("explicit verification gaps override all-checked plans, DSH goal completion and both model status shapes", () => {
  for (const text of [
    "开发已完成，还没验证完。", "尚未进行端到端测试", "代码已写完，未做真机验证", "集成验证仍未完成。",
    "还没跑完测试", "目前仍需用户验收", "测试失败", "回归测试还没结束", "测试未通过。",
    "Tests have not been run.", "No tests were run.", "I have not yet run any tests.", "Verification is still pending.",
    "Unit tests passed, but integration testing is incomplete.", "I haven't verified it yet.", "Tests are still running.",
  ]) {
    const draft = rule(session(text, undefined, { goal: { text: "Login", status: "done" } }));
    assert.equal(draft.status, "in_progress", text);
    assert.equal(draft.completionBasis, null);
    assert.equal(draft.progress, null);
    assert.equal(draft.verificationPending, true);
    assert.match(draft.reason, /验证/);
    for (const status of ["done", "in_progress", undefined]) {
      const suggestion = { status, progress: 100, supplied: { status: !!status, progress: true },
        subtasks: [{ text: "Invented validation", done: true }], reason: "All good", keyFacts: [{ kind: "status", text: "All good" }] };
      const safe = trustedAnalysis(suggestion, { engine: "llm", rules: { tasks: [draft] } }, { status: "done", completionBasis: "session_goal" });
      assert.equal(safe.status, "in_progress");
      assert.equal(safe.progress, null);
      assert.doesNotMatch(JSON.stringify(safe), /Invented validation|All good/);
    }
  }
});

test("quote, conditional, resolved and older checks are not current blockers", () => {
  for (const text of ["测试已全部通过，没有测试失败。", "No tests failed.", "已更新文案“还没验证完”。", "If verification failed, retry it.", "验收通过。"]) {
    assert.equal(rule(session(text)).status, "done", text);
  }
  const parsed = session("验收通过。", "之前还没验证完，请重新验证。");
  parsed.assistants.unshift({ seq: 3, text: "暂未验证" });
  assert.equal(rule(parsed).status, "done");
  parsed.toolResults = [{ seq: 4, callSeq: 3, nodeReport: { outcome: "reported-fail" } }];
  assert.equal(rule(parsed).status, "in_progress", "a current failing run contradicts a green summary");
  parsed.toolResults.push({ seq: 5, callSeq: 4, nodeReport: { outcome: "reported-pass" } });
  assert.equal(rule(parsed).status, "done");
  parsed.assistants[1].text = "单元测试已通过，还要做真机验证。尚未完成验收。";
  assert.equal(rule(parsed).status, "in_progress", "one pass cannot clear an unrelated gap");
});

test("informal check results count, while resolved history and quoted stage labels do not", () => {
  for (const text of ["没跑测试", "编译通过，但没验证。", "测试还没过", "验证还没完。", "还没测完", "尚待上线验证"]) {
    const result = rule(session(text));
    assert.equal(result.verificationPending, true, text);
    assert.equal(result.progress, null, text);
  }
  for (const text of ["之前测试失败，现在复测通过。", "不需要重新测试，已验收通过。", "已替换「仅完成第一阶段」的提示。",
    "> 本轮输出，尚未全部完成，还没跑测试\n\n复测通过", "Previously tests failed. All tests passed."]) {
    assert.equal(rule(session(text)).status, "done", text);
  }
  assert.equal(rule(session("之前测试失败，尚未复测。")).verificationPending, true);
});

test("planning is distinct from a requested report or implementation, even with a completed planning checklist", () => {
  for (const intent of ["只讨论一下方案，先不改代码。", "我们先聊聊需求", "Let's discuss how to fix it.", "Please discuss the fix only."]) {
    const parsed = session("方案 A 比较简单", intent);
    assert.equal(progressSignals(parsed).discussionOnly, true, intent);
    assert.equal(rule(parsed).status, "backlog");
    assert.equal(rule(parsed).progress, null);
  }
  for (const intent of ["不要写代码，请给我一份调查报告。", "先讨论，再动手改代码。", "讨论方案并输出清单", "先讨论后实现", "Discuss the risks and draft a report."]) {
    assert.equal(progressSignals(session("Result", intent)).discussionTurn, false, intent);
  }
  const failureDiscussion = session("还没验证完，建议先排查原因。", "暂时只讨论为什么测试失败。");
  assert.equal(progressSignals(failureDiscussion).discussionOnly, true);
  assert.equal(rule(failureDiscussion).status, "backlog");
});

test("an unsupported AI percentage cannot turn a normal reply into measured progress", () => {
  const draft = rule(session("我建议分两步处理。", undefined, { todoSnapshots: [] }));
  for (const progress of [95, 100]) {
    const result = trustedAnalysis({ status: "in_progress", progress }, { engine: "llm", rules: { tasks: [draft] } });
    assert.equal(result.progress, null);
  }
});

test("pending verification preserves actual partial counts and independent owner progress", () => {
  const card = { status: "in_progress", sessionContext: { verificationPending: true }, subtasks: [{ done: true }] };
  assert.deepEqual(boundedTodoProgress(card), { value: null });
  for (const progress of [null, undefined]) {
    assert.deepEqual(boundedTodoProgress({ ...card, lockedFields: ["progress"], progress }), { value: null });
  }
  for (const progress of [0, 42]) {
    assert.equal(boundedTodoProgress({ ...card, lockedFields: ["progress"], progress }), null);
  }
  assert.equal(boundedTodoProgress({ ...card, status: "done" }), null);
  assert.equal(boundedTodoProgress({ ...card, subtasks: [{ done: false }] }), null);
});

test("stage-only results and interrupted turns cannot turn a completed plan into overall completion", () => {
  for (const parsed of [
    session("尚未全部完成，只做了第一阶段。"),
    session("Only the first stage is complete."),
    session("无法继续", undefined, { lastTurnEnd: { seq: 6, kind: "error" } }),
    session("准备执行", undefined, { lastTurnEnd: { seq: 6, kind: "interrupted" } }),
  ]) {
    const result = rule(parsed);
    assert.notEqual(result.status, "done");
    assert.equal(result.progress, null);
    assert.equal(result.completionBasis, null);
  }
});
