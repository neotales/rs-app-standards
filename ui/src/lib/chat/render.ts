/**
 * Safe transcript segmentation: plain prose plus fenced code blocks.
 *
 * Message text is always rendered as text (never HTML). This splitter is
 * the only structure the transcript renderer honours: fenced blocks become
 * code blocks with a language label and copy button; everything else —
 * including markdown punctuation, links, and any markup-like text — stays
 * literal. An unterminated fence (a reply still streaming) tails as code.
 */

/** One renderable piece of a message. */
export type MessageSegment =
	{ type: 'text'; text: string } | { type: 'code'; text: string; lang: string };

/** Split message text into prose and fenced-code segments, keeping the language. */
export function splitMessageSegments(text: string): MessageSegment[] {
	const segments: MessageSegment[] = [];
	const fence = /```([^\n`]*)\n?([\s\S]*?)(?:```|$)/g;
	let last = 0;
	let match: RegExpExecArray | null;
	while ((match = fence.exec(text)) !== null) {
		if (match.index > last) {
			segments.push({ type: 'text', text: text.slice(last, match.index) });
		}
		const langToken = (match[1] ?? '').trim().split(/\s+/)[0] ?? '';
		const lang = /^[a-z0-9#+\-_.]+$/i.test(langToken) ? langToken.toLowerCase() : 'text';
		segments.push({ type: 'code', text: (match[2] ?? '').replace(/\n$/, ''), lang });
		last = match.index + match[0].length;
		if (!match[0].endsWith('```')) break;
	}
	if (last < text.length) segments.push({ type: 'text', text: text.slice(last) });
	return segments;
}
