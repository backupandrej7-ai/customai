import { differenceInCalendarDays, formatISO, isValid, parse } from "date-fns";

const commonDateFormats = [
  "yyyy-MM-dd",
  "dd.MM.yyyy",
  "dd/MM/yyyy",
  "MM/dd/yyyy",
  "d MMM yyyy",
  "d MMMM yyyy",
  "MMMM d, yyyy",
  "MMM d, yyyy"
];

export function parseFlexibleDate(raw: string, baseDate = new Date()) {
  for (const format of commonDateFormats) {
    const parsed = parse(raw.trim(), format, baseDate);
    if (isValid(parsed)) {
      return parsed;
    }
  }

  const native = new Date(raw);
  return isValid(native) ? native : null;
}

export function toIsoDate(date: Date) {
  return formatISO(date, { representation: "date" });
}

export function daysUntil(date: Date, reference = new Date()) {
  return differenceInCalendarDays(date, reference);
}

export function isWithinDays(date: Date, dayCount: number, reference = new Date()) {
  const days = daysUntil(date, reference);
  return days >= 0 && days <= dayCount;
}
