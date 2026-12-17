import { Link, router, useForm } from '@inertiajs/react';
import { Copy, LoaderCircle, Mic, Music, Search } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { KEYS } from '@/components/song-form';
import { SongArt } from '@/components/song-art';
import { Button, Card, Field, Input, Select } from '@/components/ui';
import AppLayout from '@/layouts/app-layout';
import { InstrumentIcon } from '@/lib/instruments';
import type { SongSummary } from '@/types';

interface LibrarySong {
    id: number;
    title: string;
    artist: string | null;
    versionName: string | null;
}

interface Props {
    mine: SongSummary[];
    library: LibrarySong[];
}

/** The studio: the songs you are recording, a new song from scratch, or your version of one. */
export default function StudioIndex({ mine, library }: Props) {
    return (
        <AppLayout title="Studio">
            <div className="mb-6 flex items-center gap-3">
                <div className="flex size-11 items-center justify-center rounded-xl bg-danger/15 text-danger">
                    <Mic className="size-5" />
                </div>
                <div>
                    <h1 className="font-display text-3xl font-bold tracking-tight">Studio</h1>
                    <p className="text-muted">Record your own parts and make your own versions of songs.</p>
                </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                <NewSong />
                <MakeVersion library={library} />
            </div>

            <h2 className="mt-8 mb-3 font-display text-lg font-semibold">Your songs</h2>
            {mine.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted">
                    Songs you start here, and your versions of library songs, show up here.
                </p>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {mine.map((song) => (
                        <Link
                            key={song.id}
                            href={`/studio/${song.id}`}
                            className="group flex items-center gap-3 rounded-2xl border border-line bg-panel/80 p-3 transition hover:border-tint/20"
                        >
                            <SongArt title={song.title} color={song.color} className="size-14 text-base" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold">{song.title}</p>
                                <p className="truncate text-xs text-gold">{song.versionName}</p>
                                <div className="mt-1.5 flex gap-1">
                                    {Array.from(new Set(song.instruments))
                                        .slice(0, 7)
                                        .map((key) => (
                                            <span
                                                key={key}
                                                className="flex size-6 items-center justify-center rounded-md bg-tint/5"
                                            >
                                                <InstrumentIcon name={key} className="size-3" />
                                            </span>
                                        ))}
                                </div>
                            </div>
                            <Mic className="size-4 text-dim transition group-hover:text-danger" />
                        </Link>
                    ))}
                </div>
            )}
        </AppLayout>
    );
}

function NewSong() {
    const form = useForm({ title: '', artist: '', key: '', bpm: '72', time_signature: '4/4', minutes: '5' });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/studio/songs');
    };

    return (
        <Card className="p-5">
            <h2 className="mb-1 flex items-center gap-2 font-display text-lg font-semibold">
                <Music className="size-4 text-primary-2" /> Start a new song
            </h2>
            <p className="mb-4 text-sm text-muted">
                Starts with a click at your tempo. Then record each part to it, one track at a time or several at once.
            </p>
            <form onSubmit={submit} className="space-y-3">
                <Field label="Title" error={form.errors.title}>
                    <Input
                        required
                        value={form.data.title}
                        onChange={(event) => form.setData('title', event.target.value)}
                        placeholder="Our new song"
                    />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Artist" error={form.errors.artist}>
                        <Input
                            value={form.data.artist}
                            onChange={(event) => form.setData('artist', event.target.value)}
                            placeholder="Optional"
                        />
                    </Field>
                    <Field label="Key" error={form.errors.key}>
                        <Select value={form.data.key} onChange={(event) => form.setData('key', event.target.value)}>
                            <option value="">Not set</option>
                            {KEYS.map((key) => (
                                <option key={key} value={key}>
                                    {key}
                                </option>
                            ))}
                        </Select>
                    </Field>
                </div>
                <div className="grid grid-cols-3 gap-3">
                    <Field label="BPM" error={form.errors.bpm}>
                        <Input
                            type="number"
                            min={30}
                            max={300}
                            required
                            value={form.data.bpm}
                            onChange={(event) => form.setData('bpm', event.target.value)}
                        />
                    </Field>
                    <Field label="Time" error={form.errors.time_signature}>
                        <Select
                            value={form.data.time_signature}
                            onChange={(event) => form.setData('time_signature', event.target.value)}
                        >
                            {['4/4', '3/4', '6/8', '2/4', '12/8'].map((value) => (
                                <option key={value} value={value}>
                                    {value}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Minutes" error={form.errors.minutes}>
                        <Input
                            type="number"
                            min={1}
                            max={20}
                            required
                            value={form.data.minutes}
                            onChange={(event) => form.setData('minutes', event.target.value)}
                        />
                    </Field>
                </div>
                <Button type="submit" disabled={form.processing}>
                    {form.processing ? <LoaderCircle className="size-4 animate-spin" /> : <Mic className="size-4" />}{' '}
                    Start recording
                </Button>
            </form>
        </Card>
    );
}

function MakeVersion({ library }: { library: LibrarySong[] }) {
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState<number | null>(null);
    const matches = useMemo(() => {
        const term = query.trim().toLowerCase();
        return library
            .filter(
                (song) => !term || song.title.toLowerCase().includes(term) || song.artist?.toLowerCase().includes(term),
            )
            .slice(0, 8);
    }, [library, query]);

    return (
        <Card className="p-5">
            <h2 className="mb-1 flex items-center gap-2 font-display text-lg font-semibold">
                <Copy className="size-4 text-gold" /> Make your version of a song
            </h2>
            <p className="mb-4 text-sm text-muted">
                Copies a library song with all its stems into your own version, to record your parts over. The original
                stays as it is.
            </p>
            <div className="relative mb-3">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-dim" />
                <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search the library"
                    className="pl-9"
                />
            </div>
            <ul className="space-y-1">
                {matches.map((song) => (
                    <li key={song.id}>
                        <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => {
                                setBusy(song.id);
                                router.post(`/songs/${song.id}/versions`, {}, { onFinish: () => setBusy(null) });
                            }}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-tint/5 disabled:opacity-60"
                        >
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">
                                    {song.title}
                                    {song.versionName ? (
                                        <span className="ml-2 text-xs font-medium text-gold">{song.versionName}</span>
                                    ) : null}
                                </span>
                                <span className="block truncate text-xs text-muted">
                                    {song.artist ?? 'Unknown artist'}
                                </span>
                            </span>
                            {busy === song.id ? (
                                <LoaderCircle className="size-4 animate-spin text-muted" />
                            ) : (
                                <span className="text-xs font-semibold text-primary-2">Make my version</span>
                            )}
                        </button>
                    </li>
                ))}
                {matches.length === 0 ? <li className="px-3 py-2 text-sm text-dim">No songs match.</li> : null}
            </ul>
        </Card>
    );
}
