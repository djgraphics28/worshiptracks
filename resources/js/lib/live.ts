/**
 * Live: the leader's player leads and every phone in the band plays along in step, each through
 * its owner's in-ear mix.
 *
 * Every device syncs to the server's clock. The leader says "this song position is heard at this
 * moment on the server's clock"; each phone turns that moment into a time on its own audio clock
 * and starts there, so they are all heard together.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { CLICK_CHANNEL, renderClick, type ClickTrack } from '@/lib/click';
import { send } from '@/lib/http';
import { faderGain, Multitrack, type Loop, type Transport } from '@/lib/multitrack';
import * as nowPlaying from '@/lib/now-playing';
import type { SharedProps, SongChart, SongSummary } from '@/types';

export interface LiveTrack {
    id: number;
    name: string;
    instrument: string;
    url: string;
}

export interface LiveListener {
    id: number;
    name: string;
    instrument: string | null;
    ready: boolean;
}

export interface LiveState {
    revision: number;
    conductor: { id: number; name: string; device: string | null } | null;
    setlistId: number | null;
    song: SongSummary | null;
    /** The song's chords and lyrics, written in its recorded key. */
    chart: SongChart | null;
    tracks: LiveTrack[];
    semitones: number;
    tempo: number;
    playing: boolean;
    position: number;
    /** When `position` is heard while playing, in milliseconds on the server's clock. */
    startsAt: number;
    loop: Loop | null;
    /** A setlist's click track playing instead of a song: phones make it from these settings. */
    click: ClickTrack | null;
    /** The setlist item playing, when the leader plays from a setlist. */
    entryId: number | null;
    listeners: LiveListener[];
    /** The next song in the leader's setlist, as planned, for phones to download ahead. */
    next: { songId: number; tracks: LiveTrack[] } | null;
}

/** How loud each kind of stem plays, from 0 (off) to 100, and the master level. */
export interface MonitorMix {
    levels: Record<string, number>;
    master: number;
}

/** Seconds the leader's player waits after play is pressed, so the phones hear about it in time. */
export const LEAD = 0.5;
/** How far a phone may drift from the leader, in seconds, before it lines up again. */
const DRIFT = 0.03;
/** How far the leader's own sound may slip from what the phones were told, in seconds, before it tells them again. */
const SLIP = 0.01;

/** This device's estimate of the server's clock, from quick round trips to it. */
class ServerClock {
    /** Milliseconds to add to this device's clock to read the server's. */
    offset = 0;
    /** How far off the offset might be, in milliseconds: half the quickest round trip. */
    accuracy = Number.POSITIVE_INFINITY;
    private samples: { offset: number; trip: number; at: number }[] = [];
    private syncing: Promise<void> | null = null;

    get synced() {
        return Number.isFinite(this.accuracy);
    }

    /**
     * Measures the clock a few times; the quickest round trip of the last minute gives the offset.
     * The pings go back to back: a page in the background, like the leader's browser behind the
     * lyrics app, gets its timers held back by a second or more.
     */
    sync(rounds = 8) {
        this.syncing ??= (async () => {
            for (let round = 0; round < rounds; round++) {
                const sample = await this.ping();
                if (sample) this.samples.push(sample);
            }
            const now = performance.now();
            this.samples = this.samples.filter((sample) => now - sample.at < 60_000).slice(-40);
            const best = this.samples.reduce<(typeof this.samples)[number] | null>(
                (quickest, sample) => (!quickest || sample.trip < quickest.trip ? sample : quickest),
                null,
            );
            if (best) {
                this.offset = best.offset;
                this.accuracy = best.trip / 2;
            }
        })().finally(() => {
            this.syncing = null;
        });
        return this.syncing;
    }

    /** Resolves once the clock has been measured at least once. */
    ready() {
        return this.synced ? Promise.resolve() : this.sync();
    }

    /** Forgets what it measured, for after the device slept and its clock may have jumped. */
    reset() {
        this.samples = [];
    }

    /** The server's clock now, in milliseconds. */
    now() {
        return performance.timeOrigin + performance.now() + this.offset;
    }

    private async ping() {
        try {
            const sent = performance.now();
            const response = await fetch('/live/clock', { cache: 'no-store', headers: { Accept: 'application/json' } });
            const { now } = (await response.json()) as { now: number };
            const received = performance.now();
            return {
                offset: now - (performance.timeOrigin + (sent + received) / 2),
                trip: received - sent,
                at: received,
            };
        } catch {
            return null;
        }
    }
}

