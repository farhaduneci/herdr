const MINUTE = 60_000, HOUR = 60 * MINUTE;
const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "5m ago", "3h ago", "yesterday 18:40", "20 Dec 18:40".
export function ago(time, now = Date.now()) {
  if (!time) return "";
  const passed = now - time;
  if (passed < MINUTE) return "just now";
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)}m ago`;
  const then = new Date(time), today = new Date(now);
  if (then.toDateString() === today.toDateString()) return `${Math.floor(passed / HOUR)}h ago`;
  const clock = `${pad(then.getHours())}:${pad(then.getMinutes())}`;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (then.toDateString() === yesterday.toDateString()) return `yesterday ${clock}`;
  const year = then.getFullYear() === today.getFullYear() ? "" : ` ${then.getFullYear()}`;
  return `${then.getDate()} ${MONTHS[then.getMonth()]}${year} ${clock}`;
}
