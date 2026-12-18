import { isBannedHueHex, type LogSegment } from './client.js';

/**
 * Bounded SGR → {@link LogSegment} parser for representative terminal
 * lines (the labelled example pipeline stream in static mode).
 *
 * This mirrors the server sanitizer's allowlist exactly (`0, 1, 2, 3,
 * 22, 23, 30–37, 39, 90–97` plus truecolor foreground `38;2;r;g;b`):
 * background and 256-color forms are consumed but rejected, OSC
 * (including hyperlinks), cursor/erase and other CSI finals, and
 * charset escapes are stripped with their parameters, and `\r` plus
 * other C0 controls are dropped. Cyan-family codes (36/96, and any
 * truecolor in the banned HSL 165–205 band) render as the default
 * foreground — the zero-cyan rule applies here too. Segments carry
 * plain text only, so rendering stays text nodes, never raw HTML.
 *
 * The standard palette is defined as RGB triples (converted to hex at
 * runtime) so no colour literal lands in UI source.
 */

/** Maximum source characters scanned from one line. */
export const MAX_ANSI_SOURCE_CHARS = 4096;

/** Maximum segments kept from one line (mirrors the server cap). */
export const MAX_ANSI_SEGMENTS = 32;

type Rgb = readonly [number, number, number];

/** Standard/bright SGR foreground palette (36 and 96 intentionally absent). */
const PALETTE: Readonly<Record<number, Rgb>> = {
	30: [58, 63, 75],
	31: [179, 38, 30],
	32: [30, 126, 52],
	33: [154, 107, 0],
	34: [36, 86, 200],
	35: [162, 28, 175],
	37: [232, 232, 232],
	90: [107, 114, 128],
	91: [229, 115, 107],
	92: [76, 195, 138],
	93: [229, 192, 123],
	94: [110, 168, 254],
	95: [208, 138, 230],
	97: [255, 255, 255]
};

function rgbToHex([r, g, b]: Rgb): string {
	const part = (value: number) => value.toString(16).padStart(2, '0');
	return `#${part(r)}${part(g)}${part(b)}`;
}

function paletteFg(code: number): string | null {
	const rgb = PALETTE[code];
	return rgb === undefined ? null : rgbToHex(rgb);
}

/**
 * Parses SGR styling out of one line into safe segments. Malformed or
 * split sequences degrade to dropped input (never a throw): an
 * unterminated sequence at the end is discarded, and oversized input
 * is cut at {@link MAX_ANSI_SOURCE_CHARS} with at most
 * {@link MAX_ANSI_SEGMENTS} segments kept.
 */
export function parseSgrSegments(input: string): LogSegment[] {
	const chars = [...input.slice(0, MAX_ANSI_SOURCE_CHARS)];
	const segments: LogSegment[] = [];
	let buffer = '';
	let fg: string | null = null;
	let bold = false;
	let dim = false;
	let italic = false;

	function flush(
		styleFg: string | null,
		styleBold: boolean,
		styleDim: boolean,
		styleItalic: boolean
	) {
		if (buffer === '' || segments.length >= MAX_ANSI_SEGMENTS) {
			buffer = '';
			return;
		}
		segments.push({
			text: buffer,
			fg: styleFg,
			bold: styleBold,
			dim: styleDim,
			italic: styleItalic
		});
		buffer = '';
	}

	let i = 0;
	while (i < chars.length) {
		if (segments.length >= MAX_ANSI_SEGMENTS) break;
		const ch = chars[i];
		if (ch === '\u001b') {
			if (i + 1 >= chars.length) break;
			const next = chars[i + 1];
			if (next === '[') {
				let j = i + 2;
				while (j < chars.length && !/[@-~]/.test(chars[j])) j += 1;
				if (j >= chars.length) break;
				if (chars[j] === 'm') {
					const raw = chars.slice(i + 2, j).join('');
					const params = raw.split(';').map((piece) => {
						const trimmed = piece.trim();
						if (trimmed === '') return 0;
						const parsed = Number.parseInt(trimmed, 10);
						return Number.isNaN(parsed) ? -1 : parsed;
					});
					const oldFg: string | null = fg;
					const oldBold: boolean = bold;
					const oldDim: boolean = dim;
					const oldItalic: boolean = italic;
					let k = 0;
					while (k < params.length) {
						const code = params[k];
						if (code === 0) {
							fg = null;
							bold = false;
							dim = false;
							italic = false;
						} else if (code === 1) bold = true;
						else if (code === 2) dim = true;
						else if (code === 3) italic = true;
						else if (code === 22) {
							bold = false;
							dim = false;
						} else if (code === 23) italic = false;
						else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
							fg = paletteFg(code);
						} else if (code === 39) fg = null;
						else if (code === 38) {
							if (
								k + 4 < params.length &&
								params[k + 1] === 2 &&
								params.slice(k + 2, k + 5).every((v) => v >= 0 && v <= 255)
							) {
								const candidate = rgbToHex([params[k + 2], params[k + 3], params[k + 4]]);
								fg = isBannedHueHex(candidate) ? null : candidate;
								k += 4;
							} else if (k + 2 < params.length && params[k + 1] === 5) {
								k += 2; // 256-color foreground: consumed, rejected (v1)
							}
						} else if (code === 48) {
							if (k + 4 < params.length && params[k + 1] === 2) k += 4;
							else if (k + 2 < params.length && params[k + 1] === 5) k += 2;
						}
						k += 1;
					}
					if (fg !== oldFg || bold !== oldBold || dim !== oldDim || italic !== oldItalic) {
						flush(oldFg, oldBold, oldDim, oldItalic);
					}
				}
				i = j + 1;
			} else if (next === ']') {
				// OSC: consume to BEL or ST (ESC '\'), hyperlinks included.
				let j = i + 2;
				while (j < chars.length) {
					if (chars[j] === '\u0007') {
						j += 1;
						break;
					}
					if (chars[j] === '\u001b' && chars[j + 1] === '\\') {
						j += 2;
						break;
					}
					j += 1;
				}
				i = j;
			} else {
				// Two-character escapes, plus one extra for charset
				// intermediates such as ESC ( B.
				i += 2;
				if ((next === '(' || next === ')' || next === '#' || next === '%') && i < chars.length) {
					i += 1;
				}
			}
			continue;
		}
		if (ch === '\n' || ch === '\t') buffer += ch;
		else if (ch !== '\r') {
			const code = ch.codePointAt(0) ?? 0;
			if (code >= 0x20 && code !== 0x7f) buffer += ch;
		}
		i += 1;
	}
	flush(fg, bold, dim, italic);
	return segments;
}
