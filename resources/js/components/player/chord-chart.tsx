import { Minus, Music2, Plus } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
    followPlan,
    lineTimes,
    NOWHERE,
    parseChart,
    placeAt,
    segmentsOf,
    spellingIn,
    transposeChord,
    type Chart,
    type ChartLine,
    type FollowPlan,
    type Place,
} from '@/lib/chart';
import { ORIGINAL_TEMPO } from '@/lib/keys';
import { cn } from '@/lib/utils';
import type { Section, SongChart } from '@/types';

const SIZES = [0.875, 1, 1.125, 1.25, 1.5, 1.75, 2];
const SIZE_KEY = 'worshiptracks.chartSize';
const CHORDS_KEY = 'worshiptracks.chartChords';
/** How long the chart leaves the scrolling to someone who scrolled it themselves, in milliseconds. */
const HANDS_OFF = 4000;

interface Props {
    chart: SongChart;
    /** The song's markers, in seconds of the version being played. */
    sections: Section[];
    /** How far the version being played is from the recorded key, which the chart is written in. */
    semitones: number;
    /** The version's tempo, in thousandths of the recorded one. */
    tempo: number;
    /** The key being heard: chords are spelled the way that key spells them. */
    playedKey: string | null;
    /** Where the music is, in seconds of the version being played. Read every frame. */
    position: () => number;
    /** Jumps the music to a line or section that has a time, when this player may move it. */
    onSeek?: (seconds: number) => void;
    /** Buttons for the chart's header, like Edit. */
    actions?: ReactNode;
    collapsed?: boolean;
    /** Classes for the scrolling part, such as its height. */
    className?: string;
}

/** A song's chords and lyrics, following the music: the part being played is lit and kept in view. */
export function ChordChart({
    chart,
    sections,
    semitones,
    tempo,
    playedKey,
    position,
    onSeek,
    actions,
    collapsed = false,
    className,
}: Props) {
    const parsed = useMemo(() => parseChart(chart.text), [chart.text]);
    const times = useMemo(() => lineTimes(parsed, chart.timing), [parsed, chart.timing]);
    const scale = ORIGINAL_TEMPO / tempo;
    const plan = useMemo(() => followPlan(parsed, times, sections, scale), [parsed, times, sections, scale]);
    const place = usePlace(plan, position);
    const look = useChartLook();
    const { box, handsOn } = useFollowScroll(place, !collapsed);
    const names = useMemo(() => spellingIn(playedKey), [playedKey]);

    const lineTime = (line: number) => {
        const time = times[line];
        return onSeek && time != null ? time * scale : null;
    };
    const sectionTime = (section: number) =>
        onSeek ? (plan.marks.find((mark) => mark.section === section)?.time ?? null) : null;

    return (
        <div className="overflow-hidden rounded-2xl border border-line bg-panel/80">
            <ChartHeader look={look} playedKey={playedKey} actions={actions} />
            {collapsed ? null : (
                <div
                    ref={box}
                    onWheel={handsOn}
                    onTouchStart={handsOn}
                    onPointerDown={handsOn}
                    className={cn('relative overflow-y-auto px-4 py-4 scrollbar-thin sm:px-6', className)}
                >
                    <ChartBody
                        chart={parsed}
                        place={place}
                        chords={look.chords}
                        size={SIZES[look.size]}
                        transpose={(chord) => transposeChord(chord, semitones, names)}
                        lineTime={lineTime}
                        sectionTime={sectionTime}
                        onSeek={onSeek}
                    />
                </div>
            )}
        </div>
    );
}

