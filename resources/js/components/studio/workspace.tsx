import { Link } from '@inertiajs/react';
import {
    Circle,
    Gauge,
    LoaderCircle,
    Metronome,
    Pause,
    Play,
    Plus,
    RotateCcw,
    SkipBack,
    Square,
    Trash2,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StemWave } from '@/components/player/stem-wave';
import { Button, Select } from '@/components/ui';
import { INSTRUMENTS, InstrumentIcon, instrument, isCue } from '@/lib/instruments';
import { faderGain, Multitrack } from '@/lib/multitrack';
import * as nowPlaying from '@/lib/now-playing';
import { parseChannels } from '@/lib/recorder';
import { cn, formatTime } from '@/lib/utils';
import type { SongSummary, Track } from '@/types';
import { useRecorder, type RecordLane, type Take } from './use-recorder';

interface Channel {
    volume: number;
    mute: boolean;
    solo: boolean;
}

/** A track being made in the studio that has nothing recorded on it yet. */
interface NewTrack {
    key: number;
    name: string;
    instrument: string;
}

interface Lane {
    key: number;
    track: Track | null;
    name: string;
    instrument: string;
}

const LANE_HEIGHT = 'h-[76px]';
const NO_PEAKS = new Float32Array(1);

/**
 * The studio: every stem as a lane under one transport, like a home recording app. Arm the
 * tracks to record (an existing one to record over part of it, or a new one), place the
 * playhead, press Record, then keep or discard the takes.
 */
