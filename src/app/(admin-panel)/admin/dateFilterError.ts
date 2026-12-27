function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) return false;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function dateFilterError({ date_from, date_to }: { date_from: string; date_to: string }) {
  if (date_from && !validDay(date_from)) return "Проверьте дату начала периода.";
  if (date_to && !validDay(date_to)) return "Проверьте дату окончания периода.";
  if (date_from && date_to && date_from > date_to) {
    return "Дата начала должна быть не позже даты окончания.";
  }
}
