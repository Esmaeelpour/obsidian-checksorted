// The minimal set of whole-line edits that turns `before` into `after`, as
// character offsets into `before` (all relative to the original text). Lines
// that stay the same are never touched, not even their line breaks, so folds
// and decorations around them survive. Uses Myers' diff, falling back to one
// replacement when the texts are very different.
export function lineChanges(before: string, after: string): { from: number; to: number; text: string }[] {
	const a = before.split("\n");
	const b = after.split("\n");
	const starts = [0];
	for (const line of a) starts.push(starts[starts.length - 1] + line.length + 1);

	// Replace lines a[i0..i1) with b[j0..j1).
	const edit = (i0: number, i1: number, j0: number, j1: number) => {
		const lines = b.slice(j0, j1);
		if (i1 < a.length) return { from: starts[i0], to: starts[i1], text: lines.map((l) => `${l}\n`).join("") };
		// At the end of the note: hang the edit off the previous line's break, so
		// that line itself (often the edge of a fold) is left alone.
		if (i0 > 0) return { from: starts[i0] - 1, to: before.length, text: lines.map((l) => `\n${l}`).join("") };
		return { from: 0, to: before.length, text: lines.join("\n") };
	};

	// Common leading and trailing lines never need touching.
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
	const x0 = a.slice(head, a.length - tail);
	const y0 = b.slice(head, b.length - tail);

	const n = x0.length;
	const m = y0.length;
	const max = n + m;
	const MAX_EDITS = 500;
	const whole = [edit(head, a.length - tail, head, b.length - tail)];
	if (n === 0 || m === 0) return whole;

	// Forward pass, keeping each round's furthest-reaching paths for backtracking.
	const trace: number[][] = [];
	let v = new Array<number>(2 * max + 2).fill(0);
	let found = false;
	for (let d = 0; d <= Math.min(max, MAX_EDITS) && !found; d++) {
		trace.push(v.slice());
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max]) ? v[k + 1 + max] : v[k - 1 + max] + 1;
			let y = x - k;
			while (x < n && y < m && x0[x] === y0[y]) { x++; y++; }
			v[k + max] = x;
			if (x >= n && y >= m) { found = true; break; }
		}
	}
	if (!found) return whole;

	// Walk back to mark which lines of `before` and `after` are kept.
	const keptA = new Array<boolean>(n).fill(false);
	const keptB = new Array<boolean>(m).fill(false);
	let x = n;
	let y = m;
	for (let d = trace.length - 1; d >= 0; d--) {
		v = trace[d];
		const k = x - y;
		const prevK = k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max]) ? k + 1 : k - 1;
		const prevX = v[prevK + max];
		const prevY = prevX - prevK;
		while (x > prevX && y > prevY) { keptA[--x] = true; keptB[--y] = true; }
		x = prevX;
		y = prevY;
	}

	// Group runs of removed/inserted lines into edits.
	const changes: { from: number; to: number; text: string }[] = [];
	let i = 0;
	let j = 0;
	while (i < n || j < m) {
		if (i < n && j < m && keptA[i] && keptB[j]) { i++; j++; continue; }
		const i0 = i;
		const j0 = j;
		while (i < n && !keptA[i]) i++;
		while (j < m && !keptB[j]) j++;
		const next = edit(head + i0, head + i, head + j0, head + j);
		const prev = changes[changes.length - 1];
		// An edit at the very end can start where the previous one stops (after an
		// empty line); merge them so no two edits share a position.
		if (prev && next.from <= prev.to) {
			prev.text += before.slice(prev.to, next.from) + next.text;
			prev.to = Math.max(prev.to, next.to);
		} else {
			changes.push(next);
		}
	}
	return changes;
}
