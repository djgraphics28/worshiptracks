import { router } from '@inertiajs/react';
import { ChevronDown, ChevronUp, Eraser, Music2, Pencil, Timer, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { toast } from 'sonner';
import { Button, Textarea } from '@/components/ui';
import { cuesOf, followPlan, lineTimes, parseChart, type Chart } from '@/lib/chart';
import { ORIGINAL_TEMPO, transposeKey } from '@/lib/keys';
import { cn, formatTime } from '@/lib/utils';
import type { ChartCue, Section, SongChart } from '@/types';
import { ChartBody, ChartButton, ChordChart, usePlace } from './chord-chart';

const OPEN_KEY = 'worshiptracks.chartOpen';

const EXAMPLE = `Verse 1
G                 C          G
Amazing grace how sweet the sound
               D
That saved a wretch like me

Chorus
[G]My chains are [C]gone, I've been set [G]free`;

interface Props {
    songId: number;
    chart: SongChart | null;
    /** The song's markers, in seconds of the version being played. */
    sections: Section[];
    semitones: number;
    tempo: number;
    /** The key the song was recorded in, which the chart is written in. */
    songKey: string | null;
    canManage: boolean;
    position: () => number;
    onSeek: (seconds: number) => void;
}

/** The player's chord chart: following the song, or being written and synced by someone who manages it. */
export function ChartPanel({ songId, chart, sections, semitones, tempo, songKey, canManage, position, onSeek }: Props) {
    const [editing, setEditing] = useState(false);
    const [open, setOpen] = useState(
        () => typeof window === 'undefined' || window.localStorage.getItem(OPEN_KEY) !== 'closed',
    );
    const playedKey = semitones === 0 ? songKey : (transposeKey(songKey, semitones) ?? songKey);

    if (editing) {
        return (
            <ChartEditor
                songId={songId}
                chart={chart}
                position={position}
                onSeek={onSeek}
                canSync={tempo === ORIGINAL_TEMPO}
                onClose={() => setEditing(false)}
            />
        );
    }

    if (!chart) {
        if (!canManage) return null;
        return (
            <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-line bg-panel/40 px-4 py-3 text-left text-sm text-muted transition hover:border-tint/20 hover:text-text"
            >
                <Music2 className="size-5 shrink-0 text-gold" />
                <span>
                    <span className="font-semibold text-text">Add chords &amp; lyrics</span> · paste the chart, and it
                    follows the song as it plays.
                </span>
            </button>
        );
    }

    const toggle = () => {
        window.localStorage.setItem(OPEN_KEY, open ? 'closed' : 'open');
        setOpen(!open);
    };
    return (
        <ChordChart
            chart={chart}
            sections={sections}
            semitones={semitones}
            tempo={tempo}
            playedKey={playedKey}
            position={position}
            onSeek={onSeek}
            collapsed={!open}
            className="max-h-[min(60dvh,32rem)]"
            actions={
                <>
                    {canManage ? (
                        <ChartButton onClick={() => setEditing(true)}>
                            <Pencil className="size-3.5" /> Edit
                        </ChartButton>
                    ) : null}
                    <ChartButton onClick={toggle} title={open ? 'Hide the chart' : 'Show the chart'}>
                        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </ChartButton>
                </>
            }
        />
    );
}

function ChartEditor({
    songId,
    chart,
    position,
    onSeek,
    canSync,
    onClose,
}: {
    songId: number;
    chart: SongChart | null;
    position: () => number;
    onSeek: (seconds: number) => void;
    /** Lines are synced at the recorded tempo, as markers are. */
    canSync: boolean;
    onClose: () => void;
}) {
    const [tab, setTab] = useState<'write' | 'sync'>('write');
    const [text, setText] = useState(chart?.text ?? '');
    const [timing, setTiming] = useState<ChartCue[]>(chart?.timing ?? []);
    const [saving, setSaving] = useState(false);
    const parsed = useMemo(() => parseChart(text), [text]);
    const times = useMemo(() => lineTimes(parsed, timing), [parsed, timing]);
    const singable = parsed.lines.filter(({ line }) => line.key !== '').length;
    const synced = times.filter((time) => time !== null).length;
    const empty = text.trim() === '';

    const save = () => {
        setSaving(true);
        router.put(
            `/songs/${songId}/chart`,
            { chart: text, timing: cuesOf(parsed, times).map((cue) => ({ line: cue.line, time: cue.time })) },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: onClose,
                onError: (errors) => toast.error(Object.values(errors)[0] ?? 'The chart wasn’t saved.'),
                onFinish: () => setSaving(false),
            },
        );
    };

    return (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Music2 className="size-4 text-gold" />
                    <h3 className="font-display font-semibold">Chords &amp; lyrics</h3>
                </div>
                <div className="flex rounded-lg bg-tint/5 p-0.5" role="group" aria-label="Chart editor">
                    {(
                        [
                            ['write', 'Write', true],
                            ['sync', 'Sync lines', canSync && singable > 0],
                        ] as const
                    ).map(([value, label, enabled]) => (
                        <button
                            key={value}
                            type="button"
                            onClick={(event) => {
                                setTab(value);
                                // Leaves Enter to the sync keys rather than this button.
                                event.currentTarget.blur();
                            }}
                            disabled={!enabled}
                            aria-pressed={tab === value}
                            title={
                                value === 'sync' && !canSync
                                    ? 'Switch back to the original tempo to sync lines'
                                    : value === 'sync' && singable === 0
                                      ? 'Write the chart first'
                                      : undefined
                            }
                            className={cn(
                                'rounded-md px-3 py-1 text-xs font-semibold transition disabled:opacity-40',
                                tab === value ? 'bg-primary text-white' : 'text-muted hover:text-text',
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>

            {tab === 'write' ? (
                <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                        <Textarea
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={EXAMPLE}
                            wrap="off"
                            spellCheck={false}
                            aria-label="Chart"
                            className="h-[min(26rem,60dvh)] resize-y font-mono text-[13px] leading-relaxed whitespace-pre pointer-coarse:text-base"
                        />
                        <p className="mt-2 text-xs text-dim">
                            Paste chords above the words, or ChordPro like [G]Amazing. Put section names such as Verse 1
                            or Chorus on their own line: the chart follows the timeline markers with those names.
                        </p>
                    </div>
                    <div className="h-[min(26rem,60dvh)] overflow-y-auto rounded-xl border border-line bg-panel/60 p-4 scrollbar-thin">
                        {empty ? (
                            <p className="text-sm text-dim">The chart shows here as you type.</p>
                        ) : (
                            <ChartBody chart={parsed} size={0.95} />
                        )}
                    </div>
                </div>
            ) : (
                <SyncLines
                    chart={parsed}
                    times={times}
                    onChange={(next) => setTiming(cuesOf(parsed, next))}
                    position={position}
                    onSeek={onSeek}
                />
            )}

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto text-xs text-muted">
                    {singable > 0 ? `${synced} of ${singable} lines synced` : null}
                </span>
                <Button tone="ghost" onClick={onClose}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={saving || (empty && !chart)}>
                    {empty && chart ? 'Remove chart' : 'Save chart'}
                </Button>
            </div>
        </div>
    );
}

/** Times each line: play the song and tap as each line begins. */
function SyncLines({
    chart,
    times,
    onChange,
    position,
    onSeek,
}: {
    chart: Chart;
    times: (number | null)[];
    onChange: (times: (number | null)[]) => void;
    position: () => number;
    onSeek: (seconds: number) => void;
}) {
    const singable = useMemo(() => chart.lines.flatMap(({ line }, index) => (line.key === '' ? [] : [index])), [chart]);
    const [cursor, setCursor] = useState(() => singable.find((index) => times[index] == null) ?? singable[0] ?? 0);
    const plan = useMemo(() => followPlan(chart, times, []), [chart, times]);
    const playing = usePlace(plan, position).line;
    const list = useRef<HTMLDivElement>(null);
    const latest = useRef({ times, cursor, singable, onChange, position });
    latest.current = { times, cursor, singable, onChange, position };

    const stamp = () => {
        const { times, cursor, singable, onChange, position } = latest.current;
        const next = [...times];
        next[cursor] = Math.round(position() * 100) / 100;
        onChange(next);
        setCursor(singable.find((index) => index > cursor) ?? cursor);
    };
    const undo = () => {
        const { times, cursor, singable, onChange } = latest.current;
        const previous = singable.findLast((index) => index < cursor);
        if (previous === undefined) return;
        const next = [...times];
        next[previous] = null;
        onChange(next);
        setCursor(previous);
    };
    const clear = (index: number) => {
        const next = [...latest.current.times];
        next[index] = null;
        onChange(next);
    };
    const actions = useRef({ stamp, undo });
    actions.current = { stamp, undo };

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;
            // Enter still presses a button that has the focus.
            const onButton = target.tagName === 'BUTTON';
            if (event.key === 'ArrowDown' || (event.key === 'Enter' && !onButton)) {
                event.preventDefault();
                actions.current.stamp();
            } else if (event.key === 'ArrowUp' || (event.key === 'Backspace' && !onButton)) {
                event.preventDefault();
                actions.current.undo();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    useEffect(() => {
        const box = list.current;
        const row = box?.querySelector<HTMLElement>(`[data-row="${cursor}"]`);
        if (box && row) box.scrollTo({ top: Math.max(0, row.offsetTop - box.clientHeight * 0.4), behavior: 'smooth' });
    }, [cursor]);

    // A button keeps focus after a click, and Space or Enter would press it again.
    const press = (action: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
        action();
        event.currentTarget.blur();
    };

    let first = 0;
    return (
        <div>
            <p className="mb-3 text-sm text-muted">
                Play the song and press <kbd className="font-mono text-text">Enter</kbd> or tap Next line as each line
                begins. <kbd className="font-mono text-text">↑</kbd> takes the last one back; click a line to start from
                it.
            </p>
            <div
                ref={list}
                className="relative max-h-[24rem] overflow-y-auto rounded-xl border border-line bg-panel/60 p-2 scrollbar-thin"
            >
                {chart.sections.map((section, sectionIndex) => {
                    const start = first;
                    first += section.lines.length;
                    return (
                        <div key={sectionIndex} className="mb-2 last:mb-0">
                            {section.name ? (
                                <p className="px-2 pt-1 text-[11px] font-bold tracking-widest text-muted uppercase">
                                    {section.name}
                                </p>
                            ) : null}
                            {section.lines.map((line, offset) => {
                                const index = start + offset;
                                if (line.key === '') return null;
                                const time = times[index];
                                return (
                                    <div
                                        key={offset}
                                        data-row={index}
                                        className={cn(
                                            'flex items-center gap-2 rounded-lg px-2 py-1',
                                            index === cursor && 'bg-primary/15 ring-1 ring-primary/40',
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={press(() => time != null && onSeek(time))}
                                            disabled={time == null}
                                            className="w-16 shrink-0 text-left font-mono text-xs text-muted hover:text-text disabled:hover:text-muted"
                                            title={time != null ? 'Play from here' : undefined}
                                        >
                                            {time != null ? clock(time) : '—'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={press(() => setCursor(index))}
                                            className={cn(
                                                'min-w-0 flex-1 truncate text-left text-sm',
                                                playing === index ? 'font-semibold text-gold' : 'text-text',
                                            )}
                                        >
                                            {line.lyric || line.chords.map((chord) => chord.chord).join('  ')}
                                        </button>
                                        {time != null ? (
                                            <button
                                                type="button"
                                                onClick={press(() => clear(index))}
                                                className="rounded p-1 text-dim hover:text-danger"
                                                aria-label="Clear this line's time"
                                            >
                                                <X className="size-3.5" />
                                            </button>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                    );
                })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                <Button size="lg" onClick={press(stamp)}>
                    <Timer className="size-5" /> Next line
                </Button>
                <Button tone="outline" size="lg" onClick={press(undo)}>
                    <Undo2 className="size-4" /> Undo
                </Button>
                <Button
                    tone="ghost"
                    size="lg"
                    onClick={press(() => {
                        onChange(times.map(() => null));
                        setCursor(singable[0] ?? 0);
                    })}
                >
                    <Eraser className="size-4" /> Clear all
                </Button>
            </div>
        </div>
    );
}

function clock(seconds: number) {
    return `${formatTime(seconds)}.${Math.floor((seconds % 1) * 10)}`;
}
