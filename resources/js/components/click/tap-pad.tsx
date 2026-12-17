import { Check, Hand, Square } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { clickSound, clickTiming, fitSubdivision, subdivisions, type ClickTrack } from '@/lib/click';
import {
    carryOn,
    inStep,
    joinAt,
    pauseAfter,
    readTaps,
    tapInBar,
    tapsPerBar,
    TAPS_NEEDED,
    TOGETHER,
    withTap,
    type Joined,
    type Tap,
    type TapBase,
    type TapJoin,
    type Tapped,
    type TapReading,
} from '@/lib/taps';
import { cn } from '@/lib/utils';

/** The preview the click comes in on. */
export interface TapPreview {
    playing: boolean;
    stop: () => void;
    /** Plays `click` from `fraction` of the way into a bar, heard at `at` in milliseconds on the page's clock. */
    join: (click: ClickTrack, at: number, fraction: number) => void;
}

interface Props {
    click: ClickTrack;
    preview: TapPreview;
    onTapped: (tapped: Tapped) => void;
}

interface Run {
    taps: Tap[];
    reading: TapReading | null;
    base: TapBase;
}

/**
 * A big pad to tap the beat on, with a touchpad, a mouse, a finger or the space bar. The tempo sets
 * itself from the taps, and the time signature too once beat 1 is tapped with two fingers. The
 * click comes in on the next tap, so you hear what you tapped and can tap on to fine-tune it.
 */
