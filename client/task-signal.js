// A file can be inspected while the result is still unverified. Keep the
// explicit human decision available in the drawer, away from bulk acceptance.
function pendingProgressReview(task) {
  const context = task.sessionContext;
  if (!context || task.status === "done" || (task.primarySessionId && context.sessionId !== task.primarySessionId)) return null;
  if (context.verificationPending) return { kind:"review", label:t("待验证"), text:t("补齐验证并核对结果"), rank:2 };
  if (context.progressUnconfirmed) return { kind:"review", label:ATTENTION_LABELS.review, text:t("本轮已结束，任务完成情况待确认"), rank:2 };
  return null;
}

function taskSignal(task, index, now) {
  if (task.archived) return null;
  const pending = task.pendingSessions || [];
  if (pending.length === 1) return { label: pending[0].label, text: pending[0].title, rank: 0 };
  if (pending.length > 1) return { label: t("{0} 个会话待处理", [pending.length]), rank: 0 };
  if (task.writeOverlap) return { label: t("可能同时修改"), text: task.writeOverlap.path, rank: 1 };
  const running = task.runningSessions ?? Number(Boolean(task.sessionContext?.isLive));
  const revised = task.needsAcceptanceReview === true && !running && !taskRunningLabel(task)
    ? { kind: "acceptance", label: t("待重新验收"), text: t("验收条件已变更，需重新验收。"), rank: 2 } : null;
  if (task.status === "done") return revised;
  let missingDependency = false;
  for (const link of task.relations || []) {
    if (link.type !== "depends_on") continue;
    const target = index.get(link.taskId);
    if (!target || target.id === task.id) { missingDependency = true; continue; }
    if (target.status !== "done") return { kind: "dependency", label: t("等待依赖"), text: target.title,
      taskId: target.id, rank: 1 };
  }
  // A stale reference is worth showing, but never hides a prerequisite we can open.
  if (missingDependency) return { kind: "dependency", label: t("等待依赖"), text: t("关联任务不可用"), rank: 1 };
  const issue = task.issues?.find((item) => item.severity === "high") || task.issues?.[0];
  if (!task.sessionContext?.isLive && task.sessionContext?.lastTurnEnd === "error") {
    const sessionId = task.sessionContext.sessionId || task.primarySessionId;
    const failure = task.issues?.find((item) => item.sessionId === sessionId) || (issue?.sessionId ? null : issue);
    return { kind: "failed", label: t("执行失败"), text: failure?.text || task.ai?.reason, sessionId, rank: 1 };
  }
  if (task.status === "blocked" || issue) return { kind: issue ? "issue" : "blocked", label: t("待处理问题"), text: issue?.text || task.nextSteps?.[0], rank: 1 };
  // Moving a card clears attention but does not complete its verification.
  // Avoid offering one-click re-acceptance before the checks are finished.
  if (!running && (revised || task.attention === "review" || task.attention === "acceptance" ||
      (!task.attention && task.status === "in_progress" && task.sessionContext?.verificationPending))) {
    const review = pendingProgressReview(task);
    if (review) return review;
  }
  if (revised) return revised;
  if (!running && ["review", "acceptance"].includes(task.attention)) {
    const delivery = primaryArtifactOf(artifactsOf(task));
    const deliverable = delivery?.kind === "deliverable" ? delivery : null;
    const ready = deliverable || task.attention === "acceptance";
    return { kind: ready ? "acceptance" : "review", label: ready ? t("待验收") : ATTENTION_LABELS.review, text: deliverable?.name || task.ai?.reason, rank: 2 };
  }
  if (!running && Object.hasOwn(ATTENTION_LABELS, task.attention)) {
    return { kind: task.attention, label: ATTENTION_LABELS[task.attention], text: task.nextSteps?.[0] || task.ai?.reason, rank: task.attention === "waiting_user" ? 1 : 2 };
  }
  const today = localDateKey(now);
  if (task.dueDate && task.dueDate <= today) {
    return { kind: "due", label: task.dueDate < today ? t("已逾期") : t("今天到期"), text: task.dueDate, rank: 2 };
  }
  if (!running && task.status === "in_progress" && task.lastActivityAt > 0 && now - task.lastActivityAt > 7 * 86400000) {
    return { label: t("久未更新"), text: task.nextSteps?.[0], rank: 3 };
  }
  return null;
}