export function Workspace({ song, tracks }: { song: SongSummary; tracks: Track[] }) {
    const engineRef = useRef<Multitrack | null>(null);
    const getEngine = useCallback(() => engineRef.current, []);
    const [ready, setReady] = useState(false);
    const [loaded, setLoaded] = useState(0);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [playing, setPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    const [mix, setMix] = useState<Record<number, Channel>>(() =>
        Object.fromEntries(tracks.map((track) => [track.id, { volume: track.volume, mute: false, solo: false }])),
    );
    const [newTracks, setNewTracks] = useState<NewTrack[]>(() =>
        tracks.length <= 1 ? [{ key: -1000, name: 'Lead Vocal', instrument: 'vocals' }] : [],
    );
    const [armed, setArmed] = useState<Map<number, string>>(new Map());
    const nextKey = useRef(-1001);
    const playheads = useRef(new Map<number, HTMLDivElement>());
    const rulerHead = useRef<HTMLDivElement>(null);
    const meters = useRef(new Map<number, HTMLDivElement>());
    const liveCanvases = useRef(new Map<number, HTMLCanvasElement>());

    useEffect(() => {
        nowPlaying.close();
        const engine = new Multitrack();
        engineRef.current = engine;
        engine
            .load(tracks, (count) => setLoaded(count))
            .then(() => {
                setDuration(engine.duration);
                setReady(true);
            })
            .catch((error: Error) => {
                if (error.name !== 'AbortError') setLoadError(error.message);
            });
        return () => {
            engine.dispose();
            engineRef.current = null;
        };
    }, [tracks]);

    const recorder = useRecorder({ song, engine: getEngine, ready, enabled: armed.size > 0 });
    const { takes, replaced, phase, input, choices, recordingFrom } = recorder;
    const recording = phase === 'counting' || phase === 'recording';
    const anySolo = Object.values(mix).some((channel) => channel.solo);
    const clickOn = tracks.some((track) => isCue(track.instrument) && !mix[track.id]?.mute);

    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        for (const track of tracks) {
            const channel = mix[track.id];
            const audible = !channel.mute && (!anySolo || channel.solo) && !replaced.includes(track.id);
            engine.setGain(track.id, audible ? faderGain(channel.volume) : 0);
            engine.setPan(track.id, track.pan / 100);
        }
    }, [mix, anySolo, replaced, tracks, ready]);

    useEffect(() => {
        if (takes.length > 0 && engineRef.current) setDuration(engineRef.current.duration);
    }, [takes]);

    const lanes: Lane[] = useMemo(
        () => [
            ...tracks.map((track) => ({ key: track.id, track, name: track.name, instrument: track.instrument })),
            ...newTracks.map((lane) => ({ key: lane.key, track: null, name: lane.name, instrument: lane.instrument })),
        ],
        [tracks, newTracks],
    );

    useEffect(() => {
        if (recordingFrom === null) return;
        for (const canvas of liveCanvases.current.values()) {
            const context = canvas.getContext('2d');
            canvas.width = canvas.clientWidth;
            canvas.height = canvas.clientHeight;
            context?.clearRect(0, 0, canvas.width, canvas.height);
        }
    }, [recordingFrom]);

    useEffect(() => {
        let frame = 0;
        let lastState = 0;
        const loop = (now: number) => {
            const engine = engineRef.current;
            if (engine) {
                engine.tick();
                const at = engine.position;
                const fraction = engine.duration > 0 ? `${(at / engine.duration) * 100}%` : '0%';
                for (const element of playheads.current.values()) element.style.setProperty('--p', fraction);
                if (rulerHead.current) rulerHead.current.style.left = fraction;
                for (const [key, element] of meters.current) {
                    const inputs = armed.get(key);
                    const level =
                        inputs !== undefined && input
                            ? Math.sqrt(Math.max(0, ...parseChannels(inputs).map((c) => input.levels[c] ?? 0)))
                            : key > 0
                              ? engine.level(key)
                              : 0;
                    element.style.setProperty('--level', `${Math.min(100, level * 100)}%`);
                }
                if (recordingFrom !== null && input && engine.duration > 0 && at >= recordingFrom) {
                    for (const [key, canvas] of liveCanvases.current) {
                        const inputs = armed.get(key);
                        const context = canvas.getContext('2d');
                        if (inputs === undefined || !context) continue;
                        const level = Math.max(0, ...parseChannels(inputs).map((c) => input.levels[c] ?? 0));
                        const x = (at / engine.duration) * canvas.width;
                        const size = Math.max(1, Math.sqrt(level) * (canvas.height - 6));
                        context.fillStyle = '#f43f5e';
                        context.fillRect(x, (canvas.height - size) / 2, 2, size);
                    }
                }
                if (now - lastState > 100) {
                    lastState = now;
                    setPosition(at);
                    setPlaying(engine.playing);
                }
            }
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, [armed, input, recordingFrom]);

    const armedLanes = useCallback(
        (): RecordLane[] =>
            lanes
                .filter((lane) => armed.has(lane.key))
                .map((lane) => ({
                    key: lane.key,
                    target: lane.track?.id ?? null,
                    name: lane.name,
                    instrument: lane.instrument,
                    input: armed.get(lane.key) ?? '0',
                })),
        [lanes, armed],
    );

    const toggle = useCallback(() => {
        const engine = engineRef.current;
        if (!engine || !ready) return;
        if (recording) return recorder.stop();
        if (engine.playing) engine.pause();
        else void engine.play();
        setPlaying(engine.playing);
    }, [ready, recording, recorder]);

    const seek = useCallback(
        (seconds: number) => {
            if (recording) return;
            engineRef.current?.seek(seconds);
            setPosition(seconds);
        },
        [recording],
    );

    const startRecording = useCallback(() => {
        if (!ready || !input || armed.size === 0 || recorder.busy) return;
        void recorder.record(armedLanes());
    }, [ready, input, armed, recorder, armedLanes]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;
            if (event.code === 'Space') {
                event.preventDefault();
                toggle();
            } else if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey) {
                event.preventDefault();
                startRecording();
            } else if (event.key === 'Home' || event.key === 'Enter' || event.key === '0') {
                seek(0);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [toggle, startRecording, seek]);

    const arm = (key: number, on: boolean) =>
        setArmed((current) => {
            const next = new Map(current);
            if (!on) {
                next.delete(key);
                return next;
            }
            const used = new Set([...current.values()].flatMap(parseChannels));
            const free = choices.find((choice) => !choice.value.includes(',') && !used.has(Number(choice.value)));
            next.set(key, free?.value ?? '0');
            return next;
        });

    const addTrack = () => {
        const key = nextKey.current--;
        setNewTracks((current) => [...current, { key, name: 'Acoustic Guitar', instrument: 'acoustic' }]);
        arm(key, true);
    };

    const removeNewTrack = (key: number) => {
        setNewTracks((current) => current.filter((lane) => lane.key !== key));
        arm(key, false);
    };

    const updateNewTrack = (key: number, update: Partial<NewTrack>) =>
        setNewTracks((current) => current.map((lane) => (lane.key === key ? { ...lane, ...update } : lane)));

    const setClick = (on: boolean) =>
        setMix((current) => {
            const next = { ...current };
            for (const track of tracks) if (isCue(track.instrument)) next[track.id] = { ...next[track.id], mute: !on };
            return next;
        });

    const beatsPerBar = Number(song.timeSignature.split('/')[0]) || 4;
    const barSeconds = song.bpm ? (beatsPerBar * 60) / song.bpm : null;
    const takeFor = (key: number) => takes.find((take) => take.lane.key === key) ?? null;
    const recordBlocked =
        armed.size === 0
            ? 'Arm a track first: press its R button.'
            : !input
              ? (recorder.error ?? 'Opening the audio input…')
              : null;

    if (tracks.length === 0) return null;

    return (
        <div className="space-y-3">
            <div className="sticky top-0 z-30 -mx-1 rounded-2xl border border-line bg-panel/95 p-3 shadow-xl backdrop-blur lg:top-2">
                <div className="flex flex-wrap items-center gap-2">
                    <TransportButton
                        label="Back to start (Home)"
                        onClick={() => seek(0)}
                        disabled={!ready || recording}
                    >
                        <SkipBack className="size-4" />
                    </TransportButton>
                    <TransportButton
                        label={playing ? 'Pause (Space)' : 'Play (Space)'}
                        onClick={toggle}
                        disabled={!ready}
                    >
                        {!ready ? (
                            <LoaderCircle className="size-4 animate-spin" />
                        ) : playing && !recording ? (
                            <Pause className="size-4 fill-current" />
                        ) : (
                            <Play className="ml-0.5 size-4 fill-current" />
                        )}
                    </TransportButton>
                    <TransportButton
                        label="Stop"
                        onClick={() => (recording ? recorder.stop() : (engineRef.current?.pause(), seek(0)))}
                        disabled={!ready}
                    >
                        <Square className="size-3.5 fill-current" />
                    </TransportButton>
                    <button
                        type="button"
                        onClick={recording ? recorder.stop : startRecording}
                        disabled={!recording && (recordBlocked !== null || recorder.busy || !ready)}
                        title={recording ? 'Stop recording (Space)' : (recordBlocked ?? 'Record the armed tracks (R)')}
                        aria-label={recording ? 'Stop recording' : 'Record'}
                        className={cn(
                            'flex size-11 items-center justify-center rounded-full transition disabled:opacity-40',
                            recording
                                ? 'animate-pulse bg-danger text-white shadow-lg shadow-danger/40'
                                : 'bg-danger/15 text-danger hover:bg-danger/25',
                        )}
                    >
                        <Circle className="size-4 fill-current" />
                    </button>

                    <div className="flex min-w-[190px] items-center gap-3 rounded-xl bg-black/60 px-3 py-1.5 font-mono light:bg-tint/5">
                        {barSeconds ? (
                            <div className="text-center">
                                <div className="text-xl leading-none tabular-nums">
                                    {Math.floor(position / barSeconds) + 1}.
                                    {(Math.floor(position / (barSeconds / beatsPerBar)) % beatsPerBar) + 1}
                                </div>
                                <div className="text-[9px] tracking-widest text-dim uppercase">Bar · beat</div>
                            </div>
                        ) : null}
                        <div className="text-center">
                            <div className="text-xl leading-none tabular-nums">{formatTime(position)}</div>
                            <div className="text-[9px] tracking-widest text-dim uppercase">
                                {phase === 'counting' ? (
                                    <span className="text-danger">Count-in</span>
                                ) : phase === 'recording' ? (
                                    <span className="text-danger">● Recording</span>
                                ) : (
                                    'Time'
                                )}
                            </div>
                        </div>
                        <div className="text-center text-xs leading-tight text-muted">
                            <div>{song.bpm ? `${song.bpm} BPM` : 'No BPM'}</div>
                            <div>
                                {song.timeSignature}
                                {song.key ? ` · ${song.key}` : ''}
                            </div>
                        </div>
                    </div>

                    <ToggleChip
                        on={clickOn}
                        onClick={() => setClick(!clickOn)}
                        disabled={!tracks.some((track) => isCue(track.instrument))}
                        title="Hear the click track"
                    >
                        <Metronome className="size-3.5" /> Click
                    </ToggleChip>
                    <label
                        className="flex items-center gap-1.5 text-xs text-muted"
                        title="Clicks before recording starts"
                    >
                        Count-in
                        <Select
                            value={recorder.countIn}
                            disabled={recorder.busy || !song.bpm}
                            onChange={(event) => recorder.setCountIn(Number(event.target.value))}
                            className="w-auto! py-1.5! text-xs pointer-coarse:text-base"
                        >
                            <option value={0}>Off</option>
                            <option value={1}>1 bar</option>
                            <option value={2}>2 bars</option>
                        </Select>
                    </label>

                    <div className="ml-auto flex flex-wrap items-center gap-2">
                        {input ? (
                            <InputSettings recorder={recorder} />
                        ) : armed.size > 0 && (recorder.error || recorder.unsupported) ? null : (
                            <span className="text-xs text-dim">Arm a track to choose the audio input</span>
                        )}
                        <Link
                            href={`/songs/${song.id}`}
                            className="flex items-center rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted hover:bg-tint/5 hover:text-text pointer-coarse:min-h-11"
                        >
                            Open in player
                        </Link>
                    </div>
                </div>

                {recorder.unsupported || (armed.size > 0 && recorder.error) ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                        <span className="flex-1">{recorder.unsupported ?? recorder.error}</span>
                        {recorder.unsupported ? null : (
                            <Button size="sm" tone="outline" onClick={recorder.retry}>
                                <RotateCcw className="size-3.5" /> Try again
                            </Button>
                        )}
                    </div>
                ) : null}

                {phase === 'review' || phase === 'saving' ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-gold/30 bg-gold/10 px-3 py-2">
                        <p className="flex-1 text-sm text-gold">
                            <span className="font-semibold">
                                {takes.length === 1 ? 'New take' : `${takes.length} new takes`}
                            </span>{' '}
                            · {formatTime(takes[0].start)}–{formatTime(takes[0].end)} · press play to listen back
                        </p>
                        <Button
                            tone="live"
                            size="sm"
                            onClick={() => void recorder.keep()}
                            disabled={phase === 'saving'}
                        >
                            {phase === 'saving' ? (
                                <>
                                    <LoaderCircle className="size-3.5 animate-spin" /> Saving {recorder.saving.done + 1}
                                    /{takes.length} · {Math.round(recorder.saving.percent)}%
                                </>
                            ) : (
                                <>Keep {takes.length === 1 ? 'take' : 'takes'}</>
                            )}
                        </Button>
                        <Button tone="danger" size="sm" onClick={recorder.discard} disabled={phase === 'saving'}>
                            <Trash2 className="size-3.5" /> Discard
                        </Button>
                    </div>
                ) : null}
            </div>

            {loadError ? (
                <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadError}</p>
            ) : !ready ? (
                <p className="flex items-center gap-2 text-sm text-muted">
                    <LoaderCircle className="size-4 animate-spin" /> Loading tracks {loaded}/{tracks.length}…
                </p>
            ) : null}

            <div className="overflow-x-auto rounded-2xl border border-line bg-black/30 p-2 light:bg-tint/[0.03]">
                <div className="min-w-[760px] space-y-1.5">
                    <div className="flex gap-2">
                        <div className="w-72 shrink-0" />
                        <Ruler
                            duration={duration}
                            barSeconds={barSeconds}
                            sections={song.sections}
                            headRef={rulerHead}
                            onSeek={seek}
                        />
                    </div>
                    {lanes.map((lane) => (
                        <LaneRow
                            key={lane.key}
                            lane={lane}
                            channel={lane.track ? mix[lane.track.id] : null}
                            audible={
                                lane.track
                                    ? !mix[lane.track.id].mute &&
                                      (!anySolo || mix[lane.track.id].solo) &&
                                      !replaced.includes(lane.track.id)
                                    : true
                            }
                            armedInput={armed.get(lane.key)}
                            choices={choices}
                            busy={recorder.busy}
                            take={takeFor(lane.key)}
                            peaks={ready && lane.track ? (engineRef.current?.peaks(lane.track.id) ?? null) : null}
                            duration={duration}
                            onArm={(on) => arm(lane.key, on)}
                            onInput={(value) => setArmed((current) => new Map(current).set(lane.key, value))}
                            onMix={(update) =>
                                lane.track &&
                                setMix((current) => ({
                                    ...current,
                                    [lane.track!.id]: { ...current[lane.track!.id], ...update },
                                }))
                            }
                            onRename={(name) => updateNewTrack(lane.key, { name })}
                            onInstrument={(key) =>
                                updateNewTrack(lane.key, {
                                    instrument: key,
                                    name:
                                        lane.name === instrument(lane.instrument).label || !lane.name.trim()
                                            ? instrument(key).label
                                            : lane.name,
                                })
                            }
                            onRemove={() => removeNewTrack(lane.key)}
                            onSeek={seek}
                            meterRef={(element) => {
                                if (element) meters.current.set(lane.key, element);
                                else meters.current.delete(lane.key);
                            }}
                            playheadRef={(element) => {
                                if (element) playheads.current.set(lane.key, element);
                                else playheads.current.delete(lane.key);
                            }}
                            liveRef={(element) => {
                                if (element) liveCanvases.current.set(lane.key, element);
                                else liveCanvases.current.delete(lane.key);
                            }}
                            recording={recording && armed.has(lane.key)}
                        />
                    ))}
                    <button
                        type="button"
                        onClick={addTrack}
                        disabled={recorder.busy}
                        className="flex w-72 items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm font-semibold text-muted transition hover:border-tint/20 hover:text-text disabled:opacity-40"
                    >
                        <Plus className="size-4" /> Add track
                    </button>
                </div>
            </div>

            <p className="text-center text-xs text-dim">
                <kbd className="font-mono">Space</kbd> play/stop · <kbd className="font-mono">R</kbd> record ·{' '}
                <kbd className="font-mono">Home</kbd> back to start · click a lane or the ruler to move the playhead
            </p>
        </div>
    );
}

