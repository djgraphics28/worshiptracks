import { router } from '@inertiajs/react';
import { AlertTriangle, Check, FileArchive, FolderOpen, LoaderCircle, Upload } from 'lucide-react';
import { useRef, useState, type InputHTMLAttributes } from 'react';
import { confirmDialog } from '@/components/confirm-dialog';
import { Badge, Button, Input, Modal } from '@/components/ui';
import { post } from '@/lib/http';
import { cn } from '@/lib/utils';

const AUDIO = /\.(wav|mp3|m4a|ogg|flac|aiff?)$/i;
const ZIP = /\.zip$/i;
/** Songs imported side by side, and a song's stems uploaded side by side. */
const SONGS_AT_ONCE = 2;
const STEMS_AT_ONCE = 3;
const MAX_ZIP_BYTES = 3000 * 1024 * 1024;

/** A song found among the chosen files: a zip, or a folder's files by their path inside it. */
interface Source {
    name: string;
    zip?: File;
    files?: Map<string, File>;
}

interface Preview {
    name: string;
    details: { title: string; artist: string | null; key: string | null; bpm: number | null };
    duplicate: boolean;
    /** A folder's stems in upload order; null for a zip, which is read on the server. */
    stems: { name: string; file: string }[] | null;
}

interface Row {
    source: Source;
    preview: Preview;
    include: boolean;
    title: string;
    artist: string;
    songKey: string;
    bpm: string;
    status: 'waiting' | 'uploading' | 'unpacking' | 'done' | 'failed';
    progress: number;
    error?: string;
}

type Phase = 'choose' | 'reading' | 'review' | 'importing' | 'finished';

