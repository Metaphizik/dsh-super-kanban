// DSH v4 keeps a whole durable snapshot per mutation. A clear, unknown
// snapshot or failed projection must never fall through to an older goal.
const phases = new Map([["active", "active"], ["paused", "paused"], ["blocked", "blocked"], ["complete", "done"]]);

function snapshot(goal) {
  const text = typeof goal?.objective === "string" ? goal.objective.trim() : "";
  const status = phases.get(goal?.phase);
  return text && status ? { text, status } : null;
}

export function projectedGoal(state) {
  if (state?.failure) return null;
  const current = state?.current;
  if (!current) return null;
  if (current.goal && typeof current.goal === "object") return snapshot(current.goal);
  // Older checkpoints exposed the objective directly, sometimes as a string.
  const value = typeof current === "string" ? current :
    current.objective || current.description || current.text || current.goal || current.summary;
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  const status = current.phase || current.status || current.state;
  const done = ["done", "completed", "complete"].includes(status) || current.done === true;
  return { text, status: done ? "done" : phases.get(status) || "active" };
}

export function changedGoal(data) {
  if (data.kind !== "goal/change" || data.version !== 1 ||
      !["create", "edit", "pause", "resume", "complete", "block"].includes(data.operation)) return null;
  const goal = snapshot(data.goal);
  if ((data.operation === "complete") !== (goal?.status === "done")) return null;
  return goal;
}