// A board card and a list row must report the same evidence. A fresh turn can have
// its own numeric estimate, but the previous turn's checklist cannot stand in for it.
function taskOverviewProgress(task, items = subtasksOf(task)) {
  if (statusOf(task) === "done") return null;
  const number = pct(task.progress);
  if (number !== null && task.lockedFields?.includes("progress")) return { value:number, label:taskProgressLabel(task), checklist:false };
  const bounded = boundedTodoProgress(task);
  if (bounded) return bounded.value === null && !task.sessionContext?.verificationPending ? null :
    { value: bounded.value, label: taskProgressLabel(task), checklist: true };
  if (items.length && !hasPendingSessionTurn(task)) {
    const done = items.filter(item => item.done).length;
    return { value: Math.round(100 * done / items.length), label: t("子任务 {0}/{1}", [done, items.length]), checklist: true };
  }
  return number === null ? null : { value: number, label: taskProgressLabel(task), checklist: false };
}

// Manual Done and explicit Accept share a historical completion basis but do
// not imply the same action or receipt.
function manualCompletionInfo(task) {
  if (task.status !== "done" || task.completionBasis !== "user" || task.needsAcceptanceReview === true) return null;
  const verified = isAccepted(task);
  return { verified, label: verified ? t("已人工验收") : t("手动标记完成") };
}

async function submitAcceptance(taskOrSelection, payload) {
  const group = Array.isArray(taskOrSelection);
  const needsGuard = (group ? taskOrSelection : [taskOrSelection]).some(task =>
    task.status === "done" && task.completionBasis === "user" && !isAccepted(task));
  try { return await command(needsGuard ? "task.confirmCompleted" : group ? "task.batch" : "task.accept", payload); }
  catch (error) {
    if (needsGuard && error.code === "unknown-op") throw new Error(t("当前版本不能记录这次验收。请重启并更新看板后重试。"));
    throw error;
  }
}

// A reading cue on the card, not an attention-queue entry or permission to accept.
// Historical imports and records with no completion evidence don't claim a new delivery.
function sessionCompletionLabel(task) {
  if (task.status !== "done" || task.needsAcceptanceReview || isAccepted(task)) return "";
  return ["session_goal", "session_todos"].includes(task.completionBasis) ? t("会话已完成，未经人工验收") : "";
}

const SESSION_STATE_RANK = Object.freeze({
  pending: 0,
  running: 1,
  estimated: 2,
  error: 3,
  interrupted: 4,
  archived: 5,
  idle: 6,
});

