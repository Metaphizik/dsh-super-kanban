import test from "node:test";
import assert from "node:assert/strict";

import { createLlmAnalyzer } from "../server/analyzer-llm.mjs";
import { providerSessionId } from "../server/native-llm.mjs";
import { aiWorkHoursOpen, DEFAULT_SETTINGS, normalizeSettingsPatch } from "../server/store.mjs";

test("sessionId is attached only for OpenCode providers", () => {
  assert.equal(providerSessionId("opencode-go", "session-abc"), "session-abc");
  assert.equal(providerSessionId("opencode", " session-abc "), "session-abc");
  assert.match(providerSessionId("opencode-go"), /^session-[0-9a-f-]{36}$/);
  assert.equal(providerSessionId("deepseek-account", "session-abc"), undefined);
  assert.equal(providerSessionId("local-fake", "session-abc"), undefined);
});

function fakeLlm(calls) {
  return {
    async prepareCall(config, _signal, configure) {
      const controls = configure ? configure({}, { reasoning: { efforts: [{ id: "high" }] }, defaultMaxTokens: 3000 }) : { maxTokens: 3000 };
      return {
        config: { ...config, ...controls },
        async *stream(options) {
          calls.push(options);
          yield { type: "text-delta", text: JSON.stringify({ sessionSummary: "ok", ignore: true, tasks: [] }) };
          yield { type: "finish", reason: { kind: "stop" }, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        },
      };
    },
  };
}

test("analyzer forwards sessionId to OpenCode but adds none for another provider", async () => {
  const calls = [];
  const analyzer = createLlmAnalyzer({ ctx: { get: (name) => (name === "llm" ? fakeLlm(calls) : undefined) } });
  analyzer.resetBudget(4);
  assert.equal((await analyzer.analyze({ provider: "opencode-go", model: "deepseek-v4.1-flash", digest: "summary", sessionId: "session-src" })).ok, true);
  assert.deepEqual((await analyzer.analyze({ provider: "local-fake", model: "test", digest: "summary", sessionId: "session-src" })).ok, true);
  assert.equal(calls[0].sessionId, "session-src");
  assert.equal(Object.hasOwn(calls[1], "sessionId"), false);
});

test("AI work hours: weekday daytime, boundaries, overnight and disabled", () => {
  const winterThursday = (h, m) => new Date(2026, 11, 24, h, m, 0); // Thursday
  assert.equal(aiWorkHoursOpen(DEFAULT_SETTINGS, winterThursday(8, 59)), false);
  assert.equal(aiWorkHoursOpen(DEFAULT_SETTINGS, winterThursday(9, 0)), true);
  assert.equal(aiWorkHoursOpen(DEFAULT_SETTINGS, winterThursday(17, 59)), true);
  assert.equal(aiWorkHoursOpen(DEFAULT_SETTINGS, winterThursday(18, 0)), false);
  assert.equal(aiWorkHoursOpen(DEFAULT_SETTINGS, new Date(2026, 11, 26, 12, 0, 0)), false); // Saturday
  assert.equal(aiWorkHoursOpen({ aiWorkHoursEnabled: false }, new Date(2026, 11, 26, 3, 0, 0)), true);
  // Sunday 23:30 and Monday 01:00 belong to an overnight Sunday shift.
  const overnight = { aiWorkHoursEnabled: true, aiWorkStart: "22:00", aiWorkEnd: "06:00", aiWorkDays: [7] };
  assert.equal(aiWorkHoursOpen(overnight, new Date(2026, 11, 27, 23, 30, 0)), true);
  assert.equal(aiWorkHoursOpen(overnight, new Date(2026, 11, 28, 1, 0, 0)), true);
  assert.equal(aiWorkHoursOpen(overnight, new Date(2026, 11, 28, 6, 0, 0)), false);
  assert.equal(aiWorkHoursOpen(overnight, new Date(2026, 11, 28, 23, 30, 0)), false); // Monday night
});

test("work-hour settings are normalized and default to local weekdays 09:00–18:00", () => {
  assert.equal(DEFAULT_SETTINGS.aiWorkHoursEnabled, true);
  assert.equal(DEFAULT_SETTINGS.aiWorkStart, "09:00");
  assert.equal(DEFAULT_SETTINGS.aiWorkEnd, "18:00");
  assert.deepEqual(DEFAULT_SETTINGS.aiWorkDays, [1, 2, 3, 4, 5]);
  assert.deepEqual(normalizeSettingsPatch({
    aiWorkHoursEnabled: false, aiWorkStart: "8:5", aiWorkEnd: "18:30", aiWorkDays: [5, 1, 1, 9, "2"],
  }), { aiWorkHoursEnabled: false, aiWorkEnd: "18:30", aiWorkDays: [1, 5] }); // "8:5" is not HH:MM, invalid days are ignored
  assert.deepEqual(normalizeSettingsPatch({ aiWorkHoursEnabled: "yes", aiWorkStart: 900, aiWorkEnd: "25:00", aiWorkDays: "1,2" }), {});
  assert.deepEqual(normalizeSettingsPatch({
    aiWorkHoursEnabled: false, aiWorkStart: "8:05", aiWorkEnd: "18:30", aiWorkDays: [5, 1, 1, 9],
  }), { aiWorkHoursEnabled: false, aiWorkStart: "08:05", aiWorkEnd: "18:30", aiWorkDays: [1, 5] });
});
