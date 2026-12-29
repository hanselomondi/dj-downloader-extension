import { type AddResult } from '../lib/crate';
import { type SongState } from '../lib/messages';
import { displayName, type Track, trackKey } from '../lib/track';
import { readNowPlaying, readRow, rowSlot } from './read';
import { SELECTORS } from './selectors';

/** What the Spotify page needs from the extension; tests pass a fake. */
export interface SpotifyApi {
  /** One state per track, in order. */
  songStates(tracks: Track[]): Promise<SongState[]>;
  add(track: Track): Promise<AddResult>;
  /** Call `onChange` whenever the crate or library changes. */
  onChange(onChange: () => void): void;
}

type ButtonState = SongState | 'adding' | 'error';

const BUTTON = 'button[data-cratedigger]';
const STYLE_ID = 'cratedigger-style';

const LABELS: Record<ButtonState, string> = {
  new: '+ Crate',
  adding: 'Adding…',
  'in-crate': '✓ In crate',
  owned: '✓ Have it',
  error: 'Try again',
};

const DESCRIPTIONS: Record<ButtonState, (name: string) => string> = {
  new: (name) => `Add ${name} to your crate`,
  adding: (name) => `Adding ${name} to your crate`,
  'in-crate': (name) => `${name} is in your crate`,
  owned: (name) => `You already have ${name}`,
  error: (name) => `Couldn't add ${name}. Try again`,
};

// Spotify's own colours, so the button looks at home.
const STYLE = `
${BUTTON} {
  flex-shrink: 0;
  margin-inline-end: 12px;
  padding: 2px 10px;
  border: 1px solid #1ed760;
  border-radius: 999px;
  background: transparent;
  color: #1ed760;
  font: 700 12px/1.6 inherit;
  white-space: nowrap;
  cursor: pointer;
}
${BUTTON}:hover:not(:disabled) { background: #1ed760; color: #000; }
${BUTTON}:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
${BUTTON}:disabled { border-color: transparent; color: #b3b3b3; cursor: default; }
${BUTTON}[data-state="error"] { border-color: #f3727f; color: #f3727f; }
`;

/** The song a button stands for; changes when Spotify reuses the row for another song. */
interface Placed {
  key: string;
  track: Track;
}

/** Keeps a "+ Crate" button on every song Spotify shows. */
export class CrateButtons {
  /** Known states by track key. */
  private readonly states = new Map<string, ButtonState>();
  /** Keys being looked up now. */
  private readonly asking = new Set<string>();
  /** Every button we made, and its song. */
  private readonly placed = new Map<HTMLButtonElement, Placed>();

  constructor(
    private readonly page: Document,
    private readonly api: SpotifyApi,
  ) {}

  /**
   * Add buttons where they're missing and fix ones whose row now shows another song
   * (Spotify reuses rows as you scroll). Looks up songs it hasn't seen.
   */
  scan(): void {
    const found: { slot: Element; track: Track }[] = [];
    for (const row of this.page.querySelectorAll(SELECTORS.row)) {
      const track = readRow(row);
      if (track) found.push({ slot: rowSlot(row), track });
    }
    const nowPlaying = readNowPlaying(this.page);
    if (nowPlaying) found.push(nowPlaying);

    const unknown: Track[] = [];
    for (const { slot, track } of found) {
      const key = trackKey(track);
      this.place(slot, key, track);
      if (!this.states.has(key) && !this.asking.has(key)) {
        this.asking.add(key);
        unknown.push(track);
      }
    }
    if (unknown.length > 0) void this.lookUp(unknown);
  }

  /**
   * The crate or library changed: ask again about the songs on the page, keeping the
   * old labels until the answer comes. Songs off the page are asked about when they return.
   */
  refresh(): void {
    const visible = new Map<string, Track>();
    for (const { key, track } of this.connected()) visible.set(key, track);
    for (const key of this.states.keys()) {
      if (!visible.has(key)) this.states.delete(key);
    }
    for (const key of visible.keys()) this.asking.add(key);
    if (visible.size > 0) void this.lookUp([...visible.values()]);
  }

  private place(slot: Element, key: string, track: Track): void {
    const existing = slot.querySelector<HTMLButtonElement>(`:scope > ${BUTTON}`);
    const placed = existing && this.placed.get(existing);
    if (existing && placed) {
      if (placed.key !== key) {
        placed.key = key;
        placed.track = track;
        this.show(existing, placed);
      }
      return;
    }
    // A button we don't know was left by an earlier copy of the extension.
    existing?.remove();
    const button = this.page.createElement('button');
    const fresh: Placed = { key, track };
    button.type = 'button';
    button.dataset.cratedigger = '';
    button.addEventListener('click', (event) => {
      stop(event);
      void this.add(fresh.key, fresh.track);
    });
    // Double-clicking a row plays it; the button shouldn't.
    button.addEventListener('dblclick', stop);
    this.placed.set(button, fresh);
    this.show(button, fresh);
    slot.prepend(button);
  }

  private show(button: HTMLButtonElement, { key, track }: Placed): void {
    const state = this.states.get(key) ?? 'new';
    const description = DESCRIPTIONS[state](displayName(track));
    if (button.dataset.state === state && button.title === description) return;
    button.dataset.state = state;
    button.textContent = LABELS[state];
    button.title = description;
    button.setAttribute('aria-label', description);
    button.disabled = state !== 'new' && state !== 'error';
  }

  /** The songs of buttons still on the page; forgets the rest. */
  private connected(): Placed[] {
    const result: Placed[] = [];
    for (const [button, placed] of this.placed) {
      if (button.isConnected) result.push(placed);
      else this.placed.delete(button);
    }
    return result;
  }

  /** Bring every button on the page up to date. */
  private render(): void {
    this.connected(); // drop buttons Spotify threw away
    for (const [button, placed] of this.placed) this.show(button, placed);
  }

  private async lookUp(tracks: Track[]): Promise<void> {
    let states: SongState[] = [];
    try {
      states = await this.api.songStates(tracks);
    } catch {
      // The extension was reloaded or updated: leave the buttons as "+ Crate".
    }
    tracks.forEach((track, index) => {
      const key = trackKey(track);
      this.asking.delete(key);
      this.states.set(key, states[index] ?? 'new');
    });
    this.render();
  }

  private async add(key: string, track: Track): Promise<void> {
    this.states.set(key, 'adding');
    this.render();
    try {
      const result = await this.api.add(track);
      this.states.set(key, result.owned > 0 ? 'owned' : 'in-crate');
    } catch {
      this.states.set(key, 'error');
    }
    this.render();
  }
}

function stop(event: Event): void {
  event.stopPropagation();
  event.preventDefault();
}

/**
 * Start adding buttons to the Spotify page, and keep them there as Spotify redraws it.
 * Returns a function that stops watching the page.
 */
export function startSpotify(
  page: Document,
  api: SpotifyApi,
  later: (callback: () => void) => void = (callback) => setTimeout(callback, 150),
): () => void {
  if (!page.getElementById(STYLE_ID)) {
    const style = page.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE;
    page.head.append(style);
  }
  const buttons = new CrateButtons(page, api);
  // Spotify changes the page constantly (the progress bar alone, every second), so
  // gather changes and scan at most a few times a second.
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    later(() => {
      scheduled = false;
      buttons.scan();
    });
  });
  observer.observe(page.body, { childList: true, subtree: true });
  api.onChange(() => {
    buttons.refresh();
  });
  buttons.scan();
  return () => {
    observer.disconnect();
  };
}
