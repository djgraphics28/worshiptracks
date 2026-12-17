import { router } from '@inertiajs/react';
import { AudioLines, LoaderCircle, Scissors } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Field, Input, Modal } from '@/components/ui';
import { post } from '@/lib/http';

const AUDIO = '.mp3,.m4a,.aac,.wav,.flac,.ogg,.aif,.aiff,audio/*';
const MAX_BYTES = 300 * 1024 * 1024;

/** Said on a server without Demucs, like Laravel Cloud, the same as the server's refusal. */
export const SPLIT_ON_THE_MAC =
    'Splitting runs on the church Mac. Split the song there, then back up and import it here.';

interface Preview {
    details: { title: string; artist: string | null; key: string | null; bpm: number | null };
}

/**
 * Adds a song from one finished recording, split into stems on the server. A server without Demucs
 * says where to split instead, before anything is uploaded.
 */
export function SongSplit({ open, splitsHere, onClose }: { open: boolean; splitsHere: boolean; onClose: () => void }) {
    const [recording, setRecording] = useState<File | null>(null);
    const [title, setTitle] = useState('');
    const [artist, setArtist] = useState('');
    const [songKey, setSongKey] = useState('');
    const [bpm, setBpm] = useState('');
    const [addClick, setAddClick] = useState(true);
    const [progress, setProgress] = useState<number | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);

    const close = () => {
        if (progress !== null) return;
        setRecording(null);
        setProblem(null);
        onClose();
    };

    const choose = async (file: File | undefined) => {
        if (!file) return;
        if (file.size > MAX_BYTES) {
            setProblem('That recording is over 300 MB. Use an MP3, M4A or a shorter WAV.');
            return;
        }
        setProblem(null);
        setRecording(file);
        // Names like “Way Maker - Sinach (E) 68bpm” fill in the details, as for imports.
        const name = file.name.replace(/\.[^.]+$/, '');
        setTitle(name);
        const reply = await post<Preview[]>('/song-import-previews', {
            sources: [{ name, files: [], zip: false }],
        });
        const details = reply.data?.[0]?.details;
        if (details) {
            setTitle(details.title);
            setArtist(details.artist ?? '');
            setSongKey(details.key ?? '');
            setBpm(details.bpm?.toString() ?? '');
        }
    };

    const split = async () => {
        if (!recording) return;
        const form = new FormData();
        form.append('recording', recording);
        form.append('title', title.trim());
        if (artist.trim()) form.append('artist', artist.trim());
        if (songKey.trim()) form.append('key', songKey.trim());
        if (bpm) form.append('bpm', bpm);
        if (addClick) form.append('add_click', '1');
        setProblem(null);
        setProgress(0);
        const reply = await post<{ id: number }>('/song-splits', form, setProgress);
        setProgress(null);
        if (!reply.ok || !reply.data) {
            setProblem(reply.error);
            return;
        }
        setRecording(null);
        onClose();
        router.visit(`/songs/${reply.data.id}`);
    };

    if (!splitsHere) {
        return (
            <Modal open={open} onClose={onClose} title="Split a song into stems">
                <div className="space-y-4">
                    <p className="text-sm text-muted">{SPLIT_ON_THE_MAC}</p>
                    <div className="flex justify-end">
                        <Button onClick={onClose}>OK</Button>
                    </div>
                </div>
            </Modal>
        );
    }

    return (
        <Modal open={open} onClose={close} title="Split a song into stems">
            <div className="space-y-4">
                <p className="text-sm text-muted">
                    Upload a finished recording you have the rights to use, like a song you bought or your own
                    recording. The server separates drums, bass, guitar, keys and vocals in about two minutes.
                </p>
                <button
                    type="button"
                    onClick={() => input.current?.click()}
                    disabled={progress !== null}
                    className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-line p-4 text-left transition hover:border-primary/60 hover:bg-primary/5 disabled:opacity-50"
                >
                    <AudioLines className="size-7 shrink-0 text-primary-2" />
                    <span className="min-w-0">
                        <span className="block truncate font-display font-semibold">
                            {recording ? recording.name : 'Choose a recording'}
                        </span>
                        <span className="block text-xs text-muted">
                            {recording
                                ? `${(recording.size / 1024 / 1024).toFixed(1)} MB · click to choose another`
                                : 'MP3, M4A, WAV, FLAC or OGG, up to 300 MB'}
                        </span>
                    </span>
                </button>
                <input
                    ref={input}
                    type="file"
                    accept={AUDIO}
                    hidden
                    onChange={(event) => {
                        void choose(event.target.files?.[0]);
                        event.target.value = '';
                    }}
                />

                {recording ? (
                    <>
                        <Field label="Title">
                            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
                        </Field>
                        <Field label="Artist">
                            <Input
                                value={artist}
                                placeholder="Unknown"
                                onChange={(event) => setArtist(event.target.value)}
                            />
                        </Field>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Key">
                                <Input
                                    value={songKey}
                                    placeholder="—"
                                    onChange={(event) => setSongKey(event.target.value)}
                                />
                            </Field>
                            <Field label="BPM" hint="Helps the click land on the beat">
                                <Input
                                    value={bpm}
                                    inputMode="numeric"
                                    placeholder="Find it"
                                    onChange={(event) => setBpm(event.target.value.replace(/\D/g, ''))}
                                />
                            </Field>
                        </div>
                        <label className="flex items-start gap-3 rounded-xl border border-line bg-stage/40 p-3 text-sm">
                            <input
                                type="checkbox"
                                checked={addClick}
                                onChange={(event) => setAddClick(event.target.checked)}
                                className="mt-0.5 size-4 accent-[var(--color-primary)]"
                            />
                            <span>
                                <span className="font-semibold">Add a click track</span>
                                <span className="block text-xs text-muted">
                                    Made from the drums’ beat. Skipped if the song doesn’t keep a steady tempo.
                                </span>
                            </span>
                        </label>
                    </>
                ) : null}

                {problem ? <p className="text-sm text-danger">{problem}</p> : null}

                <div className="flex justify-end gap-2">
                    <Button tone="ghost" onClick={close} disabled={progress !== null}>
                        Cancel
                    </Button>
                    <Button onClick={() => void split()} disabled={!recording || !title.trim() || progress !== null}>
                        {progress !== null ? (
                            <>
                                <LoaderCircle className="size-4 animate-spin" />
                                {progress < 100 ? `Uploading ${Math.round(progress)}%` : 'Starting…'}
                            </>
                        ) : (
                            <>
                                <Scissors className="size-4" /> Split into stems
                            </>
                        )}
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
