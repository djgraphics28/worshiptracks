/**
 * The song that keeps playing while the team moves between pages.
 *
 * A player page attaches to the session for its song. When the page is left while the song
 * plays, the session stays alive in the background and the bottom bar controls it; when the
 * page is left while stopped, the session is closed so its decoded stems free their memory.
 */
import { useSyncExternalStore } from 'react';
import type { ChannelMix } from '@/components/player/channel-strip';
import { Multitrack } from '@/lib/multitrack';
import type { SongSummary, Track } from '@/types';

export type Mix = Record<number, ChannelMix>;

export interface Settings {
    mix: Mix;
    master: number;
    split: boolean;
    loopSection: number | null;
}

export interface Session extends Settings {
    key: string;
    song: SongSummary;
    tracks: Track[];
    /** The page the song was started from, to go back to it from the bottom bar. */
    href: string;
    engine: Multitrack;
    attached: boolean;
    ready: boolean;
    progress: { loaded: number; total: number; error: string | null };
    peaks: Float32Array | null;
    onEnded: (() => void) | null;
}

let session: Session | null = null;
/** Each song's last mix, so switching keys or coming back to a song keeps it. */
const remembered = new Map<number, Settings>();
let version = 0;
const listeners = new Set<() => void>();

function changed() {
    version++;
    for (const listener of listeners) listener();
}

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useNowPlaying() {
    useSyncExternalStore(subscribe, () => version);
    return session;
}

export function tracksKey(tracks: Track[]) {
    return tracks.map((track) => `${track.id}:${track.url}`).join('|');
}

/** The settings to restore when a player page opens a song: the playing one's, or its last mix. */
export function savedSettings(key: string, songId: number): Settings | null {
    if (session?.key === key) return session;
    return remembered.get(songId) ?? null;
}

export function remember(songId: number, settings: Settings) {
    remembered.set(songId, { ...settings });
}

/** Where the song is and whether it plays, to carry over when it's reloaded in another key. */
export function position(songId: number) {
    if (session?.song.id !== songId) return null;
    return { at: session.engine.position, playing: session.engine.playing };
}

/** A different song playing in the background that opening this page would stop. */
export function playingElsewhere(key: string, href: string) {
    if (!session || session.key === key || session.href === href || !session.engine.playing) return null;
    return session;
}

export function attach(
    song: SongSummary,
    tracks: Track[],
    href: string,
    settings: Settings,
    peaksOf: (engine: Multitrack) => Float32Array,
) {
    const key = tracksKey(tracks);
    if (session?.key === key) {
        session.attached = true;
        session.href = href;
        changed();
        return session;
    }
    close();

    const engine = new Multitrack();
    const created: Session = {
        ...settings,
        key,
        song,
        tracks,
        href,
        engine,
        attached: true,
        ready: false,
        progress: { loaded: 0, total: tracks.length, error: null },
        peaks: null,
        onEnded: null,
    };
    engine.onEnded = () => {
        created.onEnded?.();
        changed();
    };
    session = created;
    changed();

    engine
        .load(tracks, (loaded, total) => {
            created.progress = { loaded, total, error: null };
            changed();
        })
        .then(() => {
            if (session !== created) return;
            created.peaks = peaksOf(engine);
            created.ready = true;
            changed();
        })
        .catch((error: Error) => {
            if (error.name === 'AbortError' || session !== created) return;
            created.progress = { ...created.progress, error: error.message };
            changed();
        });
    return created;
}

/** The player page was left: keep a playing song going, let go of a stopped one. */
export function detach(left: Session) {
    if (session !== left) return;
    left.attached = false;
    left.onEnded = null;
    if (left.engine.playing) changed();
    else close();
}

export function close() {
    if (!session) return;
    session.engine.dispose();
    session = null;
    changed();
}

export async function toggle() {
    if (!session?.ready) return;
    if (session.engine.playing) session.engine.pause();
    else await session.engine.play();
    changed();
}