/** Imports many songs at once from downloaded multitrack zips or song folders. */
export function SongImport({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [phase, setPhase] = useState<Phase>('choose');
    const [rows, setRows] = useState<Row[]>([]);
    const [problem, setProblem] = useState<string | null>(null);
    const zipInput = useRef<HTMLInputElement>(null);
    const folderInput = useRef<HTMLInputElement>(null);

    const patch = (index: number, change: Partial<Row>) =>
        setRows((list) => list.map((row, at) => (at === index ? { ...row, ...change } : row)));

    const reset = () => {
        setPhase('choose');
        setRows([]);
        setProblem(null);
    };

    const leave = () => {
        if (phase === 'finished' || phase === 'importing') router.reload({ only: ['songs'] });
        reset();
        onClose();
    };
    const close = () => {
        if (phase !== 'importing') return leave();
        void confirmDialog({
            title: 'Stop importing?',
            message: 'Songs already imported stay in the library. The rest won’t be imported.',
            confirmLabel: 'Stop importing',
            cancelLabel: 'Keep importing',
            tone: 'warning',
        }).then((stop) => {
            if (stop) leave();
        });
    };

    const read = async (sources: Source[]) => {
        if (sources.length === 0) {
            setProblem('No song folders or zip files were found there.');
            return;
        }
        setProblem(null);
        setPhase('reading');
        const reply = await post<Preview[]>('/song-import-previews', {
            sources: sources.map((source) => ({
                name: source.name,
                files: source.files ? [...source.files.keys()] : [],
                zip: Boolean(source.zip),
            })),
        });
        if (!reply.ok || !reply.data) {
            setProblem(reply.error);
            setPhase('choose');
            return;
        }
        setRows(
            reply.data.map((preview, index) => {
                const source = sources[index];
                const hasStems = source.zip ? true : (preview.stems?.length ?? 0) > 0;
                return {
                    source,
                    preview,
                    include: hasStems && !preview.duplicate,
                    title: preview.details.title,
                    artist: preview.details.artist ?? '',
                    songKey: preview.details.key ?? '',
                    bpm: preview.details.bpm?.toString() ?? '',
                    status: 'waiting',
                    progress: 0,
                };
            }),
        );
        setPhase('review');
    };

    const importAll = async () => {
        setPhase('importing');
        const chosen = rows.flatMap((row, index) => (row.include ? [{ row, index }] : []));
        await inParallel(
            chosen.map(({ row, index }) => async () => {
                patch(index, { status: 'uploading', progress: 0 });
                const error = await importRow(row, (change) => patch(index, change));
                patch(index, error ? { status: 'failed', error } : { status: 'done', progress: 100 });
            }),
            SONGS_AT_ONCE,
        );
        setPhase('finished');
        router.reload({ only: ['songs'] });
    };

    const chosen = rows.filter((row) => row.include);
    const imported = rows.filter((row) => row.status === 'done').length;
    const failed = rows.filter((row) => row.status === 'failed').length;
    const editable = phase === 'review';

    return (
        <Modal open={open} onClose={close} title="Import songs" wide>
            {phase === 'choose' || phase === 'reading' ? (
                <div className="space-y-4">
                    <p className="text-sm text-muted">
                        Choose the multitrack <b className="text-text">.zip</b> files you downloaded, or a folder with
                        one folder or zip per song. Names like “Way Maker - Sinach (E) 68bpm” fill in the artist, key
                        and tempo. You can check everything before importing.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <ChoiceButton
                            icon={<FileArchive className="size-7" />}
                            title="Choose zip files"
                            hint="One zip per song"
                            disabled={phase === 'reading'}
                            onClick={() => zipInput.current?.click()}
                        />
                        <ChoiceButton
                            icon={<FolderOpen className="size-7" />}
                            title="Choose a folder"
                            hint="Song folders or zips inside"
                            disabled={phase === 'reading'}
                            onClick={() => folderInput.current?.click()}
                        />
                    </div>
                    {phase === 'reading' ? (
                        <p className="flex items-center gap-2 text-sm text-muted">
                            <LoaderCircle className="size-4 animate-spin" /> Reading the song names…
                        </p>
                    ) : null}
                    {problem ? <p className="text-sm text-danger">{problem}</p> : null}
                    <input
                        ref={zipInput}
                        type="file"
                        accept=".zip,application/zip"
                        multiple
                        hidden
                        onChange={(event) => {
                            void read(sourcesFromZips(Array.from(event.target.files ?? [])));
                            event.target.value = '';
                        }}
                    />
                    <input
                        ref={folderInput}
                        type="file"
                        hidden
                        {...({ webkitdirectory: '', directory: '' } as InputHTMLAttributes<HTMLInputElement>)}
                        onChange={(event) => {
                            void read(sourcesFromFolder(Array.from(event.target.files ?? [])));
                            event.target.value = '';
                        }}
                    />
                </div>
            ) : (
                <div className="space-y-4">
                    <p className="text-sm text-muted">
                        {phase === 'review'
                            ? `Found ${rows.length} ${rows.length === 1 ? 'song' : 'songs'}. Fix any names, untick songs to skip, then import.`
                            : phase === 'importing'
                              ? 'Importing… keep this window open until it finishes.'
                              : `Imported ${imported} ${imported === 1 ? 'song' : 'songs'}${failed ? `, ${failed} failed` : ''}. Add section markers from each song's page.`}
                    </p>
                    <div className="max-h-[55dvh] overflow-auto rounded-xl border border-line scrollbar-thin">
                        <table className="w-full min-w-[640px] table-fixed text-sm">
                            <thead className="sticky top-0 bg-panel-2 text-left text-xs text-muted">
                                <tr>
                                    <th className="w-8 p-2" />
                                    <th className="p-2">Title</th>
                                    <th className="w-[27%] p-2">Artist</th>
                                    <th className="w-16 p-2">Key</th>
                                    <th className="w-16 p-2">BPM</th>
                                    <th className="w-32 p-2">Stems</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row, index) => (
                                    <tr
                                        key={index}
                                        className={cn('border-t border-line', !row.include && 'opacity-45')}
                                    >
                                        <td className="p-2 align-top">
                                            <input
                                                type="checkbox"
                                                checked={row.include}
                                                disabled={!editable || (!row.source.zip && !row.preview.stems?.length)}
                                                onChange={(event) => patch(index, { include: event.target.checked })}
                                                aria-label={`Import ${row.title}`}
                                                className="mt-2.5 size-4 accent-[var(--color-primary)]"
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={row.title}
                                                disabled={!editable}
                                                onChange={(event) => patch(index, { title: event.target.value })}
                                                className="h-9 py-1"
                                                aria-label="Title"
                                            />
                                            <p className="mt-1 truncate text-[11px] text-dim" title={row.source.name}>
                                                {row.source.zip ? '🗜 ' : '📁 '}
                                                {row.source.name}
                                            </p>
                                            {row.preview.duplicate ? (
                                                <Badge color="#fbbf24" className="mt-1">
                                                    Already in the library
                                                </Badge>
                                            ) : null}
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={row.artist}
                                                disabled={!editable}
                                                onChange={(event) => patch(index, { artist: event.target.value })}
                                                className="h-9 py-1"
                                                aria-label="Artist"
                                                placeholder="Unknown"
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={row.songKey}
                                                disabled={!editable}
                                                onChange={(event) => patch(index, { songKey: event.target.value })}
                                                className="h-9 py-1"
                                                aria-label="Key"
                                                placeholder="—"
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={row.bpm}
                                                inputMode="numeric"
                                                disabled={!editable}
                                                onChange={(event) =>
                                                    patch(index, { bpm: event.target.value.replace(/\D/g, '') })
                                                }
                                                className="h-9 py-1"
                                                aria-label="BPM"
                                                placeholder="—"
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <RowStatus row={row} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                        {phase === 'review' ? (
                            <>
                                <Button tone="ghost" onClick={reset}>
                                    Choose again
                                </Button>
                                <Button onClick={() => void importAll()} disabled={chosen.length === 0}>
                                    <Upload className="size-4" /> Import {chosen.length}{' '}
                                    {chosen.length === 1 ? 'song' : 'songs'}
                                </Button>
                            </>
                        ) : phase === 'finished' ? (
                            <Button onClick={close}>Done</Button>
                        ) : (
                            <Button disabled>
                                <LoaderCircle className="size-4 animate-spin" /> Importing…
                            </Button>
                        )}
                    </div>
                </div>
            )}
        </Modal>
    );
}

function ChoiceButton({
    icon,
    title,
    hint,
    disabled,
    onClick,
}: {
    icon: React.ReactNode;
    title: string;
    hint: string;
    disabled: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line p-6 text-center transition hover:border-primary/60 hover:bg-primary/5 disabled:opacity-50"
        >
            <span className="text-primary-2">{icon}</span>
            <span className="font-display font-semibold">{title}</span>
            <span className="text-xs text-muted">{hint}</span>
        </button>
    );
}

function RowStatus({ row }: { row: Row }) {
    const count = row.source.zip ? null : (row.preview.stems?.length ?? 0);
    if (row.status === 'done') {
        return (
            <span className="flex items-center gap-1 pt-2 text-xs font-semibold text-live">
                <Check className="size-4" /> Imported
            </span>
        );
    }
    if (row.status === 'failed') {
        return (
            <span className="flex items-start gap-1 pt-2 text-xs text-danger">
                <AlertTriangle className="mt-px size-3.5 shrink-0" /> {row.error}
            </span>
        );
    }
    if (row.status === 'uploading' || row.status === 'unpacking') {
        return (
            <div className="pt-2">
                <div className="h-1.5 overflow-hidden rounded-full bg-tint/10">
                    <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${row.progress}%` }}
                    />
                </div>
                <p className="mt-1 text-[11px] text-muted">
                    {row.status === 'unpacking' ? 'Unpacking stems…' : `Uploading ${Math.round(row.progress)}%`}
                </p>
            </div>
        );
    }
    return (
        <p className="pt-2 text-xs text-muted" title={row.preview.stems?.map((stem) => stem.name).join(', ')}>
            {count === null
                ? 'Read from the zip'
                : count === 0
                  ? 'No audio files'
                  : `${count} ${count === 1 ? 'stem' : 'stems'}`}
        </p>
    );
}

/** Uploads one song; returns why it failed, or null. */
async function importRow(row: Row, update: (change: Partial<Row>) => void): Promise<string | null> {
    const form = new FormData();
    form.append('title', row.title.trim());
    form.append('artist', row.artist.trim());
    form.append('key', row.songKey.trim());
    if (row.bpm) form.append('bpm', row.bpm);

    if (row.source.zip) {
        if (row.source.zip.size > MAX_ZIP_BYTES) return 'The zip is over 3 GB. Unzip it and choose the folder instead.';
        form.append('zip', row.source.zip);
        const reply = await post<{ id: number }>('/song-imports', form, (percent) =>
            update(percent >= 100 ? { status: 'unpacking', progress: 100 } : { progress: percent }),
        );
        return reply.ok ? null : reply.error;
    }

    const created = await post<{ id: number }>('/song-imports', form);
    if (!created.ok || !created.data) return created.error;
    const song = created.data.id;
    const files = (row.preview.stems ?? []).flatMap((stem) => row.source.files?.get(stem.file) ?? []);
    const total = files.reduce((sum, file) => sum + file.size, 0) || 1;
    const sent = files.map(() => 0);
    const report = () => update({ progress: (sent.reduce((sum, bytes) => sum + bytes, 0) / total) * 100 });
    let failure: string | null = null;
    await inParallel(
        files.map((file, position) => async () => {
            if (failure) return;
            const stem = new FormData();
            stem.append('file', file);
            stem.append('position', String(position));
            const reply = await post(`/songs/${song}/tracks`, stem, (percent) => {
                sent[position] = (file.size * percent) / 100;
                report();
            });
            if (!reply.ok) failure ??= `${file.name}: ${reply.error}`;
        }),
        STEMS_AT_ONCE,
    );
    return failure;
}

/** Runs `tasks` with at most `limit` going at once, each starting as soon as another finishes. */
async function inParallel(tasks: (() => Promise<void>)[], limit: number) {
    let next = 0;
    const worker = async () => {
        while (next < tasks.length) await tasks[next++]();
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}

function withoutZip(name: string) {
    return name.replace(ZIP, '');
}

function sourcesFromZips(files: File[]): Source[] {
    return files.filter((file) => ZIP.test(file.name)).map((zip) => ({ name: withoutZip(zip.name), zip }));
}

/**
 * Groups a chosen folder's files into songs, like the import command: each subfolder or zip is a
 * song; a folder holding only audio files is one song itself.
 */
function sourcesFromFolder(files: File[]): Source[] {
    const folders = new Map<string, Map<string, File>>();
    const zips: Source[] = [];
    const loose = new Map<string, File>();
    let root = '';

    for (const file of files) {
        const parts = file.webkitRelativePath.split('/');
        root = parts[0];
        if (parts.length === 2) {
            if (ZIP.test(parts[1])) zips.push({ name: withoutZip(parts[1]), zip: file });
            else loose.set(parts[1], file);
            continue;
        }
        const folder = folders.get(parts[1]) ?? new Map<string, File>();
        folder.set(parts.slice(2).join('/'), file);
        folders.set(parts[1], folder);
    }

    const songs: Source[] = [...folders]
        .filter(([name]) => !name.startsWith('.') && name !== '__MACOSX')
        .filter(([, inside]) => [...inside.keys()].some((path) => AUDIO.test(path)))
        .map(([name, inside]) => ({ name, files: inside }));
    const sources = [...songs, ...zips].sort((a, b) => a.name.localeCompare(b.name));
    if (sources.length === 0 && [...loose.keys()].some((path) => AUDIO.test(path))) {
        return [{ name: root, files: loose }];
    }
    return sources;
}
