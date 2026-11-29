export const initials = (name = "") =>
  name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("") || "?";

// Brand gradients, all dark enough for white initials.
const AVATAR_COLORS = [
  "linear-gradient(135deg, #5b52f0, #8b3dff)", "linear-gradient(135deg, #3a4fd8, #5b52f0)",
  "linear-gradient(135deg, #0b6f8f, #3a4fd8)", "linear-gradient(135deg, #8b3dff, #c026a8)",
  "linear-gradient(135deg, #0e7c7b, #0b6f8f)", "linear-gradient(135deg, #4338ca, #0e7490)",
  "linear-gradient(135deg, #6d28d9, #3a4fd8)",
];
export const avatarColor = (seed = "") => {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};

export const classOf = (year) => (year ? `Class of ${year}` : "Batch not set");
export const roleLine = (p) => [p.job_title, p.company].filter(Boolean).join(" at ") || p.headline || "";
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const fmt = (opts) => new Intl.DateTimeFormat("en-IN", opts);
const fDay = fmt({ day: "numeric" });
const fWeekday = fmt({ weekday: "short" });
const fMonthShort = fmt({ month: "short" });
const fMonthYear = fmt({ month: "long", year: "numeric" });
const fTime = fmt({ hour: "numeric", minute: "2-digit" });
const fFull = fmt({ weekday: "short", day: "numeric", month: "short", year: "numeric" });

export const eventParts = (iso) => {
  const d = new Date(iso);
  return { day: fDay.format(d), weekday: fWeekday.format(d), month: fMonthShort.format(d), monthYear: fMonthYear.format(d), time: fTime.format(d).toLowerCase(), full: fFull.format(d) };
};

export function eventWhen(start, end) {
  const s = eventParts(start);
  if (!end) return `${s.full}, ${s.time}`;
  const e = eventParts(end);
  return s.full === e.full ? `${s.full}, ${s.time} to ${e.time}` : `${s.full}, ${s.time} to ${e.full}, ${e.time}`;
}

export function timeAgo(iso) {
  const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} hr ago`;
  if (secs < 86400 * 7) return `${Math.floor(secs / 86400)} d ago`;
  if (secs < 86400 * 30) return `${Math.floor(secs / (86400 * 7))} wk ago`;
  return `${Math.floor(secs / (86400 * 30))} mo ago`;
}

// <input type="datetime-local"> works with local "YYYY-MM-DDTHH:mm" strings; the API wants UTC ISO.
export const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);

export const JOB_TYPES = { "full-time": "Full-time", "part-time": "Part-time", internship: "Internship", contract: "Contract" };
export const WORK_MODES = { onsite: "On-site", remote: "Remote", hybrid: "Hybrid" };
export const EVENT_TYPES = { reunion: "Reunion", webinar: "Webinar", workshop: "Workshop", meetup: "Meetup", career: "Career" };

export const BRANCHES = [
  "Computer Engineering", "Information Technology", "Electronics & Telecom", "Mechanical Engineering",
  "Chemical Engineering", "Biomedical Engineering", "Civil Engineering", "Electrical Engineering",
];