export const clock = new ServerClock();

/** At `performanceTime` (ms), the speakers play the sound for `contextTime` (s) on the audio clock. */
function outputStamp(context: AudioContext) {
    const stamp = context.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime) {
        return { contextTime: stamp.contextTime, performanceTime: stamp.performanceTime };
    }
    const latency = (context.outputLatency || 0) + (context.baseLatency || 0);
    return { contextTime: context.currentTime - latency, performanceTime: performance.now() };
}

/** The time on this device's audio clock whose sound is heard at `performanceMs` on the page's clock. */
export function audioTimeOf(context: AudioContext, performanceMs: number) {
    const stamp = outputStamp(context);
    return stamp.contextTime + (performanceMs - stamp.performanceTime) / 1000;
}

/** The time on this device's audio clock whose sound is heard when the server's clock reads `serverMs`. */
export function audioTimeAt(context: AudioContext, serverMs: number) {
    return audioTimeOf(context, serverMs - clock.offset - performance.timeOrigin);
}

/** When the sound for `contextTime` on this device's audio clock is heard, on the server's clock. */
export function serverTimeAt(context: AudioContext, contextTime: number) {
    const stamp = outputStamp(context);
    return performance.timeOrigin + stamp.performanceTime + (contextTime - stamp.contextTime) * 1000 + clock.offset;
}

/** Where the leader is in the song when the server's clock reads `serverMs`. */
export function leaderPosition(state: Pick<LiveState, 'playing' | 'position' | 'startsAt' | 'loop'>, serverMs: number) {
    if (!state.playing) return state.position;
    const raw = state.position + Math.max(0, serverMs - state.startsAt) / 1000;
    const loop = state.loop;
    if (!loop || raw <= loop.end) return raw;
    return loop.start + ((raw - loop.start) % (loop.end - loop.start));
}

/** The team's live session, kept up to date from the server's event stream. */
export function useLiveState(initial: LiveState | null, enabled = true) {
    const [state, setState] = useState(initial);
    const [connected, setConnected] = useState(false);
    useEffect(() => {
        if (!enabled) return;
        const source = new EventSource('/live/events');
        source.addEventListener('state', (event) => {
            setState(JSON.parse((event as MessageEvent<string>).data) as LiveState | null);
            setConnected(true);
        });
        source.addEventListener('open', () => setConnected(true));
        source.addEventListener('error', () => setConnected(false));
        return () => source.close();
    }, [enabled]);
    return { state, setState, connected };
}

/** This browser tab's name for itself, so the leader's other devices don't lead too. */
export const device = (() => {
    const key = 'worshiptracks.liveDevice';
    if (typeof sessionStorage === 'undefined') return '';
    let name = sessionStorage.getItem(key);
    if (!name) {
        name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem(key, name);
    }
    return name;
})();

interface Announcement {
    device: string;
    take_over: boolean;
    setlist_id: number | null;
    entry_id: number | null;
    song_id: number | null;
    click: ClickTrack | null;
    semitones: number;
    tempo: number;
    playing: boolean;
    position: number;
    starts_at: number;
    loop_start: number | null;
    loop_end: number | null;
}

/**
 * Leads Live from this device's player, on whichever page the leader is: each time the song
 * starts, stops or moves, the phones hear which song position is heard when, and follow.
 */
class Conductor {
    leading = false;
    private setlistId: number | null = null;
    private takeOver = false;
    private session: nowPlaying.Session | null = null;
    private waiting: { session: nowPlaying.Session; transport: Transport } | null = null;
    private sending = false;
    private last: Announcement | null = null;
    /** The session the last announcement was about. */
    private lastKey: string | null = null;
    private unsubscribe: (() => void) | null = null;
    private resync: ReturnType<typeof setInterval> | null = null;
    private slipCheck: ReturnType<typeof setInterval> | null = null;
    private readonly listeners = new Set<() => void>();

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** Leads from this device. Going live takes over from whichever device leads now. */
    lead(setlistId: number | null, { takeOver = false } = {}) {
        if (setlistId !== null) this.setlistId = setlistId;
        if (this.leading) return;
        this.leading = true;
        this.takeOver = takeOver;
        this.unsubscribe = nowPlaying.subscribe(() => this.follow(nowPlaying.current()));
        this.resync = setInterval(() => void clock.sync(4), 20_000);
        this.slipCheck = setInterval(() => this.checkSlip(), 1000);
        this.follow(nowPlaying.current());
        this.changed();
    }

