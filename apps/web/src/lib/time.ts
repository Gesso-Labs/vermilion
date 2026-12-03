const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const sameYear = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const otherYear = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

/** "just now", "5 minutes ago", "yesterday", "Mar 4", "Mar 4, 2025". */
export function timeAgo(iso: string, now = Date.now()): string {
	const then = new Date(iso);
	const diff = now - then.getTime();
	if (diff < MINUTE) return "just now";
	if (diff < HOUR) return relative.format(-Math.floor(diff / MINUTE), "minute");
	if (diff < DAY) return relative.format(-Math.floor(diff / HOUR), "hour");
	if (diff < 7 * DAY) return relative.format(-Math.floor(diff / DAY), "day");
	return (then.getFullYear() === new Date(now).getFullYear() ? sameYear : otherYear).format(then);
}

/** "Good morning" / "Good afternoon" / "Good evening" for the local time. */
export function greeting(date = new Date()): string {
	const hour = date.getHours();
	if (hour < 5 || hour >= 18) return "Good evening";
	if (hour < 12) return "Good morning";
	return "Good afternoon";
}