// Single source of truth for a task's live session dimension across cards,
// list/attention rows, floating panel, and the task drawer. Pass options.sessionId
// to inspect one specific linked session (e.g. the drawer's primary session row).
function sessionLiveState(task, host, options = null) {
  if (!task || typeof task !== "object") return { kind: "none", label: "", tooltip: "", count: 0, sessions: [] };
  const targetSessionId = options?.sessionId ? String(options.sessionId) : "";
  const rawSessions = Array.isArray(task.sessions) ? task.sessions.filter((item) => item?.id) : [];
  const primaryId = String(task.primarySessionId || task.sessionContext?.sessionId || rawSessions[0]?.id || "");
  const sessionMap = new Map();
  if (primaryId) {
    const matched = rawSessions.find((item) => item.id === primaryId);
    sessionMap.set(primaryId, String(matched?.title || (task.sessionContext?.sessionId === primaryId || !task.sessionContext?.sessionId ? task.sessionContext?.title : "") || ""));
  }
  for (const item of rawSessions) {
    if (!sessionMap.has(item.id)) sessionMap.set(item.id, String(item.title || ""));
  }
  const pendingList = Array.isArray(task.pendingSessions) ? task.pendingSessions.filter(Boolean) : [];
  const pendingById = new Map();
  for (const item of pendingList) {
    if (item.id && !pendingById.has(item.id)) pendingById.set(item.id, item);
    if (item.id && !sessionMap.has(item.id)) sessionMap.set(item.id, String(item.title || ""));
  }
  const hasRunningIds = Array.isArray(task.runningSessionIds);
  const runningSet = new Set(hasRunningIds ? task.runningSessionIds.filter(Boolean) : []);
  for (const id of runningSet) {
    if (!sessionMap.has(id)) sessionMap.set(id, "");
  }
  if (targetSessionId && !sessionMap.has(targetSessionId)) {
    sessionMap.set(targetSessionId, String(task.sessionContext?.sessionId === targetSessionId ? task.sessionContext?.title || "" : ""));
  }

  const contextMatchesPrimary = Boolean(
    task.sessionContext && (!primaryId || !task.sessionContext.sessionId || task.sessionContext.sessionId === primaryId),
  );
  const primaryTurnEnd = contextMatchesPrimary ? (task.sessionContext.lastTurnEnd || null) : null;
  const primaryEstimated = Boolean(contextMatchesPrimary && task.sessionContext.isLive && task.sessionContext.estimated);
  const primaryLive = Boolean(contextMatchesPrimary && task.sessionContext.isLive && !task.sessionContext.estimated);
  const hasSignalOnly = Boolean(!targetSessionId && (pendingList.length || Number(task.runningSessions) > 0 || primaryLive || primaryEstimated || primaryTurnEnd));

  if (sessionMap.size === 0 && !hasSignalOnly) {
    const isExternalOnly = Array.isArray(task.externalRefs) && task.externalRefs.length > 0;
    return { kind: isExternalOnly ? "unknown" : "none", label: "", tooltip: "", count: 0, sessions: [] };
  }

  const pendingPriority = (item) => (typeof INTERACTION_PRIORITY === "object" && INTERACTION_PRIORITY && Object.hasOwn(INTERACTION_PRIORITY, item?.kind)
    ? INTERACTION_PRIORITY[item.kind] : 9);
  const entries = [];
  const inspectList = targetSessionId ? [[targetSessionId, sessionMap.get(targetSessionId) || ""]] : [...sessionMap.entries()];
  for (const [id, title] of inspectList) {
    const isPrimary = Boolean(primaryId && id === primaryId);
    const pending = pendingById.get(id);
    const isRunning = runningSet.has(id) || (isPrimary && primaryLive && !hasRunningIds);
    const nativeArchived = (typeof archiveSessionState === "function" ? archiveSessionState(host, id) : "unknown") === "archived";
    if (pending) {
      entries.push({ id, title, kind: "pending", label: pending.label || t("待你处理"), priority: pendingPriority(pending) });
    } else if (isRunning) {
      entries.push({ id, title, kind: "running", label: t("会话运行中") });
    } else if (nativeArchived) {
      entries.push({ id, title, kind: "archived", label: t("会话已归档") });
    } else if (isPrimary && primaryEstimated) {
      entries.push({ id, title, kind: "estimated", label: t("可能运行中") });
    } else if (isPrimary && primaryTurnEnd === "error") {
      entries.push({ id, title, kind: "error", label: t("上一轮出错") });
    } else if (isPrimary && (primaryTurnEnd === "interrupted" || primaryTurnEnd === "aborted")) {
      entries.push({ id, title, kind: "interrupted", label: t("上一轮中断") });
    } else {
      entries.push({
        id,
        title,
        kind: "idle",
        label: isPrimary && primaryTurnEnd === "completed" ? t("空闲 · 上一轮已完成") : t("会话空闲"),
      });
    }
  }

  if (entries.length === 0) {
    if (pendingList.length) {
      entries.push({ id: "", title: String(pendingList[0].title || ""), kind: "pending", label: pendingList[0].label || t("待你处理"), priority: pendingPriority(pendingList[0]) });
    } else if (Number(task.runningSessions) > 0 || primaryLive) {
      entries.push({ id: "", title: String(task.sessionContext?.title || ""), kind: "running", label: t("会话运行中") });
    } else if (primaryEstimated) {
      entries.push({ id: "", title: String(task.sessionContext?.title || ""), kind: "estimated", label: t("可能运行中") });
    } else if (primaryTurnEnd === "error") {
      entries.push({ id: "", title: String(task.sessionContext?.title || ""), kind: "error", label: t("上一轮出错") });
    } else if (primaryTurnEnd === "interrupted" || primaryTurnEnd === "aborted") {
      entries.push({ id: "", title: String(task.sessionContext?.title || ""), kind: "interrupted", label: t("上一轮中断") });
    } else {
      entries.push({
        id: "",
        title: String(task.sessionContext?.title || ""),
        kind: "idle",
        label: primaryTurnEnd === "completed" ? t("空闲 · 上一轮已完成") : t("会话空闲"),
      });
    }
  }

  entries.sort((first, second) => (SESSION_STATE_RANK[first.kind] ?? 9) - (SESSION_STATE_RANK[second.kind] ?? 9)
    || (first.priority ?? 9) - (second.priority ?? 9));

  const pendingCount = targetSessionId
    ? entries.filter((item) => item.kind === "pending").length
    : Math.max(entries.filter((item) => item.kind === "pending").length, pendingList.length);
  const runningCount = targetSessionId
    ? entries.filter((item) => item.kind === "running").length
    : Math.max(entries.filter((item) => item.kind === "running").length, Number(task.runningSessions) || 0);
  const primaryEntry = primaryId ? entries.find((item) => item.id === primaryId) : null;
  const allArchived = entries.length > 0 && entries.every((item) => item.kind === "archived");

  let kind = "idle";
  let count = entries.length;
  let label = t("会话空闲");

  if (pendingCount > 0) {
    kind = "pending";
    count = pendingCount;
    label = count > 1 ? t("{0} 个会话待处理", [count]) : (entries[0]?.label || pendingList[0]?.label || t("待你处理"));
  } else if (runningCount > 0) {
    kind = "running";
    count = runningCount;
    label = count > 1 ? t("{0} 个会话运行中", [count]) : t("会话运行中");
  } else if (entries[0]?.kind === "estimated") {
    kind = "estimated";
    count = 1;
    label = t("可能运行中");
  } else if (entries[0]?.kind === "error") {
    kind = "error";
    count = 1;
    label = t("上一轮出错");
  } else if (entries[0]?.kind === "interrupted") {
    kind = "interrupted";
    count = 1;
    label = t("上一轮中断");
  } else if (primaryEntry?.kind === "archived" || allArchived) {
    kind = "archived";
    count = entries.filter((item) => item.kind === "archived").length || 1;
    label = t("会话已归档");
  } else {
    kind = "idle";
    count = entries.length;
    label = t("会话空闲");
  }

  const headline = kind === "estimated" ? t("可能运行中（推测，宿主未提供实时状态）") : label;
  let tooltip = headline;
  if (entries.length > 1) {
    const lines = entries.map((item) => [item.label, item.title].filter(Boolean).join(" · "));
    tooltip = [headline, ...lines].join("\n");
  } else if (entries.length === 1) {
    const single = entries[0];
    const baseText = kind === "estimated" ? headline : (single.label || label);
    tooltip = [baseText, single.title].filter(Boolean).join(" · ");
  }

  return { kind, label, tooltip, count, sessions: entries };
}
