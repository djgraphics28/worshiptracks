import { Link, router } from '@inertiajs/react';
import { AlertTriangle, Check, ChevronDown, Gauge, LoaderCircle, Minus, Music2, Plus, Trash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    FASTEST_TEMPO,
    KEY_RANGE,
    keyName,
    ORIGINAL_TEMPO,
    semitoneLabel,
    shiftInWords,
    SLOWEST_TEMPO,
    stepTempo,
    tempoName,
    transposeKey,
} from '@/lib/keys';
import { confirmDialog, deleteVisit } from '@/components/confirm-dialog';
import { cn } from '@/lib/utils';
import type { SongKey } from '@/types';

interface Props {
    songId: number;
    songKey: string | null;
    /** The recorded BPM. */
    bpm: number | null;
    semitones: number;
    /** Thousandths of the recorded tempo. */
    tempo: number;
    keys: SongKey[];
    canManage: boolean;
    /** The page props to refresh while a version is being prepared. */
    reloadOnly: string[];
    onChange: (semitones: number, tempo: number) => void;
}

/** Shows the key and tempo the band plays in, and switches to (or prepares) another version. */
export function KeyPicker({ songId, songKey, bpm, semitones, tempo, keys, canManage, reloadOnly, onChange }: Props) {
    const [open, setOpen] = useState(false);
    const [draftTempo, setDraftTempo] = useState(tempo);
    const box = useRef<HTMLDivElement>(null);
    const byShift = new Map(keys.filter((key) => key.tempo === draftTempo).map((key) => [key.semitones, key]));
    const preparing = keys.some((key) => key.status === 'preparing');
    const otherTempos = [...new Set(keys.map((key) => key.tempo))]
        .filter((value) => value !== draftTempo && value !== ORIGINAL_TEMPO)
        .sort((a, b) => a - b);
    const changed = semitones !== 0 || tempo !== ORIGINAL_TEMPO;
    const known = transposeKey(songKey, 0) !== null;

    useEffect(() => {
        if (!preparing) return;
        const timer = window.setInterval(() => router.reload({ only: reloadOnly }), 4000);
        return () => window.clearInterval(timer);
    }, [preparing, reloadOnly]);

    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => {
            if (!box.current?.contains(event.target as Node)) setOpen(false);
        };
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [open]);

    const prepare = (shift: number) =>
        router.post(
            `/songs/${songId}/keys`,
            { semitones: shift, tempo: draftTempo },
            { preserveScroll: true, preserveState: true, only: reloadOnly },
        );

    const remove = (key: SongKey) =>
        void confirmDialog({
            title: `Remove the prepared ${keyName(songKey, key.semitones)} at ${tempoName(bpm, key.tempo)}?`,
            message:
                'The stems made for this key and tempo are deleted for everyone. You can prepare it again any time.',
            confirmLabel: 'Remove key',
            busyLabel: 'Removing…',
            action: () => deleteVisit(`/songs/${songId}/keys/${key.id}`, { preserveState: true, only: reloadOnly }),
        });

    return (
        <div ref={box} className="relative">
            <button
                type="button"
                onClick={() => {
                    setDraftTempo(tempo);
                    setOpen((value) => !value);
                }}
                className={cn(
                    'flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition',
                    changed ? 'bg-gold text-on-accent' : 'bg-primary/15 text-primary-2 hover:bg-primary/25',
                )}
                title="Change the key or tempo"
            >
                <Music2 className="size-4" />
                {known ? `Key ${keyName(songKey, semitones)}` : keyName(songKey, semitones)}
                {known && semitones !== 0 ? (
                    <span className="font-mono text-xs opacity-70">{semitoneLabel(semitones)}</span>
                ) : null}
                {bpm || tempo !== ORIGINAL_TEMPO ? (
                    <>
                        <span className="opacity-40">·</span>
                        <Gauge className="size-4" />
                        {tempoName(bpm, tempo)}
                    </>
                ) : null}
                {preparing ? <LoaderCircle className="size-3.5 animate-spin" /> : <ChevronDown className="size-3.5" />}
            </button>

            {open ? (
                <div className="absolute top-12 left-0 z-30 w-80 rounded-2xl border border-line bg-panel-2 p-2 shadow-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-auto max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:z-50 max-sm:max-h-[80dvh] max-sm:w-auto max-sm:overflow-y-auto max-sm:overscroll-contain">
                    <div className="mb-2 rounded-xl bg-tint/5 p-2">
                        <div className="flex items-center gap-2">
                            <Gauge className="size-4 text-muted" />
                            <span className="text-xs font-semibold text-muted">Tempo</span>
                            <div className="ml-auto flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setDraftTempo((value) => stepTempo(bpm, value, -1))}
                                    disabled={draftTempo <= SLOWEST_TEMPO}
                                    className="rounded-md bg-tint/5 p-1.5 hover:bg-tint/10 disabled:opacity-30"
                                    aria-label="Slower"
                                    title="Slower"
                                >
                                    <Minus className="size-3.5" />
                                </button>
                                <span
                                    className={cn(
                                        'w-20 text-center font-mono text-sm font-bold',
                                        draftTempo !== ORIGINAL_TEMPO && 'text-gold',
                                    )}
                                >
                                    {tempoName(bpm, draftTempo)}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setDraftTempo((value) => stepTempo(bpm, value, 1))}
                                    disabled={draftTempo >= FASTEST_TEMPO}
                                    className="rounded-md bg-tint/5 p-1.5 hover:bg-tint/10 disabled:opacity-30"
                                    aria-label="Faster"
                                    title="Faster"
                                >
                                    <Plus className="size-3.5" />
                                </button>
                            </div>
                        </div>
                        {draftTempo !== ORIGINAL_TEMPO || otherTempos.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-1">
                                {[ORIGINAL_TEMPO, ...otherTempos]
                                    .filter((value) => value !== draftTempo)
                                    .map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => setDraftTempo(value)}
                                            className="rounded-md bg-tint/5 px-2 py-0.5 text-[11px] font-semibold text-muted hover:bg-tint/10 hover:text-text"
                                        >
                                            {value === ORIGINAL_TEMPO
                                                ? `Original ${tempoName(bpm, value)}`
                                                : tempoName(bpm, value)}
                                        </button>
                                    ))}
                            </div>
                        ) : null}
                    </div>
                    <p className="px-2 pb-2 text-xs text-muted">
                        {draftTempo === ORIGINAL_TEMPO
                            ? 'Same tempo, new key. Click and guide stay as they are.'
                            : 'Every stem, click included, plays at this tempo.'}
                        {canManage ? ' A new version takes about a minute to prepare.' : ''}
                    </p>
                    {!known ? (
                        <p className="mx-2 mb-2 rounded-lg bg-gold/10 px-2 py-1.5 text-xs text-gold">
                            This song has no key saved, so keys are shown in semitones.
                            {canManage ? (
                                <>
                                    {' '}
                                    <Link href={`/songs/${songId}/edit`} className="font-semibold underline">
                                        Add its key
                                    </Link>{' '}
                                    to see key names.
                                </>
                            ) : null}
                        </p>
                    ) : null}
                    <div className="max-h-80 space-y-0.5 overflow-y-auto scrollbar-thin">
                        {[...KEY_RANGE].reverse().map((shift) => {
                            const prepared = byShift.get(shift);
                            const status = shift === 0 && draftTempo === ORIGINAL_TEMPO ? 'ready' : prepared?.status;
                            const current = shift === semitones && draftTempo === tempo;
                            return (
                                <div
                                    key={shift}
                                    className={cn(
                                        'flex items-center gap-2 rounded-lg px-2 py-1.5',
                                        current ? 'bg-primary/20' : 'hover:bg-tint/5',
                                    )}
                                >
                                    <button
                                        type="button"
                                        disabled={status !== 'ready'}
                                        onClick={() => {
                                            onChange(shift, draftTempo);
                                            setOpen(false);
                                        }}
                                        className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
                                    >
                                        <span
                                            className={cn(
                                                'min-w-12 font-display font-bold whitespace-nowrap',
                                                status !== 'ready' && 'text-dim',
                                            )}
                                        >
                                            {known
                                                ? transposeKey(songKey, shift)
                                                : shift === 0
                                                  ? 'Original'
                                                  : semitoneLabel(shift)}
                                        </span>
                                        <span className="truncate text-xs text-muted">
                                            {known && shift !== 0 ? semitoneLabel(shift) : shiftInWords(shift)}
                                        </span>
                                        {current ? <Check className="size-4 text-primary-2" /> : null}
                                    </button>
                                    <KeyStatus
                                        status={status}
                                        error={prepared?.error ?? null}
                                        canManage={canManage}
                                        onPrepare={() => prepare(shift)}
                                        onRemove={prepared && !current ? () => remove(prepared) : undefined}
                                    />
                                </div>
                            );
                        })}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function KeyStatus({
    status,
    error,
    canManage,
    onPrepare,
    onRemove,
}: {
    status: SongKey['status'] | undefined;
    error: string | null;
    canManage: boolean;
    onPrepare: () => void;
    onRemove?: () => void;
}) {
    if (status === 'preparing') {
        return (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-gold">
                <LoaderCircle className="size-3.5 animate-spin" /> Preparing
            </span>
        );
    }
    if (status === 'ready') {
        return canManage && onRemove ? (
            <button
                type="button"
                onClick={onRemove}
                className="rounded p-1 text-dim hover:bg-tint/5 hover:text-danger"
                title="Remove this key"
                aria-label="Remove this key"
            >
                <Trash className="size-3.5" />
            </button>
        ) : null;
    }
    return (
        <span className="flex items-center gap-1">
            {status === 'failed' ? (
                <span title={error ?? 'Preparing failed'}>
                    <AlertTriangle className="size-3.5 text-danger" />
                </span>
            ) : null}
            {canManage ? (
                <button
                    type="button"
                    onClick={onPrepare}
                    className="flex items-center gap-1 rounded-md bg-tint/5 px-2 py-1 text-[11px] font-semibold text-muted hover:bg-tint/10 hover:text-text"
                >
                    <Plus className="size-3" /> {status === 'failed' ? 'Retry' : 'Prepare'}
                </button>
            ) : (
                <span className="text-[11px] text-dim">Not prepared</span>
            )}
        </span>
    );
}
