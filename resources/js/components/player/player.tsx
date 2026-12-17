import { Link, router } from '@inertiajs/react';
import {
    Columns3,
    Flag,
    LoaderCircle,
    Mic,
    Rows3,
    Pause,
    Play,
    Repeat,
    Save,
    SkipBack,
    SkipForward,
    Square,
    Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ClickArt } from '@/components/click/click-art';
import { SongArt } from '@/components/song-art';
import { Badge, Button } from '@/components/ui';
import { bandParts, instrument, isCue } from '@/lib/instruments';
import { faderGain, wavOf, type Multitrack } from '@/lib/multitrack';
import * as nowPlaying from '@/lib/now-playing';
import type { Mix, Session } from '@/lib/now-playing';
import { cn, formatTime } from '@/lib/utils';
import type { KeyVersions, SongChart, SongKey, SongSummary, Track } from '@/types';
import { BandPanel } from './band-panel';
import { ChannelStrip, type ChannelMix } from './channel-strip';
import { KeyPicker } from './key-picker';
import { ORIGINAL_TEMPO, keyName, tempoName, versionId } from '@/lib/keys';
import { ExportMenu } from './export-menu';
import { ChartPanel } from './chart-editor';
import { MarkerEditor } from './marker-editor';
import { MuteGroups } from './mute-groups';
import { StemWave } from './stem-wave';
import { Timeline } from './timeline';
import { TrackLanes } from './track-lanes';

type TrackView = 'vertical' | 'horizontal';
const VIEW_KEY = 'worshiptracks.trackView';

interface Props {
    song: SongSummary;
    tracks: Track[];
    /** Band parts the tracks should cover. Leave out to start with every stem playing (rehearsal). */
    covered?: string[];
    canManage?: boolean;
    /** Shows the recorder, for the song page of someone who may change the song. */
    canRecord?: boolean;
    autoplay?: boolean;
    onEnded?: () => void;
    aside?: ReactNode;
    /** The keys this song is prepared in, or being prepared in. */
    keys?: SongKey[];
    versions?: KeyVersions;
    /** The key to start in, in semitones from the original (a setlist's choice). */
    semitones?: number;
    /** The tempo to start at, in thousandths of the original (a setlist's choice). */
    tempo?: number;
    /** The page props holding `keys` and `versions`, refreshed while a version is preparing. */
    reloadOnly?: string[];
    /** The song's chords and lyrics, shown following the music. */
    chart?: SongChart | null;
    /** The setlist item this plays, in service mode, so Live knows what comes next. */
    entryId?: number;
}

interface Version {
    semitones: number;
    tempo: number;
}

interface LoadedProps extends Props {
    semitones: number;
    tempo: number;
    onVersionChange: (semitones: number, tempo: number) => void;
    resume: { at: number; playing: boolean } | null;
}

export function Player(props: Props) {
    const versions = props.versions ?? {};
    const [chosen, setChosen] = useState<Version>({
        semitones: props.semitones ?? 0,
        tempo: props.tempo ?? ORIGINAL_TEMPO,
    });
    const id = versionId(chosen.semitones, chosen.tempo);
    const original = chosen.semitones === 0 && chosen.tempo === ORIGINAL_TEMPO;
    const { semitones, tempo } = original || versions[id] ? chosen : { semitones: 0, tempo: ORIGINAL_TEMPO };
    const resume = useRef<{ at: number; playing: boolean } | null>(null);
    const shown = useRef<Version>({ semitones, tempo });
    if (shown.current.semitones !== semitones || shown.current.tempo !== tempo) {
        // A new version (picked, or a setlist's version finishing): carry on from the same spot
        // in the music, which sits later in the song when it's slower.
        const now = nowPlaying.position(props.song.id);
        resume.current = now ? { ...now, at: (now.at * shown.current.tempo) / tempo } : null;
        shown.current = { semitones, tempo };
    }
    const tracks = useMemo(() => {
        const urls = versions[versionId(semitones, tempo)];
        return urls ? props.tracks.map((track) => ({ ...track, url: urls[track.id] ?? track.url })) : props.tracks;
    }, [props.tracks, versions, semitones, tempo]);
    const song = useMemo(
        () =>
            tempo === ORIGINAL_TEMPO
                ? props.song
                : {
                      ...props.song,
                      sections: props.song.sections.map((section) => ({
                          ...section,
                          time: (section.time * ORIGINAL_TEMPO) / tempo,
                      })),
                  },
        [props.song, tempo],
    );

    const key = nowPlaying.tracksKey(tracks);
    const href = typeof window === 'undefined' ? '' : window.location.pathname;
    const [allowed, setAllowed] = useState(() => !nowPlaying.playingElsewhere(key, href));
    const other = nowPlaying.useNowPlaying();

    if (!allowed && other && other.key !== key && other.engine.playing) {
        return (
            <PlayingElsewhere
                session={other}
                onLoad={() => {
                    nowPlaying.close();
                    setAllowed(true);
                }}
            />
        );
    }
    return (
        <LoadedPlayer
            key={key}
            {...props}
            song={song}
            tracks={tracks}
            semitones={semitones}
            tempo={tempo}
            onVersionChange={(next, nextTempo) => setChosen({ semitones: next, tempo: nextTempo })}
            resume={resume.current}
        />
    );
}

