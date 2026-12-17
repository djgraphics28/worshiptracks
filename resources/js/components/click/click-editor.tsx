import {
    AudioWaveform,
    Bell,
    Disc3,
    Drum,
    Hammer,
    Metronome,
    Minus,
    Play,
    Plus,
    Square,
    type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ClickBeats } from '@/components/click/click-beats';
import { TapPad } from '@/components/click/tap-pad';
import { KEYS } from '@/components/song-form';
import { Button, Field, Input, Modal, Select } from '@/components/ui';
import {
    CLICK_CHANNEL,
    CLICK_SOUNDS,
    clickSound,
    clickTiming,
    FASTEST_CLICK,
    fitSubdivision,
    LONGEST_CLICK,
    meter,
    MOST_BARS,
    normalizeClick,
    renderClick,
    SLOWEST_CLICK,
    soundSample,
    subdivisions,
    TIME_SIGNATURES,
    type ClickSound,
    type ClickTiming,
    type ClickTrack,
} from '@/lib/click';
import { audioTimeOf } from '@/lib/live';
import { Multitrack } from '@/lib/multitrack';
import { cn, formatTime } from '@/lib/utils';

const SMALL_FIELD =
    'h-9 rounded-xl border border-line bg-stage/60 px-2 text-sm text-text outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30 pointer-coarse:h-11 pointer-coarse:text-base';

const SOUND_ICONS: Record<ClickSound, LucideIcon> = {
    classic: Metronome,
    beep: AudioWaveform,
    woodblock: Hammer,
    hihat: Disc3,
    rim: Drum,
    cowbell: Bell,
};

interface Props {
    click: ClickTrack;
    /** Adding a new click track rather than changing one in the setlist. */
    adding: boolean;
    onSave: (click: ClickTrack) => void;
    onClose: () => void;
}

