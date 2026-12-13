const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(file) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(path.join(__dirname, "../src", file), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  });
  vm.runInNewContext(code.outputText, { exports, require: () => ({}) });
  return exports;
}

const { formatClosingTime, formatScheduleSummaryClient } = load("widgets/admin-settings/ui/WeeklyScheduleEditor.tsx");
const { scheduleRefreshDelay } = load("entities/settings/lib/scheduleRefresh.ts");
const schedule = Array.from({ length: 7 }, (_, index) => ({
  day: index + 1, open_time: "08:00", close_time: "22:00", is_day_off: false,
}));
const closed = { open_time: null, close_time: null, is_day_off: true };

test("schedule summary follows the API for merged consecutive days, full closure and 24 hours", () => {
  assert.equal(formatScheduleSummaryClient(schedule), "Ежедневно 08:00–22:00");
  assert.equal(formatScheduleSummaryClient(schedule.map(d => d.day === 7 ? { ...d, ...closed } : d)),
    "Пн–Сб 08:00–22:00, Вс выходной");
  assert.equal(formatScheduleSummaryClient(schedule.map(d => ({ ...d, ...closed }))), "Магазин временно закрыт");
  assert.equal(formatScheduleSummaryClient(schedule.map(d => ({ ...d, open_time: "00:00", close_time: "24:00" }))), "Круглосуточно (24/7)");
  assert.equal(formatScheduleSummaryClient(schedule.map(d => d.day === 3 ? { ...d, ...closed } : d)),
    "Пн–Вт 08:00–22:00, Ср выходной, Чт–Вс 08:00–22:00");
});

test("mobile numeric keyboard accepts four digits, midnight, partial edits and clearing", () => {
  for (const [raw, display] of [["1915", "19:15"], ["2400", "24:00"], ["191", "19:1"], ["09:00", "09:00"], ["", ""]]) {
    assert.equal(formatClosingTime(raw), display);
  }
});

test("refresh is scheduled for the next Moscow opening, closing or midnight in any browser timezone", () => {
  assert.equal(scheduleRefreshDelay(schedule, new Date("2026-12-13T04:59:58.500Z")), 2500);
  assert.equal(scheduleRefreshDelay(schedule, new Date("2026-12-13T18:59:59Z")), 2000);
  assert.equal(scheduleRefreshDelay(schedule, new Date("2026-12-13T20:59:59Z")), 2000);
  const sundayOff = schedule.map(d => d.day === 7 ? { ...d, ...closed } : d);
  assert.equal(scheduleRefreshDelay(sundayOff, new Date("2026-12-13T18:59:59Z")), 7202000);
});