/** The chart as text, sections and lines, with the place being played lit. */
export function ChartBody({
    chart,
    place = NOWHERE,
    chords = true,
    size = 1,
    transpose = (chord) => chord,
    lineTime = () => null,
    sectionTime = () => null,
    onSeek,
}: {
    chart: Chart;
    place?: Place;
    chords?: boolean;
    /** The text size, in rem. */
    size?: number;
    transpose?: (chord: string) => string;
    lineTime?: (line: number) => number | null;
    sectionTime?: (section: number) => number | null;
    onSeek?: (seconds: number) => void;
}) {
    if (chart.lines.length === 0 && chart.sections.length === 0) {
        return <p className="text-sm text-muted">The chart is empty.</p>;
    }
    let first = 0;
    return (
        <div className="leading-snug" style={{ fontSize: `${size}rem` }}>
            {chart.sections.map((section, index) => {
                const start = first;
                first += section.lines.length;
                const active = place.section === index;
                const jump = sectionTime(index);
                return (
                    <section
                        key={index}
                        data-section={index}
                        className={cn(
                            'mb-[0.9em] border-l-2 pl-3 transition-colors last:mb-0',
                            active ? 'border-gold' : 'border-transparent',
                        )}
                    >
                        {section.name ? (
                            <h4
                                className={cn(
                                    'mb-[0.3em] text-[0.7em] font-bold tracking-widest uppercase',
                                    active ? 'text-gold' : 'text-muted',
                                    jump !== null && 'cursor-pointer hover:text-text',
                                )}
                                onClick={jump !== null ? () => onSeek?.(jump) : undefined}
                            >
                                {section.name}
                            </h4>
                        ) : null}
                        {section.lines.map((line, offset) => {
                            const at = start + offset;
                            const time = lineTime(at);
                            return (
                                <LineView
                                    key={offset}
                                    index={at}
                                    line={line}
                                    active={place.line === at}
                                    chords={chords}
                                    transpose={transpose}
                                    onClick={time !== null ? () => onSeek?.(time) : undefined}
                                />
                            );
                        })}
                    </section>
                );
            })}
        </div>
    );
}

function LineView({
    index,
    line,
    active,
    chords,
    transpose,
    onClick,
}: {
    index: number;
    line: ChartLine;
    active: boolean;
    chords: boolean;
    transpose: (chord: string) => string;
    onClick?: () => void;
}) {
    let content: ReactNode;
    if (line.note !== null) {
        content = <span className="text-[0.85em] text-muted italic">{line.note}</span>;
    } else if (line.lyric === '') {
        if (!chords) return null;
        content = (
            <span className="font-bold text-gold">
                {line.chords.map((chord, at) => (
                    <span key={at} className={cn('mr-[0.9em]', isMark(chord.chord) && 'font-normal text-dim')}>
                        {transpose(chord.chord)}
                    </span>
                ))}
            </span>
        );
    } else if (!chords || line.chords.length === 0) {
        content = line.lyric;
    } else {
        content = segmentsOf(line).map((segment, at) => {
            if (segment.chord === null) return <Fragment key={at}>{segment.text}</Fragment>;
            const [, lead, word, rest] = segment.text.match(/^(\s*)(\S*)([\s\S]*)$/) ?? ['', '', '', ''];
            return (
                <Fragment key={at}>
                    {lead}
                    <span className="inline-block">
                        <span className="block pr-[0.35em] text-[0.8em] leading-tight font-bold text-gold">
                            {transpose(segment.chord)}
                        </span>
                        {word || ' '}
                    </span>
                    {rest}
                </Fragment>
            );
        });
    }

    return (
        <div
            data-line={index}
            onClick={onClick}
            className={cn(
                '-mx-2 rounded-lg px-2 py-[0.15em] whitespace-pre-wrap transition-colors',
                line.gap && 'mt-[0.7em]',
                active ? 'bg-primary/15 ring-1 ring-primary/30' : onClick && 'cursor-pointer hover:bg-tint/5',
            )}
        >
            {content}
        </div>
    );
}

