/** Whether the user finished (or skipped) onboarding: localStorage `vermilion.onboarding` = {"version":1,"done":true}. */
const KEY = "vermilion.onboarding";

export function isOnboardingDone(): boolean {
	try {
		const raw = window.localStorage.getItem(KEY);
		if (!raw) return false;
		const value: unknown = JSON.parse(raw);
		return (
			typeof value === "object" && value !== null && "version" in value && value.version === 1 && "done" in value && value.done === true
		);
	} catch {
		// Storage blocked or corrupted: treat as not done, so the user still gets onboarding.
		return false;
	}
}

export function markOnboardingDone() {
	try {
		window.localStorage.setItem(KEY, JSON.stringify({ version: 1, done: true }));
	} catch {
		// Storage blocked (private mode, quota): onboarding simply shows again next time.
	}
}