function LoadedPlayer({
    song,
    tracks,
    covered,
    canManage = false,
    canRecord = false,
    autoplay = false,
    onEnded,
    aside,
    keys = [],
    reloadOnly = ['keys', 'versions'],
    chart = null,
    entryId,
    semitones,
    tempo,
    onVersionChange,
    resume,
}: LoadedProps) {
    const parts = useMemo(() => bandParts(tracks.map((track) => track.instrument)), [tracks]);
    const engineRef = useRef<Multitrack | null>(null);
    const sessionRef = useRef<Session | null>(null);
    const saved = useMemo(() => nowPlaying.savedSettings(nowPlaying.tracksKey(tracks), song.id), [tracks, song.id]);
    const session = nowPlaying.useNowPlaying();
    const own = session && session === sessionRef.current ? session : null;
    const playheadRef = useRef<HTMLDivElement>(null);
    const meters = useRef(new Map<number, HTMLDivElement>());
    const waves = useRef(new Map<number, HTMLDivElement>());
    const onEndedRef = useRef(onEnded);
    onEndedRef.current = onEnded;

    const loading = own?.progress ?? { loaded: 0, total: tracks.length, error: null };
    const ready = own?.ready ?? false;
    const duration = own?.engine.duration ?? 0;
    const peaks = own?.peaks ?? null;
    const [playing, setPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [master, setMaster] = useState(saved?.master ?? 80);
    const [loopSection, setLoopSection] = useState<number | null>(saved?.loopSection ?? null);
    const [split, setSplit] = useState(saved?.split ?? false);
    const [editingMarkers, setEditingMarkers] = useState(false);
    const [view, setView] = useState<TrackView>(() =>
        typeof window !== 'undefined' && window.localStorage.getItem(VIEW_KEY) === 'horizontal'
            ? 'horizontal'
            : 'vertical',
    );
    // A stem added since the mix was saved (uploaded or recorded) starts at its own defaults.
    const [mix, setMix] = useState<Mix>(() => ({
        ...initialMix(tracks, covered ? new Set(covered) : new Set(parts)),
        ...Object.fromEntries(
            tracks.flatMap((track) => (saved?.mix[track.id] ? [[track.id, saved.mix[track.id]]] : [])),
        ),
    }));

    const sections = song.sections;
    const activeSection = sections.reduce((active, section, index) => (position >= section.time ? index : active), -1);
    const anySolo = Object.values(mix).some((channel) => channel.solo);
    const coveredParts = useMemo(
        () =>
            new Set(
                parts.filter((part) =>
                    tracks.filter((track) => track.instrument === part).every((track) => !mix[track.id]?.mute),
                ),
            ),
        [parts, tracks, mix],
    );
    const cueTracks = tracks.filter((track) => isCue(track.instrument));
    const cuesOn = cueTracks.some((track) => !mix[track.id]?.mute);

    useEffect(() => {
        const href = window.location.pathname;
        const attached = nowPlaying.attach(
            song,
            tracks,
            { semitones, tempo },
            href,
            { mix, master, split, loopSection },
            (engine) => combinedPeaks(engine, tracks),
            entryId ?? null,
        );
        sessionRef.current = attached;
        engineRef.current = attached.engine;
        attached.onEnded = () => {
            setPlaying(false);
            onEndedRef.current?.();
        };
        setPlaying(attached.engine.playing);
        return () => {
            nowPlaying.detach(attached);
            sessionRef.current = null;
            engineRef.current = null;
        };
        // The session is keyed by the tracks; the Player remounts when they change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const engine = engineRef.current;
        if (!ready || !engine || engine.playing || engine.position > 0) return;
        if (resume) engine.seek(resume.at);
        if (resume ? resume.playing : autoplay) void engine.play().then(() => setPlaying(true));
        // Only once the stems are ready: resuming after a key change, or autoplay in service mode.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    useEffect(() => {
        const settings = { mix, master, split, loopSection };
        const current = sessionRef.current;
        if (current) Object.assign(current, settings);
        nowPlaying.remember(song.id, settings);
    }, [mix, master, split, loopSection, song.id]);

    const levels = useMemo(() => {
        const levels = new Map<number, { gain: number; pan: number }>();
        for (const track of tracks) {
            const channel = mix[track.id];
            if (!channel) continue;
            const audible = !channel.mute && (!anySolo || channel.solo);
            levels.set(track.id, {
                gain: audible ? faderGain(channel.volume) : 0,
                pan: split ? (isCue(track.instrument) ? -1 : 1) : channel.pan / 100,
            });
        }
        return levels;
    }, [mix, anySolo, split, tracks]);

    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        for (const [id, level] of levels) {
            engine.setGain(id, level.gain);
            engine.setPan(id, level.pan);
        }
    }, [levels, ready]);

    const version =
        semitones !== 0 || tempo !== ORIGINAL_TEMPO
            ? [
                  semitones !== 0 ? `Key ${keyName(song.key, semitones)}` : null,
                  tempo !== ORIGINAL_TEMPO ? tempoName(song.bpm, tempo) : null,
              ]
                  .filter(Boolean)
                  .join(' · ')
            : null;
    const mixLabel = useMemo(() => {
        const audible = (track: Track) => (levels.get(track.id)?.gain ?? 0) > 0;
        const names = (list: Track[]) =>
            [...new Set(list.map((track) => instrument(track.instrument).label))].join(', ');
        const music = tracks.filter((track) => !isCue(track.instrument));
        const silent = music.filter((track) => !audible(track));
        const playing = music.filter(audible);
        const parts: string[] = [];
        if (silent.length > 0 && playing.length > 0) {
            parts.push(playing.length < silent.length ? `Only ${names(playing)}` : `No ${names(silent)}`);
        }
        if (tracks.some((track) => isCue(track.instrument) && audible(track))) parts.push('with click');
        if (split) parts.push('in-ear split');
        if (version) parts.push(version);
        return parts.join(', ').slice(0, 120);
    }, [levels, tracks, split, version]);

    useEffect(() => engineRef.current?.setMaster(faderGain(master)), [master, ready]);

    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        if (loopSection === null || !sections[loopSection]) {
            engine.setLoop(null);
        } else {
            engine.setLoop({
                start: sections[loopSection].time,
                end: sections[loopSection + 1]?.time ?? engine.duration,
            });
        }
    }, [loopSection, sections, ready]);

    useEffect(() => {
        let frame = 0;
        let lastState = 0;
        const loop = (now: number) => {
            const engine = engineRef.current;
            if (engine) {
                engine.tick();
                const at = engine.position;
                if (playheadRef.current && engine.duration > 0) {
                    playheadRef.current.style.left = `${(at / engine.duration) * 100}%`;
                }
                for (const [id, element] of meters.current) {
                    element.style.setProperty('--level', `${engine.level(id) * 100}%`);
                }
                const played = engine.duration > 0 ? `${(at / engine.duration) * 100}%` : '0%';
                for (const element of waves.current.values()) element.style.setProperty('--p', played);
                if (now - lastState > 120) {
                    lastState = now;
                    setPosition(at);
                    setPlaying(engine.playing);
                }
            }
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, []);

    const toggle = useCallback(() => {
        const engine = engineRef.current;
        if (!engine || !ready) return;
        if (engine.playing) {
            engine.pause();
            setPlaying(false);
        } else {
            void engine.play().then(() => setPlaying(true));
        }
    }, [ready]);

    const seek = useCallback((seconds: number) => {
        engineRef.current?.seek(seconds);
        setPosition(seconds);
    }, []);

    const stop = useCallback(() => {
        engineRef.current?.pause();
        engineRef.current?.seek(0);
        setPlaying(false);
        setPosition(0);
    }, []);

    const jumpSection = useCallback(
        (direction: 1 | -1) => {
            if (sections.length === 0) return;
            const at = engineRef.current?.position ?? 0;
            const current = sections.reduce(
                (active, section, index) => (at >= section.time - 0.01 ? index : active),
                -1,
            );
            const sinceStart = current >= 0 ? at - sections[current].time : 0;
            const target = direction === 1 ? current + 1 : sinceStart > 2 ? current : current - 1;
            seek(target < 0 ? 0 : (sections[Math.min(target, sections.length - 1)]?.time ?? 0));
        },
        [sections, seek],
    );

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;
            if (event.code === 'Space') {
                event.preventDefault();
                toggle();
            } else if (event.key === 'ArrowRight') jumpSection(1);
            else if (event.key === 'ArrowLeft') jumpSection(-1);
            else if (event.key === 'Home' || event.key === '0') seek(0);
            else if (event.key.toLowerCase() === 'l')
                setLoopSection((value) => (value === null && activeSection >= 0 ? activeSection : null));
            else if (/^[1-9]$/.test(event.key)) {
                const section = sections[Number(event.key) - 1];
                if (section) seek(section.time);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [toggle, jumpSection, seek, sections, activeSection]);

    const change = useCallback((id: number, update: Partial<ChannelMix>) => {
        setMix((current) => ({ ...current, [id]: { ...current[id], ...update } }));
    }, []);

    const setPartCovered = (part: string, on: boolean) =>
        setMix((current) => {
            const next = { ...current };
            for (const track of tracks)
                if (track.instrument === part) next[track.id] = { ...next[track.id], mute: !on };
            return next;
        });

    const setCues = (on: boolean) =>
        setMix((current) => {
            const next = { ...current };
            for (const track of cueTracks) next[track.id] = { ...next[track.id], mute: !on };
            return next;
        });

    const saveDefaultMix = () => {
        router.put(
            `/songs/${song.id}/mix`,
            { tracks: tracks.map((track) => ({ id: track.id, volume: mix[track.id].volume, pan: mix[track.id].pan })) },
            { preserveScroll: true, preserveState: true },
        );
    };

    const stemPeaks = useMemo(() => {
        const engine = engineRef.current;
        if (!ready || !engine) return new Map<number, Float32Array>();
        return new Map(tracks.map((track) => [track.id, engine.peaks(track.id)]));
    }, [ready, tracks]);
    const peaksOf = useCallback((id: number) => stemPeaks.get(id) ?? null, [stemPeaks]);
    const registry = (map: Map<number, HTMLDivElement>) => (id: number) => (element: HTMLDivElement | null) => {
        if (element) map.set(id, element);
        else map.delete(id);
    };
    const meterRef = registry(meters.current);
    const waveRef = registry(waves.current);
    const chooseView = (next: TrackView) => {
        setView(next);
        window.localStorage.setItem(VIEW_KEY, next);
    };

    if (tracks.length === 0) {
        return (
            <div className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">
                This song has no stems yet.
                {canManage ? ' Open “Edit song” to upload them.' : ' Ask a worship leader to upload them.'}
                {canRecord ? (
                    <div className="mt-4">
                        <Link href={`/studio/${song.id}`} className="font-semibold text-primary-2 hover:underline">
                            Or record it yourselves in the Studio
                        </Link>
                    </div>
                ) : null}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="rounded-2xl border border-line bg-panel/80 p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                        <TransportButton
                            label="Back to start / previous section (←)"
                            onClick={() => jumpSection(-1)}
                            disabled={!ready}
                        >
                            <SkipBack className="size-5" />
                        </TransportButton>
                        <button
                            type="button"
                            onClick={toggle}
                            disabled={!ready}
                            className={cn(
                                'flex size-16 items-center justify-center rounded-full text-white shadow-xl transition disabled:opacity-40',
                                playing
                                    ? 'bg-live text-on-accent shadow-live/30'
                                    : 'bg-primary shadow-primary/40 hover:scale-105',
                            )}
                            aria-label={playing ? 'Pause (space)' : 'Play (space)'}
                            title="Space"
                        >
                            {!ready ? (
                                <LoaderCircle className="size-7 animate-spin" />
                            ) : playing ? (
                                <Pause className="size-7 fill-current" />
                            ) : (
                                <Play className="ml-1 size-7 fill-current" />
                            )}
                        </button>
                        <TransportButton label="Stop" onClick={stop} disabled={!ready}>
                            <Square className="size-4 fill-current" />
                        </TransportButton>
                        <TransportButton label="Next section (→)" onClick={() => jumpSection(1)} disabled={!ready}>
                            <SkipForward className="size-5" />
                        </TransportButton>
                    </div>

                    <div className="min-w-[150px] rounded-xl bg-black/50 px-4 py-2 font-mono light:bg-tint/5">
                        <div className="text-2xl leading-none font-medium tabular-nums">
                            {formatTime(position)}
                            <span className="text-base text-dim"> / {formatTime(duration)}</span>
                        </div>
                        <div className="mt-1 truncate text-[11px] font-bold tracking-wider text-gold uppercase">
                            {activeSection >= 0 ? sections[activeSection].name : 'Ready'}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <KeyPicker
                            songId={song.id}
                            songKey={song.key}
                            bpm={song.bpm}
                            semitones={semitones}
                            tempo={tempo}
                            keys={keys}
                            canManage={canManage}
                            reloadOnly={reloadOnly}
                            onChange={onVersionChange}
                        />
                        <Badge color="#94a3b8">{song.timeSignature}</Badge>
                    </div>

                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        {canRecord ? (
                            <Link
                                href={`/studio/${song.id}`}
                                className="flex h-10 items-center gap-2 rounded-xl bg-tint/5 px-3 text-sm font-semibold text-muted transition hover:text-text pointer-coarse:h-11"
                                title="Record your own parts in the Studio"
                            >
                                <Mic className="size-4 text-danger" /> Open in Studio
                            </Link>
                        ) : null}
                        <button
                            type="button"
                            onClick={() =>
                                setLoopSection((value) => (value === null ? Math.max(activeSection, 0) : null))
                            }
                            disabled={!ready || sections.length === 0}
                            className={cn(
                                'flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-40',
                                loopSection !== null
                                    ? 'bg-gold text-on-accent'
                                    : 'bg-tint/5 text-muted hover:text-text',
                            )}
                            title="Loop the current section (L)"
                        >
                            <Repeat className="size-4" />
                            {loopSection !== null ? `Looping ${sections[loopSection]?.name}` : 'Loop section'}
                        </button>
                        <ExportMenu
                            songId={song.id}
                            ready={ready}
                            label={mixLabel}
                            version={version}
                            semitones={semitones}
                            tempo={tempo}
                            canManage={canManage}
                            render={async () => {
                                const engine = engineRef.current;
                                if (!engine) throw new Error('The stems are not loaded.');
                                return wavOf(await engine.renderMix(levels, faderGain(master)));
                            }}
                        />
                        <label
                            className="flex h-10 items-center gap-2 rounded-xl bg-tint/5 px-3 pointer-coarse:h-11"
                            title="Master volume"
                        >
                            <Volume2 className="size-4 text-muted" />
                            <input
                                type="range"
                                min={0}
                                max={100}
                                value={master}
                                onChange={(event) => setMaster(Number(event.target.value))}
                                className="fader w-24"
                                style={{ ['--pct' as string]: `${master}%` }}
                                aria-label="Master volume"
                            />
                        </label>
                    </div>
                </div>

                <div className="mt-4">
                    {loading.error ? (
                        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loading.error}</p>
                    ) : !ready ? (
                        <div className="mb-3">
                            <div className="mb-1.5 flex justify-between text-xs text-muted">
                                <span>Loading stems into memory…</span>
                                <span className="font-mono">
                                    {loading.loaded}/{loading.total}
                                </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-tint/5">
                                <div
                                    className="h-full rounded-full bg-primary transition-all"
                                    style={{ width: `${(loading.loaded / Math.max(1, loading.total)) * 100}%` }}
                                />
                            </div>
                        </div>
                    ) : null}
                    <Timeline
                        duration={duration}
                        sections={sections}
                        peaks={peaks}
                        color={song.color}
                        activeSection={activeSection}
                        loopSection={loopSection}
                        playheadRef={playheadRef}
                        onSeek={seek}
                    />
                </div>
            </div>

            <ChartPanel
                songId={song.id}
                chart={chart}
                sections={sections}
                semitones={semitones}
                tempo={tempo}
                songKey={song.key}
                canManage={canManage}
                position={() => engineRef.current?.position ?? 0}
                onSeek={seek}
            />

            <div className="grid gap-4 xl:grid-cols-[1fr_auto]">
                <BandPanel
                    parts={parts}
                    covered={coveredParts}
                    cuesOn={cuesOn}
                    split={split}
                    onToggle={(part) => setPartCovered(part, !coveredParts.has(part))}
                    onAll={(on) => parts.forEach((part) => setPartCovered(part, on))}
                    onCues={() => setCues(!cuesOn)}
                    onSplit={() => setSplit((value) => !value)}
                />
                {aside}
            </div>

            {editingMarkers ? (
                <MarkerEditor
                    songId={song.id}
                    sections={sections}
                    position={() => engineRef.current?.position ?? 0}
                    onClose={() => setEditingMarkers(false)}
                />
            ) : null}

            <div className="rounded-2xl border border-line bg-black/30 p-3 light:bg-tint/[0.03]">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-3">
                        <h3 className="font-display font-semibold">
                            Tracks{' '}
                            <span className="ml-1 text-xs font-normal text-muted">
                                {tracks.length} stems · M mute · S solo · double-click resets
                            </span>
                        </h3>
                        <div className="flex rounded-lg bg-tint/5 p-0.5" role="group" aria-label="Track view">
                            {(
                                [
                                    ['vertical', 'Vertical', Columns3],
                                    ['horizontal', 'Horizontal', Rows3],
                                ] as const
                            ).map(([value, label, Icon]) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => chooseView(value)}
                                    aria-pressed={view === value}
                                    className={cn(
                                        'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition',
                                        view === value ? 'bg-primary text-white' : 'text-muted hover:text-text',
                                    )}
                                >
                                    <Icon className="size-3.5" /> {label}
                                </button>
                            ))}
                        </div>
                        <MuteGroups
                            tracks={tracks}
                            muted={(id) => mix[id]?.mute ?? false}
                            onMute={(ids, mute) =>
                                setMix((current) => {
                                    const next = { ...current };
                                    for (const id of ids) next[id] = { ...next[id], mute };
                                    return next;
                                })
                            }
                        />
                    </div>
                    {canManage ? (
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setEditingMarkers((value) => !value)}
                                disabled={tempo !== ORIGINAL_TEMPO}
                                title={
                                    tempo !== ORIGINAL_TEMPO
                                        ? 'Switch back to the original tempo to edit markers'
                                        : undefined
                                }
                                className="flex items-center gap-1.5 rounded-lg bg-tint/5 px-3 py-1.5 text-xs font-semibold text-muted hover:text-text disabled:opacity-40"
                            >
                                <Flag className="size-3.5" /> Edit markers
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    saveDefaultMix();
                                    toast.message('Saving this mix as the default for everyone…');
                                }}
                                className="flex items-center gap-1.5 rounded-lg bg-tint/5 px-3 py-1.5 text-xs font-semibold text-muted hover:text-text"
                            >
                                <Save className="size-3.5" /> Save as default mix
                            </button>
                        </div>
                    ) : null}
                </div>
                {view === 'horizontal' ? (
                    <TrackLanes
                        tracks={tracks}
                        mix={mix}
                        anySolo={anySolo}
                        duration={duration}
                        sections={sections}
                        peaksOf={peaksOf}
                        meterRef={meterRef}
                        progressRef={waveRef}
                        onChange={change}
                        onSeek={seek}
                    />
                ) : (
                    <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin">
                        {tracks.map((track) => {
                            const channel = mix[track.id];
                            const audible = !channel.mute && (!anySolo || channel.solo);
                            return (
                                <ChannelStrip
                                    key={track.id}
                                    track={track}
                                    mix={channel}
                                    audible={audible}
                                    onChange={change}
                                    meterRef={meterRef(track.id)}
                                    wave={
                                        <StemWave
                                            vertical
                                            peaks={peaksOf(track.id)}
                                            color={instrument(track.instrument).color}
                                            progressRef={waveRef(track.id)}
                                            onSeek={(fraction) => seek(fraction * duration)}
                                            className="h-56 w-full"
                                        />
                                    }
                                />
                            );
                        })}
                    </div>
                )}
            </div>

            <p className="text-center text-xs text-dim">
                Shortcuts: <kbd className="font-mono">Space</kbd> play/pause · <kbd className="font-mono">← →</kbd>{' '}
                sections · <kbd className="font-mono">1–9</kbd> jump to section · <kbd className="font-mono">L</kbd>{' '}
                loop · <kbd className="font-mono">0</kbd> start
            </p>
        </div>
    );
}