function ChartHeader({
    look,
    playedKey,
    actions,
}: {
    look: ReturnType<typeof useChartLook>;
    playedKey: string | null;
    actions?: ReactNode;
}) {
    return (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
            <Music2 className="size-4 text-gold" />
            <h3 className="font-display font-semibold">Chords &amp; lyrics</h3>
            {playedKey ? (
                <span className="rounded-md bg-gold/15 px-1.5 py-0.5 text-[11px] font-bold text-gold">
                    Key {playedKey}
                </span>
            ) : null}
            <div className="ml-auto flex items-center gap-1.5">
                <button
                    type="button"
                    onClick={look.toggleChords}
                    aria-pressed={look.chords}
                    title={look.chords ? 'Show only the words' : 'Show the chords'}
                    className={cn(
                        'h-8 rounded-lg px-2.5 text-xs font-semibold transition',
                        look.chords ? 'bg-gold/15 text-gold' : 'bg-tint/5 text-muted hover:text-text',
                    )}
                >
                    Chords
                </button>
                <div
                    className="flex h-8 items-center rounded-lg bg-tint/5 pointer-coarse:h-11"
                    role="group"
                    aria-label="Text size"
                >
                    <button
                        type="button"
                        onClick={look.smaller}
                        disabled={look.size === 0}
                        className="flex h-full items-center px-2 text-muted hover:text-text disabled:opacity-40"
                        aria-label="Smaller text"
                    >
                        <Minus className="size-3.5" />
                    </button>
                    <span className="text-xs font-bold text-muted">Aa</span>
                    <button
                        type="button"
                        onClick={look.bigger}
                        disabled={look.size === SIZES.length - 1}
                        className="flex h-full items-center px-2 text-muted hover:text-text disabled:opacity-40"
                        aria-label="Bigger text"
                    >
                        <Plus className="size-3.5" />
                    </button>
                </div>
                {actions}
            </div>
        </div>
    );
}

/** A small button for the chart's header. */
export function ChartButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button
            type="button"
            {...props}
            className={cn(
                'flex h-8 items-center gap-1.5 rounded-lg bg-tint/5 px-2.5 text-xs font-semibold text-muted transition hover:text-text disabled:opacity-40',
                className,
            )}
        />
    );
}

/** Where the song is in the chart, checked every frame and updated only when it moves on. */
export function usePlace(plan: FollowPlan, position: () => number) {
    const [place, setPlace] = useState<Place>(NOWHERE);
    const read = useRef(position);
    read.current = position;

    useEffect(() => {
        let frame = 0;
        let shown = '';
        const tick = () => {
            const next = placeAt(plan, read.current());
            const id = `${next.section}:${next.line}`;
            if (id !== shown) {
                shown = id;
                setPlace(next);
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [plan]);

    return place;
}

/** Keeps the line or section being played a third of the way down, unless someone just scrolled. */
function useFollowScroll(place: Place, shown: boolean) {
    const box = useRef<HTMLDivElement>(null);
    const touched = useRef(Number.NEGATIVE_INFINITY);

    useEffect(() => {
        const element = box.current;
        if (!shown || !element || performance.now() - touched.current < HANDS_OFF) return;
        const target =
            place.line !== null
                ? element.querySelector<HTMLElement>(`[data-line="${place.line}"]`)
                : place.section !== null
                  ? element.querySelector<HTMLElement>(`[data-section="${place.section}"]`)
                  : null;
        if (!target) return;
        element.scrollTo({ top: Math.max(0, target.offsetTop - element.clientHeight * 0.3), behavior: 'smooth' });
    }, [place.line, place.section, shown]);

    return {
        box,
        handsOn: () => {
            touched.current = performance.now();
        },
    };
}

/** This device's way of showing charts: with or without chords (singers often want only the words), and how big. */
function useChartLook() {
    const [size, setSize] = useState(() => {
        const saved = read(SIZE_KEY);
        const index = saved === null ? Number.NaN : Number(saved);
        return Number.isInteger(index) && index >= 0 && index < SIZES.length ? index : 2;
    });
    const [chords, setChords] = useState(() => read(CHORDS_KEY) !== 'off');

    const resize = (step: number) =>
        setSize((current) => {
            const next = Math.min(SIZES.length - 1, Math.max(0, current + step));
            window.localStorage.setItem(SIZE_KEY, String(next));
            return next;
        });

    return {
        size,
        chords,
        smaller: () => resize(-1),
        bigger: () => resize(1),
        toggleChords: () =>
            setChords((current) => {
                window.localStorage.setItem(CHORDS_KEY, current ? 'off' : 'on');
                return !current;
            }),
    };
}

function read(key: string) {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

function isMark(token: string) {
    return !/^[(]?[A-G]/.test(token);
}
