import { Head, Link, usePage } from '@inertiajs/react';
import { ArrowLeft, ChevronRight, Maximize, Minimize } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ClickArt } from '@/components/click/click-art';
import { ClickPlayer } from '@/components/click/click-player';
import { LiveControl } from '@/components/live-control';
import { Player } from '@/components/player/player';
import { SongArt } from '@/components/song-art';
import { EqualizerMark } from '@/components/ui';
import { clickKey } from '@/lib/now-playing';
import { clickLengthLabel, type ClickTrack } from '@/lib/click';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { keyName, tempoName } from '@/lib/keys';
import { useLeaderFromPage } from '@/lib/live';
import { useCan } from '@/lib/team';
import { cn, formatDate } from '@/lib/utils';
import type { KeyVersions, SharedProps, SongChart, SongKey, SongSummary, Track } from '@/types';

type Item =
    | {
          kind: 'song';
          entryId: number;
          song: SongSummary;
          tracks: Track[];
          notes: string | null;
          chart: SongChart | null;
          semitones: number;
          tempo: number;
          keys: SongKey[];
          versions: KeyVersions;
      }
    | { kind: 'click'; entryId: number; click: ClickTrack };

interface Props {
    setlist: { id: number; title: string; serviceOn: string; covered: string[] };
    /** The running order: songs, and click tracks that stand on their own. */
    items: Item[];
    /** The address phones on the band's network open, when the app listens beyond this computer. */
    lanAddress: string | null;
}

