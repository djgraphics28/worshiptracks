import { Link, router } from '@inertiajs/react';
import { Archive, FolderInput, LayoutGrid, List, ListMusic, LoaderCircle, Plus, Scissors, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DeleteSongIcon } from '@/components/delete-song-button';
import { SongArt } from '@/components/song-art';
import { SongForm } from '@/components/song-form';
import { SongImport } from '@/components/song-import';
import { SongSplit } from '@/components/song-split';
import { SongTable } from '@/components/song-table';
import { Badge, Button, EmptyState, Input, Modal } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { InstrumentIcon } from '@/lib/instruments';
import { cn } from '@/lib/utils';
import type { SongSummary } from '@/types';

type View = 'grid' | 'table';
const VIEW_KEY = 'worshiptracks.libraryView';

interface Props {
    songs: SongSummary[];
    search: string | null;
    colors: string[];
    canManage: boolean;
    /** Whether this server can split songs: only the church Mac has Demucs. */
    splitsHere: boolean;
    /** The songs this user may delete: all of them if their role deletes songs, else their own. */
    deletable: number[];
}

export default function SongsIndex({ songs, search, colors, canManage, splitsHere, deletable }: Props) {
    const [query, setQuery] = useState(search ?? '');
    const [creating, setCreating] = useState(false);
    const [importing, setImporting] = useState(false);
    const [splitting, setSplitting] = useState(false);
    const [view, setView] = useState<View>(() =>
        typeof window !== 'undefined' && window.localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid',
    );
    const chooseView = (next: View) => {
        setView(next);
        window.localStorage.setItem(VIEW_KEY, next);
    };
    const anySplitting = songs.some((song) => song.split?.status === 'splitting');

    useEffect(() => {
        if (query === (search ?? '')) return;
        const timer = setTimeout(
            () => router.get('/songs', query ? { q: query } : {}, { preserveState: true, replace: true }),
            250,
        );
        return () => clearTimeout(timer);
    }, [query, search]);

    useEffect(() => {
        if (!anySplitting) return;
        const timer = setInterval(() => router.reload({ only: ['songs'] }), 5000);
        return () => clearInterval(timer);
    }, [anySplitting]);

    return (
        <AppLayout title="Song Library">
            <PageHeader
                title="Song Library"
                subtitle="Every song with its multitrack stems. Open one to rehearse or mix."
                actions={
                    canManage ? (
                        <>
                            <Button tone="outline" onClick={() => setImporting(true)}>
                                <FolderInput className="size-4" /> Import songs
                            </Button>
                            <Button tone="outline" onClick={() => setSplitting(true)}>
                                <Scissors className="size-4" /> Split a song
                            </Button>
                            <a
                                href="/library-export"
                                download
                                title="Every song with its stems, markers and mix, in one zip"
                            >
                                <Button tone="outline">
                                    <Archive className="size-4" /> Back up library
                                </Button>
                            </a>
                            <Button onClick={() => setCreating(true)}>
                                <Plus className="size-4" /> New song
                            </Button>
                        </>
                    ) : null
                }
            />

            <div className="mb-6 flex items-center gap-3">
                <div className="relative max-w-md flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-dim" />
                    <Input
                        className="pl-10"
                        placeholder="Search songs or artists…"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <div className="ml-auto flex rounded-xl bg-tint/5 p-1" role="group" aria-label="Library view">
                    {(
                        [
                            { value: 'grid', label: 'Grid', icon: LayoutGrid },
                            { value: 'table', label: 'Table', icon: List },
                        ] as const
                    ).map((option) => (
                        <button
                            key={option.value}
                            type="button"
                            onClick={() => chooseView(option.value)}
                            aria-pressed={view === option.value}
                            title={`${option.label} view`}
                            className={cn(
                                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                                view === option.value ? 'bg-primary text-white' : 'text-muted hover:text-text',
                            )}
                        >
                            <option.icon className="size-3.5" /> {option.label}
                        </button>
                    ))}
                </div>
            </div>

            {songs.length === 0 ? (
                <EmptyState
                    icon={<ListMusic className="size-10" />}
                    title={search ? 'No songs match your search' : 'No songs yet'}
                >
                    {canManage && !search ? 'Add your first song, then upload its stems.' : null}
                </EmptyState>
            ) : view === 'table' ? (
                <SongTable songs={songs} deletable={deletable} />
            ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {songs.map((song) => (
                        <div key={song.id} className="group relative">
                            <Link
                                href={`/songs/${song.id}`}
                                className="block rounded-2xl border border-line bg-panel/80 p-3 transition group-hover:-translate-y-0.5 hover:border-tint/20 hover:bg-panel-2"
                            >
                                <SongArt
                                    title={song.title}
                                    color={song.color}
                                    className="aspect-square w-full text-4xl"
                                />
                                <div className="mt-3 px-1">
                                    <p className="truncate font-display font-semibold">{song.title}</p>
                                    <p className="truncate text-sm text-muted">{song.artist ?? 'Unknown artist'}</p>
                                    <div className="mt-3 flex items-center justify-between gap-2">
                                        <div className="flex -space-x-1">
                                            {Array.from(new Set(song.instruments))
                                                .slice(0, 6)
                                                .map((key) => (
                                                    <span
                                                        key={key}
                                                        className="flex size-7 items-center justify-center rounded-full border-2 border-panel bg-panel-3"
                                                    >
                                                        <InstrumentIcon name={key} className="size-3.5" />
                                                    </span>
                                                ))}
                                            {song.split?.status === 'splitting' ? (
                                                <span className="flex items-center gap-1 text-xs font-semibold text-gold">
                                                    <LoaderCircle className="size-3.5 animate-spin" /> Splitting…
                                                </span>
                                            ) : song.split?.status === 'failed' ? (
                                                <span className="text-xs font-semibold text-danger">Split failed</span>
                                            ) : song.trackCount === 0 ? (
                                                <span className="text-xs text-dim">No stems yet</span>
                                            ) : null}
                                        </div>
                                        <div className="flex gap-1">
                                            {song.key ? <Badge color="#a78bfa">{song.key}</Badge> : null}
                                            {song.bpm ? <Badge color="#22d3ee">{song.bpm}</Badge> : null}
                                        </div>
                                    </div>
                                </div>
                            </Link>
                            {deletable.includes(song.id) ? (
                                <DeleteSongIcon
                                    song={song}
                                    className="absolute top-5 right-5 bg-black/55 text-white/85 backdrop-blur transition group-hover:-translate-y-0.5 focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                                />
                            ) : null}
                        </div>
                    ))}
                </div>
            )}

            {canManage ? <SongImport open={importing} onClose={() => setImporting(false)} /> : null}
            {canManage ? (
                <SongSplit open={splitting} splitsHere={splitsHere} onClose={() => setSplitting(false)} />
            ) : null}

            <Modal open={creating} onClose={() => setCreating(false)} title="New song">
                <SongForm
                    initial={{
                        title: '',
                        artist: '',
                        song_key: '',
                        bpm: '',
                        time_signature: '4/4',
                        color: 'violet',
                        notes: '',
                    }}
                    colors={colors}
                    action="/songs"
                    method="post"
                    submitLabel="Create & upload stems"
                />
            </Modal>
        </AppLayout>
    );
}
