import type { DayScheduleItem } from "@/entities/admin-settings";
import type { PublicStoreSettingsResponse } from "../types";
import type { PickupPointResponse } from "@/entities/delivery";

export const DEFAULT_DAYS: DayScheduleItem[] = [
  { day: 1, day_name: "Понедельник", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 2, day_name: "Вторник", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 3, day_name: "Среда", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 4, day_name: "Четверг", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 5, day_name: "Пятница", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 6, day_name: "Суббота", is_day_off: false, open_time: "08:00", close_time: "22:00" },
  { day: 7, day_name: "Воскресенье", is_day_off: false, open_time: "08:00", close_time: "22:00" },
];

const allDay = DEFAULT_DAYS.map(day => ({ ...day, open_time: "00:00", close_time: "24:00" }));

type BranchHours = Pick<PickupPointResponse, "schedule" | "working_hours">;

export function pointSchedule(point?: BranchHours | null) {
  if (point?.schedule?.length === 7) return point.schedule;
  // Older points have only a free-text label. Never infer hours from a partial match.
  return /^(?:круглосуточно(?:\s*\(24\/7\))?|24\s*\/\s*7|24\s*часа)$/i.test(point?.working_hours?.trim() ?? "")
    ? allDay : null;
}

const storeClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Moscow",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function clockAt(now: Date) {
  const parts = Object.fromEntries(storeClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday ?? "") + 1;
  const elapsed = (Number(parts.hour) * 60 + Number(parts.minute)) * 60 + Number(parts.second);
  return { day, elapsed, time: `${parts.hour}:${parts.minute}` };
}

export const scheduleRefreshDelay = (schedule: DayScheduleItem[], now = new Date()): number => {
  const { day, elapsed } = clockAt(now);
  const today = schedule.find(item => item.day === day);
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

export function resolveStoreHours(
  point: BranchHours | null,
  settings: PublicStoreSettingsResponse | null,
  now = new Date(),
) {
  const ownSchedule = pointSchedule(point);
  const ownHours = point?.working_hours?.trim();
  const custom = Boolean(ownHours || ownSchedule);
  const schedule = custom ? ownSchedule ?? [] : settings?.schedule ?? [];
  const workingHours = custom ? ownHours ?? "" : settings?.working_hours?.trim() ?? "";
  const { day, time } = clockAt(now);
  const today = schedule.find(item => item.day === day);
  const hours = { schedule, workingHours, today };
  if (settings?.maintenance_mode) {
    return { ...hours, isOpenNow: false, statusText: settings.current_status_text || "Техническое обслуживание" };
  }
  if (!custom) {
    return { ...hours, isOpenNow: !!settings?.is_open_now, statusText: settings?.current_status_text };
  }
  if (!today) return { ...hours, isOpenNow: null, statusText: workingHours };
  if (today.is_day_off) return { ...hours, isOpenNow: false, statusText: "Сегодня выходной" };
  if (schedule.every(item => !item.is_day_off && item.open_time === "00:00" &&
      (item.close_time === "24:00" || item.close_time === "23:59"))) {
    return { ...hours, isOpenNow: true, statusText: "Круглосуточно" };
  }
  if (today.open_time && time < today.open_time) {
    return { ...hours, isOpenNow: false, statusText: `Откроется в ${today.open_time}` };
  }
  if (today.close_time && time < today.close_time) {
    return { ...hours, isOpenNow: true, statusText: `Открыто до ${today.close_time}` };
  }
  return { ...hours, isOpenNow: false, statusText: "Сегодня закрыто" };
}
