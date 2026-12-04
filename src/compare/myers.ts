// Myers' O(ND) difference algorithm ("An O(ND) Difference Algorithm and Its Variations", 1986), in
// linear space: the middle snake splits each region in two, regions wait on a stack, not the call
// stack, so a long file can't overflow it. Over arrays of numbers: callers turn lines or words into
// ids. Pure.

/** `a[aStart, aEnd)` replaced by `b[bStart, bEnd)`; one side may be empty. */
export interface Edit {
	aStart: number;
	aEnd: number;
	bStart: number;
	bEnd: number;
}

/**
 * The edits that turn `a` into `b`, in order, none touching the next. Shortest, unless a region
 * needs more than `maxCost` edits: that region is replaced whole, so very different texts stay fast.
 */
export function myers(a: ArrayLike<number>, b: ArrayLike<number>, maxCost = 4000): Edit[] {
	const edits: Edit[] = [];
	const regions: number[][] = [[0, a.length, 0, b.length]];
	for (let r = regions.pop(); r; r = regions.pop()) {
		let [a0, a1, b0, b1] = r as [number, number, number, number];
		while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) a0++, b0++;
		while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) a1--, b1--;
		if (a0 === a1 && b0 === b1) continue;
		if (a0 === a1 || b0 === b1) {
			edits.push({ aStart: a0, aEnd: a1, bStart: b0, bEnd: b1 });
			continue;
		}
		const snake = middleSnake(a, a0, a1 - a0, b, b0, b1 - b0, Math.ceil(maxCost / 2));
		if (!snake) {
			edits.push({ aStart: a0, aEnd: a1, bStart: b0, bEnd: b1 });
			continue;
		}
		const [x, y, u, v] = snake;
		regions.push([a0 + u, a1, b0 + v, b1], [a0, a0 + x, b0, b0 + y]);
	}
	return merged(edits.sort((p, q) => p.aStart - q.aStart || p.bStart - q.bStart));
}

/** Edits that touch, joined. */
function merged(edits: Edit[]): Edit[] {
	const out: Edit[] = [];
	for (const e of edits) {
		const last = out[out.length - 1];
		if (last && last.aEnd === e.aStart && last.bEnd === e.bStart) {
			last.aEnd = e.aEnd;
			last.bEnd = e.bEnd;
		} else out.push({ ...e });
	}
	return out;
}

/**
 * The middle snake of the region `a[a0, a0 + n)`, `b[b0, b0 + m)`: `[x, y, u, v]`, from `(x, y)` to
 * `(u, v)` in the region's coordinates, on a shortest edit path. `null` past `limit` steps each way.
 * Forward paths are kept in `vf` by diagonal `k = x - y`; backward ones in `vb`, measured from the end.
 */
function middleSnake(a: ArrayLike<number>, a0: number, n: number, b: ArrayLike<number>, b0: number, m: number, limit: number): [number, number, number, number] | null {
	const max = Math.ceil((n + m) / 2);
	const off = max + 1;
	const vf = new Int32Array(2 * max + 3);
	const vb = new Int32Array(2 * max + 3);
	const delta = n - m;
	const odd = (delta & 1) !== 0;
	for (let d = 0; d <= max; d++) {
		if (d > limit) return null;
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && vf[off + k - 1]! < vf[off + k + 1]!) ? vf[off + k + 1]! : vf[off + k - 1]! + 1;
			let y = x - k;
			const sx = x;
			const sy = y;
			while (x < n && y < m && a[a0 + x] === b[b0 + y]) x++, y++;
			vf[off + k] = x;
			const c = delta - k;
			if (odd && c >= -(d - 1) && c <= d - 1 && x + vb[off + c]! >= n) return [sx, sy, x, y];
		}
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && vb[off + k - 1]! < vb[off + k + 1]!) ? vb[off + k + 1]! : vb[off + k - 1]! + 1;
			let y = x - k;
			const sx = x;
			const sy = y;
			while (x < n && y < m && a[a0 + n - 1 - x] === b[b0 + m - 1 - y]) x++, y++;
			vb[off + k] = x;
			const c = delta - k;
			if (!odd && c >= -d && c <= d && x + vf[off + c]! >= n) return [n - x, m - y, n - sx, m - sy];
		}
	}
	return null;
}
