import { Link, router } from '@inertiajs/react';
import { FolderInput, ListMusic, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SongArt } from '@/components/song-art';
import { SongForm } from '@/components/song-form';
import { SongImport } from '@/components/song-import';
import { Badge, Button, EmptyState, Input, Modal } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { InstrumentIcon } from '@/lib/instruments';
import type { SongSummary } from '@/types';

interface Props {
    songs: SongSummary[];
    search: string | null;
    colors: string[];
    canManage: boolean;
}

export default function SongsIndex({ songs, search, colors, canManage }: Props) {
    const [query, setQuery] = useState(search ?? '');
    const [creating, setCreating] = useState(false);
    const [importing, setImporting] = useState(false);

    useEffect(() => {
        if (query === (search ?? '')) return;
        const timer = setTimeout(
            () => router.get('/songs', query ? { q: query } : {}, { preserveState: true, replace: true }),
            250,
        );
        return () => clearTimeout(timer);
    }, [query, search]);

    return (
        <AppLayout title="Song Library">
            <PageHeader
                title="Song Library"
                subtitle="Every song with its multitrack stems. Open one to rehearse or mix."
                actions={
                    canManage ? (
                        <div className="flex gap-2">
                            <Button tone="outline" onClick={() => setImporting(true)}>
                                <FolderInput className="size-4" /> Import songs
                            </Button>
                            <Button onClick={() => setCreating(true)}>
                                <Plus className="size-4" /> New song
                            </Button>
                        </div>
                    ) : null
                }
            />

            <div className="relative mb-6 max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-dim" />
                <Input
                    className="pl-10"
                    placeholder="Search songs or artists…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
            </div>

            {songs.length === 0 ? (
                <EmptyState
                    icon={<ListMusic className="size-10" />}
                    title={search ? 'No songs match your search' : 'No songs yet'}
                >
                    {canManage && !search ? 'Add your first song, then upload its stems.' : null}
                </EmptyState>
            ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {songs.map((song) => (
                        <Link
                            key={song.id}
                            href={`/songs/${song.id}`}
                            className="group rounded-2xl border border-line bg-panel/80 p-3 transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-panel-2"
                        >
                            <SongArt title={song.title} color={song.color} className="aspect-square w-full text-4xl" />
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
                                        {song.trackCount === 0 ? (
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
                    ))}
                </div>
            )}

            {canManage ? <SongImport open={importing} onClose={() => setImporting(false)} /> : null}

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