    stop() {
        if (!this.leading) return;
        this.leading = false;
        this.unsubscribe?.();
        if (this.resync) clearInterval(this.resync);
        if (this.slipCheck) clearInterval(this.slipCheck);
        this.release();
        this.session = null;
        this.waiting = null;
        this.last = null;
        this.lastKey = null;
        this.changed();
    }

    /** Takes over the song now playing, and tells the phones where it is. */
    private follow(session: nowPlaying.Session | null) {
        if (session === this.session) return;
        this.release();
        this.session = session;
        if (session) {
            session.engine.lead = LEAD;
            session.engine.onTransport = (transport) => this.announce(session, transport);
            this.announce(session, session.engine.transport());
        } else if (this.last?.playing) {
            // The player was closed while the song played: the phones stop where it was.
            const heard = (clock.now() - this.last.starts_at) / 1000;
            void this.send({
                ...this.last,
                take_over: false,
                playing: false,
                position: this.last.position + Math.max(0, heard),
            });
        }
    }

    private release() {
        if (!this.session) return;
        this.session.engine.onTransport = null;
        this.session.engine.lead = 0;
    }

    /**
     * Once a second while the song plays. A dropout on this device, such as when the computer is
     * busy, holds its sound back from the time the phones were told. The phones follow that time
     * and can't notice, so this device tells them where it really is.
     */
    private checkSlip() {
        const session = this.session;
        const last = this.last;
        if (!session?.engine.playing || !last?.playing || this.lastKey !== session.key) return;
        if (this.waiting || this.sending) return;
        const transport = session.engine.transport();
        const loop =
            last.loop_start !== null && last.loop_end !== null ? { start: last.loop_start, end: last.loop_end } : null;
        const told = leaderPosition(
            { playing: true, position: last.position, startsAt: last.starts_at, loop },
            serverTimeAt(session.engine.context, transport.at),
        );
        let slip = transport.position - told;
        if (loop) {
            const length = loop.end - loop.start;
            slip -= length * Math.round(slip / length);
        }
        if (Math.abs(slip) >= SLIP) this.announce(session, transport);
    }

    /**
     * Sends once the current task is done, so the stop and start of one jump reach the phones as
     * one. A microtask, not a timer: timers in a background page wait a second or more.
     */
    private announce(session: nowPlaying.Session, transport: Transport) {
        const first = !this.waiting;
        this.waiting = { session, transport };
        if (first) queueMicrotask(() => void this.flush());
    }

    private async flush() {
        if (this.sending || !this.waiting) return;
        this.sending = true;
        await clock.ready();
        const waiting = this.waiting;
        this.waiting = null;
        if (waiting && this.leading) {
            const { session, transport } = waiting;
            this.lastKey = session.key;
            await this.send({
                device,
                take_over: this.takeOver,
                setlist_id: this.setlistId,
                entry_id: session.entryId,
                song_id: session.click ? null : session.song.id,
                click: session.click,
                semitones: session.version.semitones,
                tempo: session.version.tempo,
                playing: transport.playing,
                position: Math.max(0, transport.position),
                starts_at: Math.round(serverTimeAt(session.engine.context, transport.at)),
                loop_start: transport.loop?.start ?? null,
                loop_end: transport.loop?.end ?? null,
            });
        }
        this.sending = false;
        if (this.waiting) void this.flush();
    }

    private async send(announcement: Announcement) {
        this.last = announcement;
        const reply = await send<LiveState>('PUT', '/live', announcement);
        if (reply.ok) {
            this.takeOver = false;
        } else if (reply.status === 409 && this.leading) {
            this.stop();
            toast.info('Another device leads Live now. Press Go live to lead from here again.');
        }
    }

    private changed() {
        for (const listener of this.listeners) listener();
    }
}

export const conductor = new Conductor();

/** Whether this device leads Live, for React. */
export function useLeading() {
    return useSyncExternalStore(conductor.subscribe, () => conductor.leading);
}

/**
 * Picks leading back up after this tab reloads, and lets go when another device took over or
 * Live ended: each page load says which device leads.
 */
export function useLeaderFromPage(live: SharedProps['live'], setlistId: number | null = null) {
    const leads = live?.conductorDevice === device;
    useEffect(() => {
        if (leads) conductor.lead(setlistId);
        else conductor.stop();
    }, [leads, setlistId]);
}

