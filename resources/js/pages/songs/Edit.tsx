import { Link, router } from '@inertiajs/react';
import { ArrowLeft, Check, CloudUpload, LoaderCircle, Play, Trash, TriangleAlert } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { confirmDialog, deleteVisit } from '@/components/confirm-dialog';
import { DeleteSongButton } from '@/components/delete-song-button';
import { SongForm } from '@/components/song-form';
import { Button, Card, Input, Select } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { cn, formatBytes } from '@/lib/utils';
import type { SongSummary, Track } from '@/types';

interface Props {
    song: SongSummary;
    notes: string | null;
    tracks: Track[];
    instruments: string[];
    colors: string[];
    /** Whether the user's role deletes songs, or this is their own version. */
    canDelete: boolean;
}

interface Upload {
    id: string;
    file: File;
    progress: number;
    status: 'waiting' | 'uploading' | 'done' | 'failed';
    error?: string;
}

export default function SongEdit({ song, notes, tracks, instruments, colors, canDelete }: Props) {
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [dragging, setDragging] = useState(false);
    const busy = useRef(false);
    const queue = useRef<Upload[]>([]);
    const inputRef = useRef<HTMLInputElement>(null);

    const patch = (id: string, change: Partial<Upload>) =>
        setUploads((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));

    const next = () => {
        const upload = queue.current.shift();
        if (!upload) {
            busy.current = false;
            return;
        }
        busy.current = true;
        patch(upload.id, { status: 'uploading' });
        router.post(
            `/songs/${song.id}/tracks`,
            { file: upload.file },
            {
                forceFormData: true,
                preserveScroll: true,
                preserveState: true,
                onProgress: (event) => patch(upload.id, { progress: event?.percentage ?? 0 }),
                onSuccess: () => patch(upload.id, { status: 'done', progress: 100 }),
                onError: (errors) => patch(upload.id, { status: 'failed', error: Object.values(errors)[0] }),
                onFinish: next,
            },
        );
    };

    const add = (files: FileList | null) => {
        if (!files) return;
        const added = Array.from(files)
            .filter((file) => file.type.startsWith('audio/') || /\.(wav|mp3|m4a|aac|ogg|flac|aiff?)$/i.test(file.name))
            .map((file) => ({
                id: `${file.name}-${file.size}-${Math.random()}`,
                file,
                progress: 0,
                status: 'waiting' as const,
            }));
        setUploads((list) => [...list, ...added]);
        queue.current.push(...added);
        if (!busy.current) next();
    };

    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        add(event.dataTransfer.files);
    };

    return (
        <AppLayout title={`Edit ${song.title}`}>
            <Link
                href={`/songs/${song.id}`}
                className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text pointer-coarse:mb-1 pointer-coarse:min-h-11"
            >
                <ArrowLeft className="size-4" /> Back to player
            </Link>
            <PageHeader
                title={song.title}
                subtitle="Song details and multitrack stems"
                actions={
                    <>
                        <Link href={`/songs/${song.id}`}>
                            <Button>
                                <Play className="size-4 fill-current" /> Open player
                            </Button>
                        </Link>
                        {canDelete ? <DeleteSongButton song={song} /> : null}
                    </>
                }
            />

            <div className="grid gap-6 lg:grid-cols-[1fr_1.5fr]">
                <Card className="h-fit p-5">
                    <h2 className="mb-4 font-display text-lg font-semibold">Details</h2>
                    <SongForm
                        initial={{
                            title: song.title,
                            artist: song.artist ?? '',
                            song_key: song.key ?? '',
                            bpm: song.bpm?.toString() ?? '',
                            time_signature: song.timeSignature,
                            color: song.color,
                            notes: notes ?? '',
                        }}
                        colors={colors}
                        action={`/songs/${song.id}`}
                        method="put"
                        submitLabel="Save details"
                    />
                </Card>

                <div className="space-y-4">
                    <div
                        onDragOver={(event) => {
                            event.preventDefault();
                            setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={onDrop}
                        onClick={() => inputRef.current?.click()}
                        className={cn(
                            'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
                            dragging ? 'border-primary bg-primary/10' : 'border-line bg-panel/60 hover:border-tint/20',
                        )}
                    >
                        <CloudUpload className="mb-3 size-10 text-primary-2" />
                        <p className="font-display text-lg font-semibold">Drop your stems here</p>
                        <p className="mt-1 max-w-md text-sm text-muted">
                            WAV, MP3, M4A, FLAC or OGG, up to 300 MB each. Name files like <b>Drums.wav</b>,{' '}
                            <b>Bass.wav</b>, <b>Click.wav</b>, <b>EG1.wav</b> and the instrument is detected for you.
                        </p>
                        <input
                            ref={inputRef}
                            type="file"
                            accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aif,.aiff"
                            multiple
                            hidden
                            onChange={(event) => add(event.target.files)}
                        />
                    </div>

                    {uploads.length > 0 ? (
                        <Card className="space-y-2 p-4">
                            {uploads.map((upload) => (
                                <div key={upload.id} className="flex items-center gap-3 text-sm">
                                    <span className="w-5">
                                        {upload.status === 'done' ? (
                                            <Check className="size-4 text-live" />
                                        ) : upload.status === 'failed' ? (
                                            <TriangleAlert className="size-4 text-danger" />
                                        ) : (
                                            <LoaderCircle
                                                className={cn(
                                                    'size-4 text-muted',
                                                    upload.status === 'uploading' && 'animate-spin',
                                                )}
                                            />
                                        )}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{upload.file.name}</span>
                                    {upload.status === 'failed' ? (
                                        <span className="text-xs text-danger">{upload.error ?? 'Failed'}</span>
                                    ) : (
                                        <div className="h-1.5 w-32 overflow-hidden rounded-full bg-tint/5">
                                            <div
                                                className="h-full bg-primary transition-all"
                                                style={{ width: `${upload.progress}%` }}
                                            />
                                        </div>
                                    )}
                                    <span className="w-16 text-right text-xs text-dim">
                                        {formatBytes(upload.file.size)}
                                    </span>
                                </div>
                            ))}
                        </Card>
                    ) : null}

                    <Card className="p-4">
                        <h2 className="mb-3 px-1 font-display text-lg font-semibold">
                            Stems <span className="text-sm font-normal text-muted">({tracks.length})</span>
                        </h2>
                        {tracks.length === 0 ? (
                            <p className="px-1 text-sm text-muted">
                                No stems yet. Upload the song's multitrack files above.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {tracks.map((track) => (
                                    <StemRow key={track.id} songId={song.id} track={track} instruments={instruments} />
                                ))}
                            </div>
                        )}
                    </Card>
                </div>
            </div>
        </AppLayout>
    );
}

