export const SHIFT_OPTIONS = [
  { value: "GENERAL", label: "General Shift (9:00 AM – 6:30 PM)" },
  { value: "QA", label: "QA Shift (10:00 AM – 7:00 PM)" },
  { value: "NIGHT", label: "Night Shift (6:30 PM – 8:30 AM)" },
];

export const namedShiftFromRosterDay = (day) => {
  const shift = String(day?.shift_code || day?.shift || "").toUpperCase();
  if (shift === "NIGHT" || shift === "NIGHT_SHIFT") return "NIGHT";
  if (shift === "QA") return "QA";
  if (shift === "GENERAL") return "GENERAL";
  const start = String(day?.shift_start || "");
  if (start.startsWith("10:")) return "QA";
  return "GENERAL";
};

export const shiftBadgeLabel = (day) => {
  const code = namedShiftFromRosterDay(day);
  if (code === "NIGHT") return "Night Shift";
  if (code === "QA") return "QA Shift";
  return "General Shift";
};