function LaneRow({
    lane,
    channel,
    audible,
    armedInput,
    choices,
    busy,
    take,
    peaks,
    duration,
    recording,
    onArm,
    onInput,
    onMix,
    onRename,
    onInstrument,
    onRemove,
    onSeek,
    meterRef,
    playheadRef,
    liveRef,
}: {
    lane: Lane;
    channel: Channel | null;
    audible: boolean;
    armedInput: string | undefined;
    choices: { value: string; label: string }[];
    busy: boolean;
    take: Take | null;
    peaks: Float32Array | null;
    duration: number;
    recording: boolean;
    onArm: (on: boolean) => void;
    onInput: (value: string) => void;
    onMix: (update: Partial<Channel>) => void;
    onRename: (name: string) => void;
    onInstrument: (key: string) => void;
    onRemove: () => void;
    onSeek: (seconds: number) => void;
    meterRef: (element: HTMLDivElement | null) => void;
    playheadRef: (element: HTMLDivElement | null) => void;
    liveRef: (element: HTMLCanvasElement | null) => void;
}) {
    const info = instrument(lane.instrument);
    const armed = armedInput !== undefined;
    const cue = isCue(lane.instrument);
    const shown = take?.peaks ?? peaks;

    return (
        <div className={cn('flex gap-2', LANE_HEIGHT)}>
            <div
                className={cn(
                    'relative flex w-72 shrink-0 gap-2 overflow-hidden rounded-xl border bg-panel-2 py-1.5 pr-1.5 pl-3',
                    armed ? 'border-danger/50' : 'border-line',
                )}
            >
                <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full" style={{ background: info.color }} />
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div className="flex items-center gap-1.5">
                        <InstrumentIcon name={lane.instrument} className="size-4 shrink-0" />
                        {lane.track ? (
                            <p className="truncate text-xs font-semibold" title={lane.name}>
                                {lane.name}
                            </p>
                        ) : (
                            <input
                                value={lane.name}
                                maxLength={80}
                                disabled={busy}
                                onChange={(event) => onRename(event.target.value)}
                                className="min-w-0 flex-1 rounded bg-black/30 px-1.5 light:bg-tint/5 py-0.5 text-xs font-semibold outline-none focus:ring-1 focus:ring-primary pointer-coarse:text-base"
                                aria-label="Track name"
                            />
                        )}
                    </div>
                    {armed ? (
                        <select
                            value={armedInput}
                            disabled={busy}
                            onChange={(event) => onInput(event.target.value)}
                            className="w-full rounded bg-black/40 px-1.5 py-0.5 text-[11px] text-text outline-none light:bg-tint/5 pointer-coarse:text-base"
                            aria-label={`${lane.name} input`}
                        >
                            {choices.map((choice) => (
                                <option key={choice.value} value={choice.value}>
                                    {choice.label}
                                </option>
                            ))}
                        </select>
                    ) : lane.track && channel ? (
                        <input
                            type="range"
                            min={0}
                            max={100}
                            value={channel.volume}
                            onChange={(event) => onMix({ volume: Number(event.target.value) })}
                            onDoubleClick={() => onMix({ volume: lane.track!.volume })}
                            className="fader w-full"
                            style={{ ['--pct' as string]: `${channel.volume}%`, ['--fill' as string]: info.color }}
                            aria-label={`${lane.name} volume`}
                            title="Volume · double-click to reset"
                        />
                    ) : (
                        <select
                            value={lane.instrument}
                            disabled={busy}
                            onChange={(event) => onInstrument(event.target.value)}
                            className="w-full rounded bg-black/40 px-1.5 py-0.5 text-[11px] text-text outline-none light:bg-tint/5 pointer-coarse:text-base"
                            aria-label="Instrument"
                        >
                            {Object.values(INSTRUMENTS)
                                .filter((item) => !item.cue)
                                .map((item) => (
                                    <option key={item.key} value={item.key}>
                                        {item.label}
                                    </option>
                                ))}
                        </select>
                    )}
                    <div className="h-1 overflow-hidden rounded-full bg-black/50 light:bg-tint/10">
                        <div
                            ref={meterRef}
                            className="h-full rounded-full"
                            style={{
                                width: 'var(--level, 0%)',
                                background: 'linear-gradient(to right, #22c55e, #84cc16 60%, #facc15 85%, #ef4444)',
                            }}
                        />
                    </div>
                </div>
                <div className="grid shrink-0 grid-cols-2 content-center gap-1">
                    <LaneButton
                        active={armed}
                        className={armed ? 'bg-danger text-white' : undefined}
                        disabled={busy || cue}
                        title={cue ? 'Cue tracks aren’t recorded' : armed ? 'Disarm' : 'Arm to record'}
                        onClick={() => onArm(!armed)}
                    >
                        <Circle className={cn('size-2.5', armed && 'fill-current')} />
                    </LaneButton>
                    {lane.track && channel ? (
                        <>
                            <LaneButton
                                active={channel.mute}
                                className={channel.mute ? 'bg-danger/80 text-white' : undefined}
                                title="Mute"
                                onClick={() => onMix({ mute: !channel.mute })}
                            >
                                M
                            </LaneButton>
                            <LaneButton
                                active={channel.solo}
                                className={channel.solo ? 'bg-gold text-on-accent' : undefined}
                                title="Solo"
                                onClick={() => onMix({ solo: !channel.solo })}
                            >
                                S
                            </LaneButton>
                        </>
                    ) : (
                        <LaneButton active={false} disabled={busy} title="Remove this track" onClick={onRemove}>
                            <X className="size-3" />
                        </LaneButton>
                    )}
                </div>
            </div>
            <div
                className={cn(
                    'relative min-w-0 flex-1 overflow-hidden rounded-lg',
                    take && 'ring-2 ring-gold/70',
                    recording && 'ring-2 ring-danger/70',
                )}
            >
                <StemWave
                    peaks={shown ?? (lane.track ? null : NO_PEAKS)}
                    color={take ? '#fbbf24' : info.color}
                    dimmed={!audible && !take}
                    progressRef={playheadRef}
                    onSeek={(fraction) => onSeek(fraction * duration)}
                    className="h-full"
                />
                {!lane.track && !take && !recording ? (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-dim">
                        {armed
                            ? 'Armed: press Record to fill this track'
                            : 'Empty track: press ● to arm it, then Record'}
                    </span>
                ) : null}
                <canvas
                    ref={liveRef}
                    className={cn('pointer-events-none absolute inset-0 h-full w-full', !recording && 'hidden')}
                />
            </div>
        </div>
    );
}