export async function endLive() {
    conductor.stop();
    await send('DELETE', '/live');
}

/** Phones and tablets get a lighter audio clock rate, so a whole song's stems fit in their memory. */
function phoneContext() {
    const phone = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
    try {
        return new AudioContext({ latencyHint: 'playback', ...(phone ? { sampleRate: 32_000 } : {}) });
    } catch {
        return new AudioContext({ latencyHint: 'playback' });
    }
}

/**
 * Plays the leader's song on this phone, in step, with only the stems its owner wants to hear:
 * the others are never downloaded, which saves the phone's memory and data.
 */
export class Follower {
    readonly context = phoneContext();
    state: LiveState | null = null;
    mix: MonitorMix;
    /** This device's own adjustment in milliseconds, for earphones that lag, like Bluetooth ones. */
    delay = 0;
    loading: { loaded: number; total: number; error: string | null } = { loaded: 0, total: 0, error: null };
    /** The song whose wanted stems are all loaded. */
    readySongId: number | null = null;
    /** How far from the leader the last check found this phone, in seconds. */
    drift = 0;
    private engine: Multitrack | null = null;
    private version = '';
    private loaded = new Set<number>();
    private requested = new Set<number>();
    private loopKey = '';
    private strikes = 0;
    /** The next song's stems, downloaded while this one plays. */
    private ahead = new Map<string, Promise<ArrayBuffer>>();
    private readonly timer: ReturnType<typeof setInterval>;

    constructor(
        mix: MonitorMix,
        private readonly changed: () => void,
    ) {
        this.mix = mix;
        this.timer = setInterval(() => this.checkDrift(), 1000);
        // A phone call or a locked screen pauses the audio clock: line up again when it runs.
        this.context.addEventListener('statechange', () => {
            this.follow();
            this.changed();
        });
    }

    get playing() {
        return !!this.engine?.playing;
    }

    get duration() {
        return this.engine?.duration ?? 0;
    }

    get position() {
        if (this.engine?.playing) return this.engine.position;
        return this.state?.position ?? 0;
    }

    /** Whether what the leader plays is ready here: the stems this phone wants, or the click it made. */
    get ready() {
        const state = this.state;
        if (state?.click) return !!this.engine;
        return !!state?.song && this.readySongId === state.song.id;
    }

    /** Lets the phone make sound: browsers allow it only from a tap. */
    async unlock() {
        // On iPhones, play through the silent switch like a music app does.
        const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'playback';
        await this.context.resume();
        this.follow(true);
        this.changed();
    }

    get unlocked() {
        return this.context.state === 'running';
    }

    update(state: LiveState | null) {
        this.state = state;
        const version = state?.click
            ? `click:${state.entryId ?? ''}:${JSON.stringify(state.click)}`
            : state?.song
              ? `${state.song.id}:${state.semitones}:${state.tempo}`
              : '';
        if (version !== this.version) {
            this.engine?.dispose();
            this.engine = version ? new Multitrack(this.context) : null;
            this.version = version;
            this.loaded = new Set();
            this.requested = new Set();
            this.readySongId = null;
            this.loading = { loaded: 0, total: 0, error: null };
            this.loopKey = '';
            if (this.engine && state?.click) {
                this.engine.setBuffer(
                    CLICK_CHANNEL,
                    renderClick(state.click, Math.min(32_000, this.context.sampleRate)),
                );
            }
        }
        void this.loadWanted();
        this.applyMix();
        this.follow();
        this.changed();
    }

    setMix(mix: MonitorMix) {
        this.mix = mix;
        void this.loadWanted();
        this.applyMix();
        this.changed();
    }

    setDelay(ms: number) {
        this.delay = ms;
        this.follow(true);
        this.changed();
    }

    /** Checks this phone is still in step, as after the clock was measured anew. */
    resync() {
        this.follow();
    }

    dispose() {
        clearInterval(this.timer);
        this.engine?.dispose();
        void this.context.close();
    }

    private wants(track: LiveTrack) {
        return (this.mix.levels[track.instrument] ?? 0) > 0;
    }

