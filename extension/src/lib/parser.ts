import { parseTrackName, type Track } from './track';

export interface SkippedLine {
  /** 1-based line number in the pasted text. */
  line: number;
  text: string;
  reason: string;
}

export interface ParsedList {
  tracks: Track[];
  skipped: SkippedLine[];
}

const HEADING = /^#{1,6}\s/;
const RULE = /^([-*_])(\s*\1){2,}$/;
/** `- `, `* `, `+ `, `1. ` or `1) `, then an optional `[ ]` / `[x]` checkbox. */
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
/** Bold, strikethrough, code and `*italic*`. Single `_` is left alone: it appears in names. */
const EMPHASIS = /(\*\*|__|~~|`|\*)(.+?)\1/g;

/**
 * Read a Markdown song list, one song per line:
 *
 *     - Calm Down (feat. Selena Gomez) - Rema, Selena Gomez
 *     - [x] Water - Tyla
 *     3. Ojapiano - Kcee
 *
 * Headings, blank lines and horizontal rules are ignored; anything else that isn't a
 * song is reported with the reason.
 */
export function parseSongList(markdown: string): ParsedList {
  const tracks: Track[] = [];
  const skipped: SkippedLine[] = [];
  markdown.split(/\r?\n/).forEach((raw, index) => {
    const text = raw.trim();
    if (text === '' || HEADING.test(text) || RULE.test(text)) return;
    const name = stripMarkdown(text.replace(LIST_MARKER, ''));
    const track = parseTrackName(name);
    if (track) {
      tracks.push(track);
    } else {
      skipped.push({ line: index + 1, text, reason: 'Write it as "Song - Artist".' });
    }
  });
  return { tracks, skipped };
}

function stripMarkdown(text: string): string {
  return text.replace(LINK, '$1').replace(EMPHASIS, '$2');
}
