import { Download, FileArchive, LoaderCircle, Music } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { postForFile, saveFile } from '@/lib/http';

interface Props {
    songId: number;
    /** Whether the stems have loaded, so the mix can be rendered. */
    ready: boolean;
    /** What makes the current mix different, like "No drums, Key G", or '' for the full band. */
    label: string;
    /** The key and tempo the player is in, as a name ("Key G · 120 BPM"), when not as recorded. */
    version: string | null;
    semitones: number;
    tempo: number;
    canManage: boolean;
    render: () => Promise<Blob>;
}

type Busy = null | 'rendering' | 'uploading' | 'encoding';

/** Downloads of the song: the current mix as one audio file, or the stems as a zip. */
export function ExportMenu({ songId, ready, label, version, semitones, tempo, canManage, render }: Props) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState<Busy>(null);
    const [progress, setProgress] = useState(0);
    const box = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent) => {
            if (!box.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);

    const mixdown = async () => {
        setOpen(false);
        setBusy('rendering');
        try {
            const wav = await render();
            const form = new FormData();
            form.append('mix', wav, 'mix.wav');
            if (label) form.append('label', label);
            setBusy('uploading');
            setProgress(0);
            const reply = await postForFile(`/songs/${songId}/mixdowns`, form, (percent) => {
                setProgress(percent);
                if (percent >= 100) setBusy('encoding');
            });
            if (!reply.ok || !reply.blob) {
                toast.error(reply.error ?? 'The mixdown failed.');
                return;
            }
            saveFile(reply.blob, reply.name ?? 'Mixdown.m4a');
            toast.success('Mixdown saved to your downloads.');
        } catch {
            toast.error('This browser could not render the mix.');
        } finally {
            setBusy(null);
        }
    };

    const stemsUrl = (versioned: boolean) =>
        versioned ? `/songs/${songId}/export?semitones=${semitones}&tempo=${tempo}` : `/songs/${songId}/export`;

    return (
        <div ref={box} className="relative">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                disabled={busy !== null}
                className="flex h-10 items-center gap-2 rounded-xl bg-tint/5 px-3 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-70"
                title="Download this song"
            >
                {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
                {busy === 'rendering'
                    ? 'Mixing…'
                    : busy === 'uploading'
                      ? `Uploading ${Math.round(progress)}%`
                      : busy === 'encoding'
                        ? 'Encoding…'
                        : 'Export'}
            </button>

            {open ? (
                <div className="absolute top-12 right-0 z-30 w-80 rounded-2xl border border-line bg-panel-2 p-2 shadow-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:z-50 max-sm:max-h-[80dvh] max-sm:w-auto max-sm:overflow-y-auto max-sm:overscroll-contain">
                    <MenuItem
                        icon={<Music className="size-4" />}
                        title="Mixdown of this mix"
                        hint={`${label || 'Full band'} · one M4A file to rehearse with`}
                        disabled={!ready}
                        onClick={() => void mixdown()}
                    />
                    {canManage ? (
                        <>
                            <MenuItem
                                href={stemsUrl(false)}
                                icon={<FileArchive className="size-4" />}
                                title="Stems as a zip"
                                hint="As recorded, with markers and mix. Import songs reads it back."
                                onClick={() => setOpen(false)}
                            />
                            {version ? (
                                <MenuItem
                                    href={stemsUrl(true)}
                                    icon={<FileArchive className="size-4" />}
                                    title={`Stems in ${version}`}
                                    hint="The prepared key and tempo, ready for another library."
                                    onClick={() => setOpen(false)}
                                />
                            ) : null}
                        </>
                    ) : null}
                    {!ready ? (
                        <p className="px-3 py-2 text-xs text-dim">The mixdown is ready once the stems load.</p>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

function MenuItem({
    icon,
    title,
    hint,
    href,
    disabled,
    onClick,
}: {
    icon: ReactNode;
    title: string;
    hint: string;
    href?: string;
    disabled?: boolean;
    onClick?: () => void;
}) {
    const className =
        'flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-tint/5 disabled:opacity-40';
    const content = (
        <>
            <span className="mt-0.5 text-primary-2">{icon}</span>
            <span className="min-w-0">
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-muted">{hint}</span>
            </span>
        </>
    );
    return href ? (
        <a href={href} download onClick={onClick} className={className}>
            {content}
        </a>
    ) : (
        <button type="button" onClick={onClick} disabled={disabled} className={className}>
            {content}
        </button>
    );
}
