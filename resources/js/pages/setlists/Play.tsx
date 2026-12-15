import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, ChevronRight, Maximize, Minimize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Player } from '@/components/player/player';
import { SongArt } from '@/components/song-art';
import { EqualizerMark } from '@/components/ui';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { keyName, tempoName } from '@/lib/keys';
import { cn, formatDate } from '@/lib/utils';
import type { KeyVersions, SongKey, SongSummary, Track } from '@/types';

interface Props {
    setlist: { id: number; title: string; serviceOn: string; covered: string[] };
    songs: {
        song: SongSummary;
        tracks: Track[];
        notes: string | null;
        semitones: number;
        tempo: number;
        keys: SongKey[];
        versions: KeyVersions;
    }[];
}

/** Service mode: a full-screen, distraction-free player for the media team on Sunday. */
export default function SetlistPlay({ setlist, songs }: Props) {
    const [current, setCurrent] = useState(0);
    const [autoAdvance, setAutoAdvance] = useState(false);
    const [startNext, setStartNext] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const entry = songs[current];
    const upNext = songs[current + 1];

    useEffect(() => {
        const onChange = () => setFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    const go = (index: number, play = false) => {
        setStartNext(play);
        setCurrent(index);
    };

    return (
        <div className="min-h-dvh">
            <Head title={`Service · ${setlist.title}`} />
            <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-stage/90 px-4 py-3 backdrop-blur">
                <Link
                    href={`/setlists/${setlist.id}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-white/5 hover:text-text"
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
                    <label className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-semibold">
                        <input
                            type="checkbox"
                            checked={autoAdvance}
                            onChange={(event) => setAutoAdvance(event.target.checked)}
                            className="accent-[#22c55e]"
                        />
                        Auto-play next song
                    </label>
                    <button
                        type="button"
                        onClick={() =>
                            document.fullscreenElement
                                ? document.exitFullscreen()
                                : document.documentElement.requestFullscreen()
                        }
                        className="rounded-lg bg-white/5 p-2 text-muted hover:text-text"
                        title="Full screen"
                    >
                        {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
                    </button>
                </div>
            </header>

            <div className="grid gap-4 p-4 lg:grid-cols-[280px_1fr]">
                <aside className="space-y-2 lg:sticky lg:top-20 lg:h-fit">
                    <p className="px-1 text-xs font-bold tracking-widest text-muted uppercase">Setlist</p>
                    {songs.map((item, index) => (
                        <button
                            key={`${item.song.id}-${index}`}
                            type="button"
                            onClick={() => go(index)}
                            className={cn(
                                'flex w-full items-center gap-3 rounded-xl border p-2 text-left transition',
                                index === current
                                    ? 'border-live/50 bg-live/10'
                                    : 'border-line bg-panel/70 hover:border-white/20',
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
                            <SongArt title={item.song.title} color={item.song.color} className="size-10 text-xs" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">{item.song.title}</span>
                                <span className="block text-xs text-muted">
                                    {keyName(item.song.key, item.semitones) ?? '—'} ·{' '}
                                    {tempoName(item.song.bpm, item.tempo)}
                                </span>
                            </span>
                        </button>
                    ))}
                    {songs.length === 0 ? (
                        <p className="p-2 text-sm text-muted">This setlist has no songs yet.</p>
                    ) : null}
                </aside>

                <main className="min-w-0">
                    {entry ? (
                        <>
                            <div className="mb-4 flex flex-wrap items-center gap-4">
                                <SongArt
                                    title={entry.song.title}
                                    color={entry.song.color}
                                    className="size-16 text-xl"
                                />
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold tracking-widest text-live uppercase">
                                        Now · song {current + 1} of {songs.length}
                                    </p>
                                    <h1 className="truncate font-display text-3xl font-bold">{entry.song.title}</h1>
                                </div>
                                {upNext ? (
                                    <button
                                        type="button"
                                        onClick={() => go(current + 1, true)}
                                        className="flex items-center gap-3 rounded-2xl border border-line bg-panel/80 py-2 pr-3 pl-2 text-left hover:border-white/20"
                                    >
                                        <SongArt
                                            title={upNext.song.title}
                                            color={upNext.song.color}
                                            className="size-10 text-xs"
                                        />
                                        <span>
                                            <span className="block text-[11px] font-bold text-muted uppercase">
                                                Up next
                                            </span>
                                            <span className="block text-sm font-semibold">{upNext.song.title}</span>
                                        </span>
                                        <ChevronRight className="size-5 text-muted" />
                                    </button>
                                ) : null}
                            </div>
                            <Player
                                key={`${entry.song.id}-${current}`}
                                song={entry.song}
                                tracks={entry.tracks}
                                keys={entry.keys}
                                versions={entry.versions}
                                semitones={entry.semitones}
                                tempo={entry.tempo}
                                reloadOnly={['songs']}
                                covered={setlist.covered}
                                autoplay={startNext}
                                onEnded={() => {
                                    if (autoAdvance && upNext) go(current + 1, true);
                                }}
                                aside={
                                    entry.notes ? (
                                        <div className="rounded-2xl border border-line bg-panel/80 p-4 xl:w-80">
                                            <h3 className="mb-1 font-display font-semibold">Notes</h3>
                                            <p className="text-sm whitespace-pre-line text-muted">{entry.notes}</p>
                                        </div>
                                    ) : null
                                }
                            />
                        </>
                    ) : null}
                </main>
            </div>
        </div>
    );
}