export function TapPad({ click, preview, onTapped }: Props) {
    const [run, setRun] = useState<Run | null>(null);
    const [over, setOver] = useState(false);
    const latest = useRef({ click, preview, run });
    latest.current = { click, preview, run };
    const joined = useRef<(Joined & { sound: string }) | null>(null);
    const flash = useRef<HTMLSpanElement>(null);
    const touches = useRef(new Set<number>());
    const lastTouch = useRef(-Infinity);
    const timer = useRef<number | undefined>(undefined);
    const help = useId();

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const play = (tapped: Tapped, join: TapJoin, bar: number) => {
        const settings = { ...latest.current.click, ...tapped };
        const interval = (clickTiming(settings).bar * 1000) / bar;
        joined.current = { ...join, interval, bar, sound: clickSound(settings) };
        latest.current.preview.join(settings, join.at, join.fraction);
    };

    const tap = (at: number, one: boolean) => {
        const { click, preview, run } = latest.current;
        const { taps, fresh } = withTap(run?.taps ?? [], { at, one });
        if (run && taps === run.taps) return;
        flashPad(flash.current, one);
        if (fresh) {
            joined.current = null;
            if (preview.playing) preview.stop();
        }
        const base = run && !fresh ? run.base : { timeSignature: click.timeSignature, subdivision: click.subdivision };
        const reading = readTaps(taps, base);
        setRun({ taps, reading, base });
        setOver(false);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOver(true), pauseAfter(taps));
        if (!reading) return;

        onTapped(reading.tapped);
        const join = joinAt(reading, at);
        const was = joined.current;
        const sound = clickSound({ ...click, ...reading.tapped });
        if (preview.playing && was && was.sound === sound && inStep(was, join)) return;
        play(reading.tapped, join, tapsPerBar(reading));
    };

    /** Hears the same taps in another time signature, carrying on in step with the click. */
    const choose = (tapped: Tapped) => {
        const { preview, run } = latest.current;
        if (!run) return;
        const base = { timeSignature: tapped.timeSignature, subdivision: tapped.subdivision };
        const reading = readTaps(run.taps, base);
        if (!reading) return;
        setRun({ ...run, base, reading });
        onTapped(reading.tapped);
        const now = performance.now();
        const was = joined.current;
        play(reading.tapped, preview.playing && was ? carryOn(was, now) : joinAt(reading, now), tapsPerBar(reading));
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.focus({ preventScroll: true });
        if (event.pointerType === 'touch' || event.pointerType === 'pen') {
            const together = touches.current.size > 0 && event.timeStamp - lastTouch.current < TOGETHER;
            touches.current.add(event.pointerId);
            lastTouch.current = event.timeStamp;
            tap(event.timeStamp, together);
            return;
        }
        // A two-finger tap on a touchpad is a right click, as is a click with Control held on a Mac.
        if (event.button === 0 || event.button === 2) tap(event.timeStamp, event.button === 2 || event.ctrlKey);
    };

    const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
        touches.current.delete(event.pointerId);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) tap(event.timeStamp, event.key === 'Enter' || event.shiftKey);
    };

    const reading = run?.reading ?? null;
    const tapping = run !== null && !over;
    const shown = reading && (tapping || setTo(click, reading.tapped)) ? reading : null;
    const other = shown?.other ?? null;

    return (
        <div className="space-y-2">
            <div
                role="button"
                tabIndex={0}
                aria-label="Tap pad"
                aria-describedby={help}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                onContextMenu={(event) => event.preventDefault()}
                onKeyDown={onKeyDown}
                className={cn(
                    'relative isolate flex min-h-44 cursor-pointer touch-none flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border-2 p-5 text-center outline-none select-none [-webkit-tap-highlight-color:transparent]',
                    'transition-colors focus-visible:ring-4 focus-visible:ring-primary/25',
                    tapping
                        ? 'border-primary/60 bg-primary/10'
                        : 'border-dashed border-primary/35 bg-primary/5 hover:border-primary/60 hover:bg-primary/10',
                )}
            >
                <span
                    ref={flash}
                    data-one="false"
                    aria-hidden
                    className="pointer-events-none absolute inset-0 -z-10 bg-primary/25 opacity-0 data-[one=true]:bg-gold/30"
                />
                {shown ? (
                    <Reading reading={shown} tapping={tapping} playing={preview.playing} />
                ) : tapping ? (
                    <Counting count={run.taps.length} />
                ) : (
                    <>
                        <span className="flex size-14 items-center justify-center rounded-full bg-primary/15 text-primary ring-8 ring-primary/5">
                            <Hand className="size-7" />
                        </span>
                        <span className="font-display text-xl font-bold">Tap the beat here</span>
                        {run && !run.reading ? (
                            <span className="text-sm font-medium text-gold">
                                Tap at least {TAPS_NEEDED} times in a row.
                            </span>
                        ) : null}
                    </>
                )}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <p id={help} className="max-w-xl text-xs text-dim">
                    <span className="pointer-coarse:hidden">
                        Tap along with the song: on your touchpad with the pointer here, with a click, or with{' '}
                        <Key>Space</Key>. Tap beat 1 with two fingers, or press <Key>Enter</Key>, and it works out the
                        time signature too.
                    </span>
                    <span className="hidden pointer-coarse:inline">
                        Tap along with the song with one finger. Tap beat 1 with two fingers and it works out the time
                        signature too.
                    </span>
                </p>
                {other || preview.playing ? (
                    <div className="flex flex-wrap gap-2">
                        {other ? (
                            <Button size="sm" tone="outline" onClick={() => choose(other)}>
                                Hear it as {describe(other)}
                            </Button>
                        ) : null}
                        {preview.playing ? (
                            <Button size="sm" tone="ghost" onClick={preview.stop}>
                                <Square className="size-3 fill-current" /> Stop the click
                            </Button>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </div>
    );
}

function Counting({ count }: { count: number }) {
    return (
        <>
            <span className="flex gap-2" aria-hidden>
                {Array.from({ length: TAPS_NEEDED }, (_, index) => (
                    <span
                        key={index}
                        className={cn(
                            'size-4 rounded-full transition',
                            index < count ? 'scale-110 bg-primary' : 'bg-tint/15',
                        )}
                    />
                ))}
            </span>
            <span className="font-display text-xl font-bold">Keep tapping…</span>
            <span className="text-sm text-muted" aria-live="polite">
                {count < TAPS_NEEDED ? `${TAPS_NEEDED - count} more and the click comes in.` : 'Keep the taps steady.'}
            </span>
        </>
    );
}

function Reading({ reading, tapping, playing }: { reading: TapReading; tapping: boolean; playing: boolean }) {
    const { bpm, timeSignature } = reading.tapped;
    const feel = subdivisionLabel(reading.tapped);
    const bar = tapsPerBar(reading);
    return (
        <>
            <span
                className={cn(
                    'flex items-center gap-1.5 text-[11px] font-bold tracking-widest uppercase',
                    tapping && playing ? 'text-live' : 'text-muted',
                )}
            >
                {tapping ? (
                    playing ? (
                        <>
                            <span className="size-2 animate-pulse rounded-full bg-live" /> The click is in
                        </>
                    ) : (
                        'Reading your taps'
                    )
                ) : (
                    <>
                        <Check className="size-3.5" /> Set from your taps
                    </>
                )}
            </span>
            <span className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                <span className="flex items-baseline gap-1.5">
                    <span className="font-display text-6xl leading-none font-bold tabular-nums">{bpm}</span>
                    <span className="text-sm font-semibold text-muted">BPM</span>
                </span>
                <span className="rounded-lg bg-tint/10 px-2 py-1 font-mono text-base font-bold">{timeSignature}</span>
                {feel ? <span className="rounded-lg bg-tint/10 px-2 py-1 text-xs font-semibold">{feel}</span> : null}
            </span>
            <span className="flex max-w-xs flex-wrap justify-center gap-1.5" aria-hidden>
                {Array.from({ length: bar }, (_, index) => {
                    const lit = tapping && index === tapInBar(reading);
                    return (
                        <span
                            key={index}
                            className={cn(
                                'size-3 rounded-full transition-[transform,background-color] duration-75',
                                lit ? 'scale-125' : '',
                                lit && index === 0 && 'bg-gold',
                                lit && index > 0 && 'bg-live',
                                !lit && (index === 0 ? 'bg-tint/25 ring-2 ring-tint/15' : 'bg-tint/15'),
                            )}
                        />
                    );
                })}
            </span>
            <span className="max-w-md text-sm text-muted" aria-live="polite">
                {!tapping
                    ? 'Tap again to start over.'
                    : !reading.marked
                      ? 'Tap beat 1 with two fingers to set the time signature.'
                      : reading.perBar === null
                        ? 'Tap beat 1 again at the start of the next bar.'
                        : `${reading.perBar} taps a bar. Keep going to fine-tune it, or stop when it feels right.`}
            </span>
        </>
    );
}

function Key({ children }: { children: ReactNode }) {
    return (
        <kbd className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-text">
            {children}
        </kbd>
    );
}

/** Whether the click is still set as the taps set it. */
function setTo(click: ClickTrack, tapped: Tapped) {
    return (
        click.bpm === tapped.bpm &&
        click.timeSignature === tapped.timeSignature &&
        fitSubdivision(click.timeSignature, click.subdivision) === tapped.subdivision
    );
}

function subdivisionLabel({ timeSignature, subdivision }: Tapped) {
    if (subdivision <= 1) return null;
    return subdivisions(timeSignature).find((option) => option.value === subdivision)?.label ?? null;
}

/** Like "3/4 · 120 BPM · 8ths". */
function describe(tapped: Tapped) {
    return [tapped.timeSignature, `${tapped.bpm} BPM`, subdivisionLabel(tapped)].filter(Boolean).join(' · ');
}

/** Lights the pad for a moment: gold for beat 1. */
function flashPad(element: HTMLSpanElement | null, one: boolean) {
    if (!element) return;
    element.dataset.one = String(one);
    element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
}
