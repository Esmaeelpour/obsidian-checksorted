import type { SortContext } from "./context";

// The heading that starts the completed area, as text and as a matcher.

export function getHeaderStr(ctx: SortContext): string {
	const level = +ctx.settings.completedAreaHierarchy;
	return `${"#".repeat(level)} ${ctx.settings.completedAreaName}`;
}

export function getHeaderRegex(ctx: SortContext): RegExp {
	const hashes = escapeRegex(
		"#".repeat(+ctx.settings.completedAreaHierarchy)
	);
	const name = escapeRegex(ctx.settings.completedAreaName);
	return new RegExp(`^${hashes}\\s+${name}\\s*$`, "m");
}

export function escapeRegex(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