/** Sets up a click track: its tempo, time signature, feel, sound and length, heard as you change them. */
export function ClickEditor({ click, adding, onSave, onClose }: Props) {
    const [draft, setDraft] = useState(click);
    const set = (change: Partial<ClickTrack>) => setDraft((current) => ({ ...current, ...change }));
    const preview = useClickPreview(draft);
    const problem = lengthProblem(draft);

    const save = () => {
        if (problem) return;
        preview.stop();
        onSave(
            normalizeClick({
                ...draft,
                title: draft.title.trim() || 'Click',
                notes: draft.notes?.trim() || null,
                subdivision: fitSubdivision(draft.timeSignature, draft.subdivision),
            }),
        );
    };

    return (
        <Modal open onClose={onClose} title={adding ? 'Add a click track' : 'Click track'} wide>
            <div className="space-y-6">
                <Field label="Name" hint="Shown in the running order and on the band's phones.">
                    <Input
                        value={draft.title}
                        maxLength={60}
                        placeholder="Click"
                        onChange={(event) => set({ title: event.target.value })}
                        autoFocus={adding}
                    />
                </Field>

                <Setting label="Tap to set it">
                    <TapPad click={draft} preview={preview} onTapped={set} />
                </Setting>

                <Tempo bpm={draft.bpm} timeSignature={draft.timeSignature} onChange={(bpm) => set({ bpm })} />

                <Setting label="Time signature">
                    <TimeSignature
                        value={draft.timeSignature}
                        onChange={(timeSignature) =>
                            set({ timeSignature, subdivision: fitSubdivision(timeSignature, draft.subdivision) })
                        }
                    />
                </Setting>

                <div className="grid gap-6 sm:grid-cols-[1fr_auto]">
                    <Setting label="Subdivision" hint="Softer clicks between the beats.">
                        <Segmented
                            label="Subdivision"
                            options={subdivisions(draft.timeSignature)}
                            value={fitSubdivision(draft.timeSignature, draft.subdivision)}
                            onChange={(subdivision) => set({ subdivision })}
                        />
                    </Setting>
                    <Setting label="First beat">
                        <Switch checked={draft.accent} onChange={(accent) => set({ accent })}>
                            Accent beat 1
                        </Switch>
                    </Setting>
                </div>

                <Setting label="Sound" hint={preview.playing ? undefined : 'Tap a sound to hear it.'}>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {CLICK_SOUNDS.map((sound) => {
                            const Icon = SOUND_ICONS[sound.value];
                            const chosen = draft.sound === sound.value;
                            return (
                                <button
                                    key={sound.value}
                                    type="button"
                                    aria-pressed={chosen}
                                    onClick={() => {
                                        set({ sound: sound.value });
                                        if (!preview.playing) playSample(sound.value);
                                    }}
                                    className={cn(
                                        'flex items-center gap-3 rounded-xl border p-2.5 text-left transition',
                                        chosen
                                            ? 'border-primary/60 bg-primary/10'
                                            : 'border-line bg-panel-2 hover:border-tint/20',
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'flex size-9 shrink-0 items-center justify-center rounded-lg',
                                            chosen ? 'bg-primary text-white' : 'bg-tint/5 text-muted',
                                        )}
                                    >
                                        <Icon className="size-4.5" />
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-semibold">{sound.label}</span>
                                        <span className="line-clamp-2 text-[11px] text-muted">{sound.hint}</span>
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </Setting>

                <div className="grid gap-6 sm:grid-cols-2">
                    <Setting label="Count-in" hint="Higher clicks count the band in, then the click carries on.">
                        <Segmented
                            label="Count-in"
                            options={[
                                { value: 0, label: 'Off' },
                                { value: 1, label: '1 bar' },
                                { value: 2, label: '2 bars' },
                            ]}
                            value={draft.countIn}
                            onChange={(countIn) => set({ countIn })}
                        />
                    </Setting>
                    <Setting label="Length" hint={problem ?? lengthHint(draft)} error={!!problem}>
                        <Length bars={draft.bars} onChange={(bars) => set({ bars })} />
                    </Setting>
                </div>

                <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
                    <Field label="Key" hint="For the band to play in.">
                        <Select value={draft.key ?? ''} onChange={(event) => set({ key: event.target.value || null })}>
                            <option value="">—</option>
                            {KEYS.map((key) => (
                                <option key={key}>{key}</option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Note for the band">
                        <Input
                            value={draft.notes ?? ''}
                            maxLength={300}
                            placeholder="Like: pads only, build into the chorus"
                            onChange={(event) => set({ notes: event.target.value })}
                        />
                    </Field>
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-stage/60 p-3 pr-5">
                    <button
                        type="button"
                        onClick={preview.toggle}
                        className={cn(
                            'flex size-12 shrink-0 items-center justify-center rounded-full shadow-lg transition',
                            preview.playing
                                ? 'bg-live text-on-accent shadow-live/30'
                                : 'bg-primary text-white shadow-primary/30 hover:scale-105',
                        )}
                        aria-label={preview.playing ? 'Stop the preview' : 'Preview the click'}
                    >
                        {preview.playing ? (
                            <Square className="size-4 fill-current" />
                        ) : (
                            <Play className="ml-0.5 size-5 fill-current" />
                        )}
                    </button>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{preview.playing ? 'Previewing' : 'Preview'}</p>
                        <p className="text-xs text-muted">
                            {preview.playing
                                ? 'Changes play as you make them. Only you hear this.'
                                : 'Hear it here first. Only you hear it, not the band.'}
                        </p>
                    </div>
                    <ClickBeats click={preview.looped} position={preview.position} loopLabel="Looping" />
                </div>

                <div className="flex justify-end gap-2 border-t border-line pt-4">
                    <Button tone="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={!!problem}>
                        {adding ? 'Add to setlist' : 'Save click track'}
                    </Button>
                </div>
            </div>
        </Modal>
    );
}

/** Tempo by typing, nudging or sliding. */
function Tempo({
    bpm,
    timeSignature,
    onChange,
}: {
    bpm: number;
    timeSignature: string;
    onChange: (bpm: number) => void;
}) {
    const [text, setText] = useState(String(bpm));
    useEffect(() => setText(String(bpm)), [bpm]);
    const set = (value: number) => onChange(Math.min(FASTEST_CLICK, Math.max(SLOWEST_CLICK, Math.round(value))));
    const { compound, bottom, beats } = meter(timeSignature);
    const beatHint = compound
        ? `In ${timeSignature} the beat is the dotted quarter you feel: ${beats} in a bar.`
        : bottom === 8
          ? 'Each beat is an eighth note.'
          : bottom === 2
            ? 'Each beat is a half note.'
            : null;

    return (
        <Setting label="Tempo" hint={beatHint ?? undefined}>
            <div className="flex flex-wrap items-center gap-3">
                <StepButton label="Slower" onClick={() => set(bpm - 1)}>
                    <Minus className="size-4" />
                </StepButton>
                <label className="flex items-baseline gap-1.5">
                    <input
                        type="number"
                        inputMode="numeric"
                        min={SLOWEST_CLICK}
                        max={FASTEST_CLICK}
                        value={text}
                        onChange={(event) => {
                            setText(event.target.value);
                            const value = Number(event.target.value);
                            if (value >= SLOWEST_CLICK && value <= FASTEST_CLICK) onChange(Math.round(value));
                        }}
                        onBlur={() => setText(String(bpm))}
                        className="w-24 rounded-xl bg-transparent text-center font-display text-4xl font-bold tabular-nums outline-none focus:ring-2 focus:ring-primary/30 pointer-coarse:h-11 [&::-webkit-inner-spin-button]:appearance-none"
                        aria-label="Beats per minute"
                    />
                    <span className="text-sm font-semibold text-muted">BPM</span>
                </label>
                <StepButton label="Faster" onClick={() => set(bpm + 1)}>
                    <Plus className="size-4" />
                </StepButton>
            </div>
            <input
                type="range"
                min={SLOWEST_CLICK}
                max={FASTEST_CLICK}
                value={bpm}
                onChange={(event) => set(Number(event.target.value))}
                className="mt-3 w-full accent-primary"
                aria-label="Tempo"
            />
        </Setting>
    );
}

function TimeSignature({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    const [choosing, setChoosing] = useState(false);
    const other = choosing || !TIME_SIGNATURES.includes(value);
    const { top, bottom } = meter(value);
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
                {TIME_SIGNATURES.map((option) => (
                    <Chip
                        key={option}
                        active={!other && value === option}
                        onClick={() => {
                            setChoosing(false);
                            onChange(option);
                        }}
                    >
                        {option}
                    </Chip>
                ))}
                <Chip active={other} onClick={() => setChoosing(true)}>
                    Other…
                </Chip>
            </div>
            {other ? (
                <div className="flex items-center gap-2">
                    <select
                        className={cn(SMALL_FIELD, 'w-20 font-semibold')}
                        value={top}
                        onChange={(event) => onChange(`${event.target.value}/${bottom}`)}
                        aria-label="Beats in a bar"
                    >
                        {Array.from({ length: 16 }, (_, index) => (
                            <option key={index + 1}>{index + 1}</option>
                        ))}
                    </select>
                    <span className="text-xl text-muted">/</span>
                    <select
                        className={cn(SMALL_FIELD, 'w-20 font-semibold')}
                        value={bottom}
                        onChange={(event) => onChange(`${top}/${event.target.value}`)}
                        aria-label="Beat note"
                    >
                        {[2, 4, 8, 16].map((note) => (
                            <option key={note}>{note}</option>
                        ))}
                    </select>
                </div>
            ) : null}
        </div>
    );
}

function Length({ bars, onChange }: { bars: number | null; onChange: (bars: number | null) => void }) {
    const [text, setText] = useState(String(bars ?? 16));
    const last = useRef(bars ?? 16);
    if (bars !== null) last.current = bars;
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Segmented
                label="Length"
                options={[
                    { value: 'loop', label: 'Until I stop it' },
                    { value: 'bars', label: 'Set bars' },
                ]}
                value={bars === null ? 'loop' : 'bars'}
                onChange={(choice) => onChange(choice === 'loop' ? null : last.current)}
            />
            {bars !== null ? (
                <label className="flex items-center gap-1.5 text-sm text-muted">
                    <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MOST_BARS}
                        value={text}
                        onChange={(event) => {
                            setText(event.target.value);
                            const value = Math.round(Number(event.target.value));
                            if (value >= 1) onChange(Math.min(value, MOST_BARS));
                        }}
                        onBlur={() => setText(String(bars))}
                        className={cn(SMALL_FIELD, 'w-20 text-center')}
                        aria-label="Bars"
                    />
                    bars
                </label>
            ) : null}
        </div>
    );
}

function lengthProblem(click: ClickTrack) {
    if (click.bars === null) return null;
    if (click.bars < 1 || click.bars > MOST_BARS) return `Choose 1 to ${MOST_BARS} bars.`;
    if (clickTiming(click).end > LONGEST_CLICK) {
        return 'That runs over 10 minutes. For longer, choose “Until I stop it”.';
    }
    return null;
}

function lengthHint(click: ClickTrack) {
    if (click.bars === null) return 'It loops until you press stop.';
    return `Plays ${formatTime(clickTiming(click).end)}, then stops, so the next song can start by itself.`;
}

/** Plays the click as it's set up, looping, on this device only: Live doesn't follow it. */
function useClickPreview(click: ClickTrack) {
    const engine = useRef<Multitrack | null>(null);
    /** How the click loaded now sounds, and how long its beats and bars are. */
    const heard = useRef<{ sound: string; timing: ClickTiming } | null>(null);
    /** Goes up with each start and stop, so a start that something newer overtook doesn't play. */
    const turn = useRef(0);
    const [playing, setPlaying] = useState(false);
    const looped = useMemo<ClickTrack>(() => ({ ...click, bars: null }), [click]);
    const sound = clickSound(click);

    const load = useCallback((target: Multitrack, settings: ClickTrack) => {
        const looping = { ...settings, bars: null };
        target.pause();
        target.remove(CLICK_CHANNEL);
        target.setBuffer(CLICK_CHANNEL, renderClick(looping));
        const timing = clickTiming(looping);
        target.setLoop({ start: timing.countIn, end: timing.end });
        heard.current = { sound: clickSound(settings), timing };
        return timing;
    }, []);

    /** Plays from `position`, heard at the audio clock time `at` gives, once the browser lets audio play. */
    const start = useCallback((target: Multitrack, position: number, at: () => number) => {
        const mine = ++turn.current;
        void target.context.resume().then(async () => {
            if (turn.current !== mine) return;
            await target.playFrom(position, at());
            if (turn.current === mine) setPlaying(true);
        });
    }, []);

    // A change heard straight away, carrying on from the next beat.
    useEffect(() => {
        const current = engine.current;
        const was = heard.current;
        if (!current?.playing || !was || was.sound === sound) return;
        const position = current.position;
        const now = current.context.currentTime;
        const next = load(current, looped);
        if (position < was.timing.countIn) {
            start(current, 0, () => now + 0.05);
            return;
        }
        const beat = Math.ceil((position + 0.05 - was.timing.countIn) / was.timing.beat);
        const inBar = beat % was.timing.beats;
        const at = now + was.timing.countIn + beat * was.timing.beat - position;
        start(current, next.countIn + (inBar < next.beats ? inBar : 0) * next.beat, () => at);
    }, [sound, looped, load, start]);

    useEffect(() => () => engine.current?.dispose(), []);

    const stop = useCallback(() => {
        turn.current++;
        engine.current?.pause();
        setPlaying(false);
    }, []);

    const toggle = () => {
        if (engine.current?.playing) {
            stop();
            return;
        }
        const current = (engine.current ??= new Multitrack());
        load(current, click);
        start(current, 0, () => current.context.currentTime + 0.05);
    };

    /** Plays `settings` from `fraction` of the way into a bar, heard at `at` (milliseconds on the page's clock): on a tap. */
    const join = useCallback(
        (settings: ClickTrack, at: number, fraction: number) => {
            const current = (engine.current ??= new Multitrack());
            const timing = load(current, settings);
            start(current, timing.countIn + fraction * timing.bar, () => audioTimeOf(current.context, at));
        },
        [load, start],
    );

    const position = useCallback(() => (engine.current?.playing ? engine.current.position : null), []);
    return { playing, toggle, stop, join, position, looped };
}

let audition: AudioContext | null = null;

/** Plays a moment of a sound, to choose by ear. */
function playSample(sound: ClickSound) {
    audition ??= new AudioContext();
    void audition.resume();
    const source = audition.createBufferSource();
    source.buffer = soundSample(sound);
    source.connect(audition.destination);
    source.start();
}

function Setting({
    label,
    hint,
    error,
    children,
}: {
    label: string;
    hint?: string;
    error?: boolean;
    children: ReactNode;
}) {
    return (
        <div className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
            {children}
            {hint ? <p className={cn('text-xs', error ? 'font-medium text-danger' : 'text-dim')}>{hint}</p> : null}
        </div>
    );
}

function Segmented<T extends string | number>({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
}) {
    return (
        <div
            role="radiogroup"
            aria-label={label}
            className="inline-flex flex-wrap gap-1 rounded-xl bg-stage/60 p-1 ring-1 ring-line"
        >
            {options.map((option) => (
                <button
                    key={String(option.value)}
                    type="button"
                    role="radio"
                    aria-checked={option.value === value}
                    onClick={() => onChange(option.value)}
                    className={cn(
                        'rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                        option.value === value ? 'bg-primary text-white shadow' : 'text-muted hover:text-text',
                    )}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={cn(
                'min-w-14 rounded-xl border px-3 py-2 font-mono text-sm font-bold transition',
                active
                    ? 'border-primary/60 bg-primary/15 text-text'
                    : 'border-line bg-panel-2 text-muted hover:text-text',
            )}
        >
            {children}
        </button>
    );
}

function Switch({
    checked,
    onChange,
    children,
}: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className="flex items-center gap-3 rounded-xl py-1.5 text-sm font-semibold"
        >
            <span
                className={cn(
                    'relative h-6 w-11 shrink-0 rounded-full transition',
                    checked ? 'bg-primary' : 'bg-tint/15',
                )}
            >
                <span
                    className={cn(
                        'absolute top-0.5 size-5 rounded-full bg-white shadow transition-all',
                        checked ? 'left-5.5' : 'left-0.5',
                    )}
                />
            </span>
            {children}
        </button>
    );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            title={label}
            className="flex size-10 items-center justify-center rounded-full border border-line bg-panel-2 text-muted transition hover:text-text"
        >
            {children}
        </button>
    );
}
