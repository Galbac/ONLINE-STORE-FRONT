import type { DayScheduleItem } from "@/entities/admin-settings";

const storeClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Moscow",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export const scheduleRefreshDelay = (schedule: DayScheduleItem[], now = new Date()): number => {
  const parts = Object.fromEntries(storeClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday ?? "") + 1;
  const today = schedule.find(item => item.day === day);
  const elapsed = (Number(parts.hour) * 60 + Number(parts.minute)) * 60 + Number(parts.second);
  let next = 24 * 60 * 60;
  if (today && !today.is_day_off) {
    for (const time of [today.open_time, today.close_time]) {
      if (!time) continue;
      const seconds = Number(time.slice(0, 2)) * 3600 + Number(time.slice(3, 5)) * 60;
      if (seconds > elapsed && seconds < next) next = seconds;
    }
  }
  return (next - elapsed) * 1000 - now.getMilliseconds() + 1000;
};