function StemRow({ songId, track, instruments }: { songId: number; track: Track; instruments: string[] }) {
    const [name, setName] = useState(track.name);
    const [kind, setKind] = useState(track.instrument);
    const dirty = name !== track.name || kind !== track.instrument;
    const info = instrument(kind);

    const save = () =>
        router.put(
            `/songs/${songId}/tracks/${track.id}`,
            { name, instrument: kind, volume: track.volume, pan: track.pan },
            { preserveScroll: true, preserveState: true },
        );

    return (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2 p-2">
            <span
                className="flex size-10 shrink-0 items-center justify-center rounded-lg"
                style={{ background: `${info.color}22` }}
            >
                <InstrumentIcon name={kind} className="size-5" />
            </span>
            <Input
                className="min-w-0 flex-1 basis-40 py-2"
                value={name}
                onChange={(event) => setName(event.target.value)}
            />
            <Select
                className="w-auto min-w-40 grow py-2 sm:grow-0"
                value={kind}
                onChange={(event) => setKind(event.target.value)}
            >
                {instruments.map((key) => (
                    <option key={key} value={key}>
                        {instrument(key).label}
                    </option>
                ))}
            </Select>
            <span className="w-16 text-right text-xs text-dim">{formatBytes(track.size)}</span>
            <Button size="sm" onClick={save} disabled={!dirty}>
                Save
            </Button>
            <button
                type="button"
                className="rounded-lg p-2 text-muted hover:bg-danger/15 hover:text-danger"
                onClick={() =>
                    void confirmDialog({
                        title: `Remove the ${track.name} stem?`,
                        message: 'Its audio is deleted from the song for the whole team. This can’t be undone.',
                        confirmLabel: 'Remove stem',
                        busyLabel: 'Removing…',
                        action: () => deleteVisit(`/songs/${songId}/tracks/${track.id}`),
                    })
                }
                aria-label={`Remove ${track.name}`}
            >
                <Trash className="size-4" />
            </button>
        </div>
    );
}