/** Service mode: a full-screen, distraction-free player for the media team on Sunday. */
export default function SetlistPlay({ setlist, items, lanAddress }: Props) {
    const { live } = usePage<SharedProps>().props;
    const canLead = useCan('manage_setlists');
    useLeaderFromPage(live, setlist.id);
    const [current, setCurrent] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);
    const [startNext, setStartNext] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const strip = useRef<HTMLElement>(null);
    const entry = items[current];
    const upNext = items[current + 1];
    const onEnded = () => {
        if (autoAdvance && upNext) go(current + 1, true);
    };

    useEffect(() => {
        const onChange = () => setFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    // Below lg the setlist is a sideways strip: bring the current item into it without scrolling the page.
    useEffect(() => {
        const aside = strip.current;
        const item = aside?.querySelectorAll<HTMLElement>(':scope > button')[current];
        if (!aside || !item) return;
        const left = item.getBoundingClientRect().left - aside.getBoundingClientRect().left + aside.scrollLeft;
        // Instant: a smooth scroll gets cancelled while the next item's player mounts.
        aside.scrollTo({ left: left - (aside.clientWidth - item.offsetWidth) / 2 });
    }, [current]);

    const go = (index: number, play = false) => {
        setStartNext(play);
        setCurrent(index);
    };

    return (
        <div className="min-h-dvh">
            <Head title={`Service · ${setlist.title}`} />
            {/* On phones the header wraps to several rows, so it scrolls away instead of covering the player. */}
            <header className="relative z-30 flex flex-wrap items-center gap-3 border-b border-line bg-stage/90 px-safe-4 pt-safe-3 pb-3 backdrop-blur sm:tall:sticky sm:tall:top-0">
                <Link
                    href={`/setlists/${setlist.id}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-tint/5 hover:text-text pointer-coarse:min-h-11"
                >
                    <ArrowLeft className="size-4" /> Exit
                </Link>
                <div className="flex items-center gap-2">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-live/20 text-live">
                        <EqualizerMark className="h-3.5" />
                    </span>
                    <div>
                        <p className="text-sm leading-tight font-bold">{setlist.title}</p>
                        <p className="text-[11px] text-muted">
                            {formatDate(setlist.serviceOn, { weekday: 'long', month: 'long', day: 'numeric' })} ·
                            Service mode
                        </p>
                    </div>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    {canLead ? <LiveControl setlistId={setlist.id} lanAddress={lanAddress} /> : null}
                    {setlist.covered.length > 0 ? (
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs text-muted">On track:</span>
                            {setlist.covered.map((key) => (
                                <span
                                    key={key}
                                    className="flex items-center gap-1 rounded-md bg-gold/15 px-2 py-0.5 text-xs font-bold text-gold"
                                >
                                    <InstrumentIcon name={key} className="size-3.5" colored={false} />{' '}
                                    {instrument(key).label}
                                </span>
                            ))}
                        </div>
                    ) : null}
                    <label className="flex items-center gap-2 rounded-lg bg-tint/5 px-3 py-1.5 text-xs font-semibold">
                        <input
                            type="checkbox"
                            checked={autoAdvance}
                            onChange={(event) => setAutoAdvance(event.target.checked)}
                            className="accent-live"
                        />
                        Auto-play next
                    </label>
                    <button
                        type="button"
                        onClick={() =>
                            document.fullscreenElement
                                ? document.exitFullscreen()
                                : document.documentElement.requestFullscreen()
                        }
                        className="rounded-lg bg-tint/5 p-2 text-muted hover:text-text"
                        title="Full screen"
                    >
                        {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
                    </button>
                </div>
            </header>

            {/* Below lg the setlist is a strip to swipe through, so the player stays near the top. */}
            <div className="grid gap-4 px-safe-4 pt-4 pb-safe-4 lg:grid-cols-[280px_1fr]">
                <aside
                    ref={strip}
                    className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-thin lg:sticky lg:top-20 lg:block lg:h-fit lg:space-y-2 lg:overflow-visible lg:pb-0"
                >
                    <p className="px-1 text-xs font-bold tracking-widest text-muted uppercase max-lg:sr-only">
                        Setlist
                    </p>
                    {items.map((item, index) => (
                        <button
                            key={item.entryId}
                            type="button"
                            onClick={() => go(index)}
                            className={cn(
                                'flex w-56 shrink-0 items-center gap-3 rounded-xl border p-2 text-left transition lg:w-full',
                                index === current
                                    ? 'border-live/50 bg-live/10'
                                    : 'border-line bg-panel/70 hover:border-tint/20',
                            )}
                        >
                            <span
                                className={cn(
                                    'w-5 text-center font-mono text-sm',
                                    index === current ? 'text-live' : 'text-dim',
                                )}
                            >
                                {index + 1}
                            </span>
                            <ItemArt item={item} className="size-10 text-xs" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">{titleOf(item)}</span>
                                <span className="block truncate text-xs text-muted">
                                    {item.kind === 'click'
                                        ? `Click · ${item.click.bpm} BPM · ${item.click.timeSignature} · ${clickLengthLabel(item.click)}`
                                        : `${keyName(item.song.key, item.semitones) ?? '—'} · ${tempoName(item.song.bpm, item.tempo)}`}
                                </span>
                            </span>
                        </button>
                    ))}
                    {items.length === 0 ? (
                        <p className="p-2 text-sm text-muted">This setlist has nothing in it yet.</p>
                    ) : null}
                </aside>

                <main className="min-w-0">
                    {entry ? (
                        <>
                            <div className="mb-4 flex flex-wrap items-center gap-4">
                                <ItemArt item={entry} className="size-16 text-xl" />
                                <div className="min-w-0 flex-1 basis-48">
                                    <p className="text-xs font-bold tracking-widest text-live uppercase">
                                        Now · {current + 1} of {items.length}
                                        {entry.kind === 'click' ? ' · click track' : ''}
                                    </p>
                                    <h1 className="line-clamp-2 font-display text-2xl leading-tight font-bold break-words sm:text-3xl">
                                        {titleOf(entry)}
                                    </h1>
                                </div>
                                {upNext ? (
                                    <button
                                        type="button"
                                        onClick={() => go(current + 1, true)}
                                        className="flex items-center gap-3 rounded-2xl border border-line bg-panel/80 py-2 pr-3 pl-2 text-left hover:border-tint/20 max-sm:w-full"
                                    >
                                        <ItemArt item={upNext} className="size-10 text-xs" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-[11px] font-bold text-muted uppercase">
                                                Up next
                                            </span>
                                            <span className="block text-sm font-semibold">{titleOf(upNext)}</span>
                                        </span>
                                        <ChevronRight className="size-5 text-muted" />
                                    </button>
                                ) : null}
                            </div>
                            {entry.kind === 'click' ? (
                                <ClickPlayer
                                    key={clickKey(entry.click, entry.entryId)}
                                    click={entry.click}
                                    entryId={entry.entryId}
                                    autoplay={startNext}
                                    onEnded={onEnded}
                                    aside={entry.click.notes ? <Notes text={entry.click.notes} /> : null}
                                />
                            ) : (
                                <Player
                                    key={`${entry.song.id}-${current}`}
                                    song={entry.song}
                                    tracks={entry.tracks}
                                    keys={entry.keys}
                                    versions={entry.versions}
                                    semitones={entry.semitones}
                                    tempo={entry.tempo}
                                    reloadOnly={['items']}
                                    chart={entry.chart}
                                    covered={setlist.covered}
                                    entryId={entry.entryId}
                                    autoplay={startNext}
                                    onEnded={onEnded}
                                    aside={entry.notes ? <Notes text={entry.notes} /> : null}
                                />
                            )}
                        </>
                    ) : null}
                </main>
            </div>
        </div>
    );
}

function titleOf(item: Item) {
    return item.kind === 'click' ? item.click.title : item.song.title;
}

function ItemArt({ item, className }: { item: Item; className?: string }) {
    if (item.kind === 'click') return <ClickArt className={className} />;
    return <SongArt title={item.song.title} color={item.song.color} className={className} />;
}

function Notes({ text }: { text: string }) {
    return (
        <div className="rounded-2xl border border-line bg-panel/80 p-4 xl:w-80">
            <h3 className="mb-1 font-display font-semibold">Notes</h3>
            <p className="text-sm whitespace-pre-line text-muted">{text}</p>
        </div>
    );
}