    private async loadWanted() {
        const engine = this.engine;
        const state = this.state;
        if (engine && state?.click) {
            this.downloadNext(state);
            return;
        }
        if (!engine || !state?.song) return;
        const wanted = state.tracks.filter((track) => this.wants(track));
        const missing = wanted.filter((track) => !this.requested.has(track.id));
        if (missing.length === 0) {
            this.markReady(state);
            return;
        }
        missing.forEach((track) => this.requested.add(track.id));
        this.loading = { loaded: this.loaded.size, total: this.requested.size, error: null };
        this.changed();
        try {
            await engine.load(
                missing.map((track) => ({ id: track.id, url: track.url, data: this.ahead.get(track.url) })),
                () => {
                    if (engine !== this.engine) return;
                    this.loading = { ...this.loading, loaded: this.loading.loaded + 1 };
                    this.changed();
                },
            );
        } catch (error) {
            if (engine !== this.engine || (error as Error).name === 'AbortError') return;
            missing.forEach((track) => this.requested.delete(track.id));
            this.loading = { ...this.loading, error: 'A stem could not be downloaded. Check the Wi-Fi.' };
            this.changed();
            return;
        }
        if (engine !== this.engine) return;
        missing.forEach((track) => this.loaded.add(track.id));
        this.applyMix();
        this.follow(true);
        this.markReady(state);
        this.changed();
    }

    private markReady(state: LiveState) {
        const wanted = state.tracks.filter((track) => this.wants(track));
        if (!state.song || !wanted.every((track) => this.loaded.has(track.id))) return;
        this.readySongId = state.song.id;
        this.downloadNext(state);
    }

    /** With this song ready, downloads the stems this phone will want of the next one. */
    private downloadNext(state: LiveState) {
        const wanted = (state.next?.tracks ?? []).filter((track) => this.wants(track));
        const urls = new Set(wanted.map((track) => track.url));
        for (const url of this.ahead.keys()) {
            if (!urls.has(url)) this.ahead.delete(url);
        }
        for (const url of urls) {
            if (this.ahead.has(url)) continue;
            const download = fetch(url).then((response) => {
                if (!response.ok) throw new Error(`Could not download ${url}`);
                return response.arrayBuffer();
            });
            // A failed download is tried again when the song comes up.
            download.catch(() => this.ahead.delete(url));
            this.ahead.set(url, download);
        }
    }

    private applyMix() {
        const engine = this.engine;
        if (!engine || !this.state) return;
        const channels = this.state.click ? [{ id: CLICK_CHANNEL, instrument: 'click' }] : this.state.tracks;
        for (const channel of channels) {
            engine.setGain(channel.id, faderGain(this.mix.levels[channel.instrument] ?? 0));
        }
        engine.setMaster(faderGain(this.mix.master));
    }

    /** How far ahead of the leader this phone plays, in seconds. */
    private offBy(engine: Multitrack, state: LiveState) {
        const heard = serverTimeAt(this.context, this.context.currentTime) - this.delay;
        const off = engine.position - leaderPosition(state, heard);
        if (!state.loop) return off;
        // Either side of the loop's end, one may have gone round already: that's no drift.
        const length = state.loop.end - state.loop.start;
        return off - length * Math.round(off / length);
    }

    /**
     * Lines this phone up with the leader: stopped where they stopped, or playing in step. Playing
     * that is already in step carries on untouched, so the leader saying it again is not heard.
     */
    private follow(force = false) {
        const engine = this.engine;
        const state = this.state;
        if (!engine || !(state?.song || state?.click) || engine.duration === 0 || !this.unlocked || !clock.synced) {
            return;
        }
        const loopKey = state.loop ? `${state.loop.start}-${state.loop.end}` : '';
        if (loopKey !== this.loopKey) {
            this.loopKey = loopKey;
            engine.setLoop(state.loop);
            force = true;
        }
        if (!state.playing) {
            engine.pause();
            if (Math.abs(engine.position - state.position) > 0.01) engine.seek(state.position);
            return;
        }
        if (!force && engine.playing && Math.abs(this.offBy(engine, state)) < DRIFT) return;
        this.strikes = 0;
        void engine.playFrom(state.position, audioTimeAt(this.context, state.startsAt + this.delay));
    }

    /** Every second: when this phone has drifted from the leader twice running, it lines up again. */
    private checkDrift() {
        const engine = this.engine;
        const state = this.state;
        if (!engine?.playing || !state?.playing) {
            this.drift = 0;
            return;
        }
        this.drift = this.offBy(engine, state);
        if (Math.abs(this.drift) > DRIFT) {
            this.strikes++;
            if (this.strikes >= 2) this.follow(true);
        } else {
            this.strikes = 0;
        }
        this.changed();
    }
}