function Ruler({
    duration,
    barSeconds,
    sections,
    headRef,
    onSeek,
}: {
    duration: number;
    barSeconds: number | null;
    sections: { name: string; time: number }[];
    headRef: React.RefObject<HTMLDivElement | null>;
    onSeek: (seconds: number) => void;
}) {
    const ticks = useMemo(() => {
        if (duration <= 0) return [];
        if (barSeconds) {
            const bars = Math.floor(duration / barSeconds);
            const every = [1, 2, 4, 8, 16, 32].find((step) => bars / step <= 24) ?? 64;
            return Array.from({ length: Math.floor(bars / every) + 1 }, (_, index) => ({
                at: index * every * barSeconds,
                label: String(index * every + 1),
            }));
        }
        const every = duration > 300 ? 30 : duration > 120 ? 15 : 5;
        return Array.from({ length: Math.floor(duration / every) + 1 }, (_, index) => ({
            at: index * every,
            label: formatTime(index * every),
        }));
    }, [duration, barSeconds]);

    return (
        <div
            className="relative h-9 min-w-0 flex-1 cursor-pointer overflow-hidden rounded-lg bg-panel-2"
            onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                onSeek(((event.clientX - box.left) / box.width) * duration);
            }}
        >
            {ticks.map((tick) => (
                <div
                    key={tick.at}
                    className="absolute top-0 bottom-0 border-l border-tint/15 pl-1 font-mono text-[10px] text-dim"
                    style={{ left: `${(tick.at / duration) * 100}%` }}
                >
                    {tick.label}
                </div>
            ))}
            {sections.map((section) => (
                <div
                    key={`${section.name}-${section.time}`}
                    className="absolute bottom-0 truncate rounded-t bg-primary/30 px-1 text-[10px] font-bold tracking-wide text-text/80 uppercase"
                    style={{ left: `${(section.time / duration) * 100}%`, maxWidth: '18%' }}
                >
                    {section.name}
                </div>
            ))}
            <div
                ref={headRef}
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-gold shadow-[0_0_8px] shadow-gold"
            >
                <span className="absolute -top-1 -left-[5px] size-3 rotate-45 bg-gold" />
            </div>
        </div>
    );
}

