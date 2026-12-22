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

const { resolveStoreHours } = load("entities/settings/lib/scheduleRefresh.ts");

test("a point with no local schedule follows the general hours and another can be open 24/7", () => {
  const settings = { schedule, is_open_now: false, current_status_text: "Сегодня выходной", working_hours: "Общие часы" };
  const shared = resolveStoreHours({ working_hours: null }, settings);
  assert.equal(shared.workingHours, "Общие часы");
  assert.equal(shared.statusText, "Сегодня выходной");
  assert.equal(shared.schedule, schedule);
  const alwaysOpen = resolveStoreHours({ working_hours: " КРУГЛОСУТОЧНО " }, settings);
  assert.equal(alwaysOpen.isOpenNow, true);
  assert.equal(alwaysOpen.statusText, "Круглосуточно");
  assert.equal(alwaysOpen.schedule.length, 7);
  assert.ok(alwaysOpen.schedule.every(day => day.open_time === "00:00" && day.close_time === "24:00"));
  const text = resolveStoreHours({ working_hours: "Не круглосуточно" }, settings);
  assert.equal(text.isOpenNow, null);
  assert.equal(text.schedule.length, 0);
});

test("branch status switches on Moscow time boundaries and respects maintenance", () => {
  const branch = { schedule: schedule.map(day => day.day === 7 ? { ...day, ...closed } : day) };
  const at = (utc) => resolveStoreHours(branch, { is_open_now: true }, new Date(utc));
  assert.equal(at("2026-12-12T04:59:59Z").statusText, "Откроется в 08:00");
  assert.equal(at("2026-12-12T05:00:00Z").isOpenNow, true);
  assert.equal(at("2026-12-12T18:59:59Z").statusText, "Открыто до 22:00");
  assert.equal(at("2026-12-12T19:00:00Z").isOpenNow, false);
  assert.equal(at("2026-12-12T21:00:00Z").statusText, "Сегодня выходной");
  const paused = resolveStoreHours({ working_hours: "24/7" }, { maintenance_mode: true, current_status_text: "Техработы" });
  assert.equal(paused.isOpenNow, false);
  assert.equal(paused.statusText, "Техработы");
});