function TransportButton({
    label,
    onClick,
    disabled,
    children,
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="flex size-11 items-center justify-center rounded-full bg-tint/5 text-text transition hover:bg-tint/10 disabled:opacity-40"
            aria-label={label}
            title={label}
        >
            {children}
        </button>
    );
}

/** Something else plays from another page: loading here would stop it, so it asks first. */
export function PlayingElsewhere({
    session,
    onLoad,
    noun = 'song',
}: {
    session: Session;
    onLoad: () => void;
    noun?: 'song' | 'click track';
}) {
    return (
        <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-live/30 bg-live/5 p-5">
            {session.click ? (
                <ClickArt className="size-14" />
            ) : (
                <SongArt title={session.song.title} color={session.song.color} className="size-14 text-lg" />
            )}
            <div className="min-w-0 flex-1">
                <p className="text-xs font-bold tracking-wider text-live uppercase">Now playing</p>
                <p className="truncate font-display text-lg font-semibold">{session.song.title}</p>
                <p className="text-sm text-muted">
                    Loading this {noun} stops what is playing. It's still in the bar at the bottom.
                </p>
            </div>
            <Button onClick={onLoad}>
                <Square className="size-4 fill-current" /> Stop it and load this {noun}
            </Button>
        </div>
    );
}

function initialMix(tracks: Track[], covered: Set<string>): Mix {
    return Object.fromEntries(
        tracks.map((track) => [
            track.id,
            {
                volume: track.volume,
                pan: track.pan,
                solo: false,
                mute: !isCue(track.instrument) && !covered.has(track.instrument),
            },
        ]),
    );
}

function combinedPeaks(engine: Multitrack, tracks: Track[]) {
    const music = tracks.filter((track) => !isCue(track.instrument));
    const list = (music.length > 0 ? music : tracks).map((track) => engine.peaks(track.id));
    const length = Math.max(0, ...list.map((peaks) => peaks.length));
    const combined = new Float32Array(length);
    for (const peaks of list) for (let i = 0; i < peaks.length; i++) combined[i] = Math.max(combined[i], peaks[i]);
    return combined;
}