function InputSettings({ recorder }: { recorder: ReturnType<typeof useRecorder> }) {
    const [open, setOpen] = useState(false);
    const [listenOn, setListenOn] = useState('0');
    const { input, devices } = recorder;
    if (!input) return null;
    const label = devices.find((device) => device.id === input.deviceId)?.label ?? 'Audio input';

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                className="flex max-w-64 items-center gap-2 rounded-lg bg-tint/5 px-2.5 py-1.5 text-xs font-semibold text-muted hover:text-text"
                title="Audio input and delay compensation"
            >
                <span className="truncate">{label}</span>
                <span className="shrink-0 text-dim">
                    · {input.channels} ch · {recorder.delayMs} ms
                </span>
            </button>
            {open ? (
                <div className="absolute right-0 z-40 mt-2 w-80 space-y-3 rounded-xl border border-line bg-panel p-4 shadow-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:z-50 max-sm:mt-0 max-sm:max-h-[80dvh] max-sm:w-auto max-sm:overflow-y-auto max-sm:overscroll-contain">
                    <label className="block space-y-1">
                        <span className="text-xs font-semibold text-muted">Audio input</span>
                        <Select
                            value={input.deviceId}
                            disabled={recorder.busy}
                            onChange={(event) => recorder.chooseDevice(event.target.value)}
                        >
                            {devices.map((device) => (
                                <option key={device.id} value={device.id}>
                                    {device.label}
                                </option>
                            ))}
                        </Select>
                        <span className="block text-[11px] text-dim">
                            {input.channels} {input.channels === 1 ? 'channel' : 'channels'} open
                        </span>
                    </label>
                    <div className="space-y-1">
                        <span className="block text-xs font-semibold text-muted">Delay compensation</span>
                        <div className="flex items-center gap-2">
                            <input
                                type="number"
                                min={0}
                                max={1000}
                                value={recorder.delayMs}
                                disabled={recorder.busy}
                                onChange={(event) => recorder.setDelayMs(Number(event.target.value) || 0)}
                                className="w-20 rounded-lg border border-line bg-stage/60 px-2.5 py-1.5 text-sm outline-none pointer-coarse:text-base"
                                aria-label="Delay compensation in milliseconds"
                            />
                            <span className="text-xs text-dim">ms</span>
                            <span className="text-[11px] text-dim">
                                {recorder.delayMeasured ? 'measured or set' : 'browser’s estimate'}
                            </span>
                        </div>
                        <p className="text-[11px] text-dim">
                            To measure it, send the computer’s sound back into an input, choose that input and press
                            Measure.
                        </p>
                        <div className="flex items-center gap-2">
                            <select
                                value={listenOn}
                                onChange={(event) => setListenOn(event.target.value)}
                                className="rounded-lg bg-black/40 px-2 py-1.5 text-xs outline-none light:bg-tint/5 pointer-coarse:text-base"
                                aria-label="Input the clicks come back on"
                            >
                                {recorder.choices
                                    .filter((choice) => !choice.value.includes(','))
                                    .map((choice) => (
                                        <option key={choice.value} value={choice.value}>
                                            {choice.label}
                                        </option>
                                    ))}
                            </select>
                            <Button
                                size="sm"
                                tone="outline"
                                disabled={recorder.busy || recorder.measuring}
                                onClick={() => void recorder.measure(Number(listenOn))}
                            >
                                {recorder.measuring ? (
                                    <LoaderCircle className="size-3.5 animate-spin" />
                                ) : (
                                    <Gauge className="size-3.5" />
                                )}
                                Measure
                            </Button>
                        </div>
                    </div>
                </div>
            ) : null}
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

function ToggleChip({
    on,
    onClick,
    disabled,
    title,
    children,
}: {
    on: boolean;
    onClick: () => void;
    disabled?: boolean;
    title: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-pressed={on}
            title={title}
            className={cn(
                'flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition disabled:opacity-40',
                on ? 'bg-primary text-white' : 'bg-tint/5 text-muted hover:text-text',
            )}
        >
            {children}
        </button>
    );
}

function LaneButton({
    active,
    className,
    disabled,
    title,
    onClick,
    children,
}: {
    active: boolean;
    className?: string;
    disabled?: boolean;
    title: string;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-pressed={active}
            title={title}
            aria-label={title}
            className={cn(
                'flex size-6 items-center justify-center rounded-md bg-tint/5 text-[10px] font-bold text-muted transition hover:bg-tint/10 disabled:opacity-30',
                className,
            )}
        >
            {children}
        </button>
    );
}
