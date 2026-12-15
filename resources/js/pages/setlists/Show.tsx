import { Link, router, useForm } from '@inertiajs/react';
import { ArrowDown, ArrowLeft, ArrowUp, Play, Plus, Search, Trash, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { SongArt } from '@/components/song-art';
import { Badge, Button, Card, Field, Input, Textarea } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { instrument, InstrumentIcon, isCue } from '@/lib/instruments';
import { KEY_RANGE, keyName, ORIGINAL_TEMPO, semitoneLabel, tempoName, tempoOptions } from '@/lib/keys';
import { cn, formatDate } from '@/lib/utils';
import type { SongSummary } from '@/types';

interface Props {
    setlist: { id: number; title: string; serviceOn: string; notes: string | null; covered: string[] };
    entries: { id: number; semitones: number; tempo: number }[];
    library: SongSummary[];
    instruments: string[];
    canManage: boolean;
}

export default function SetlistShow({ setlist, entries, library, instruments, canManage }: Props) {
    const [order, setOrder] = useState<number[]>(() => entries.map((entry) => entry.id));
    const [shifts, setShifts] = useState<Record<number, number>>(() =>
        Object.fromEntries(entries.map((entry) => [entry.id, entry.semitones])),
    );
    const [tempos, setTempos] = useState<Record<number, number>>(() =>
        Object.fromEntries(entries.map((entry) => [entry.id, entry.tempo])),
    );
    const tempoOf = (id: number) => tempos[id] ?? ORIGINAL_TEMPO;
    const [search, setSearch] = useState('');
    const form = useForm({
        title: setlist.title,
        service_on: setlist.serviceOn,
        notes: setlist.notes ?? '',
        covered_instruments: setlist.covered,
    });

    const byId = useMemo(() => new Map(library.map((song) => [song.id, song])), [library]);
    const chosen = order.map((id) => byId.get(id)).filter((song): song is SongSummary => !!song);
    const saved = entries.map((entry) => `${entry.id}:${entry.semitones}:${entry.tempo}`).join(',');
    const orderChanged = order.map((id) => `${id}:${shifts[id] ?? 0}:${tempoOf(id)}`).join(',') !== saved;
    const parts = instruments.filter((key) => !isCue(key));
    const available = library.filter(
        (song) => !order.includes(song.id) && song.title.toLowerCase().includes(search.toLowerCase()),
    );

    const toggleCovered = (key: string) => {
        const list = form.data.covered_instruments;
        form.setData('covered_instruments', list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);
    };

    const save = (event?: FormEvent) => {
        event?.preventDefault();
        form.put(`/setlists/${setlist.id}`, { preserveScroll: true });
    };

    const saveOrder = () =>
        router.put(
            `/setlists/${setlist.id}/songs`,
            { songs: order.map((id) => ({ id, semitones: shifts[id] ?? 0, tempo: tempoOf(id) })) },
            { preserveScroll: true },
        );

    const move = (index: number, by: number) =>
        setOrder((list) => {
            const next = [...list];
            const [item] = next.splice(index, 1);
            next.splice(index + by, 0, item);
            return next;
        });

    return (
        <AppLayout title={setlist.title}>
            <Link href="/setlists" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
                <ArrowLeft className="size-4" /> Setlists
            </Link>
            <PageHeader
                title={setlist.title}
                subtitle={formatDate(setlist.serviceOn, {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                })}
                actions={
                    <>
                        <Link href={`/setlists/${setlist.id}/play`}>
                            <Button tone="live" size="lg">
                                <Play className="size-5 fill-current" /> Service mode
                            </Button>
                        </Link>
                        {canManage ? (
                            <Button
                                tone="danger"
                                onClick={() => {
                                    if (confirm(`Delete “${setlist.title}”?`)) router.delete(`/setlists/${setlist.id}`);
                                }}
                            >
                                <Trash className="size-4" />
                            </Button>
                        ) : null}
                    </>
                }
            />

            <Card className="mb-6 p-5">
                <h2 className="font-display text-lg font-semibold">Who's absent this service?</h2>
                <p className="mb-4 text-sm text-muted">
                    Select the parts with no player. In service mode those stems play from the track; everything else
                    stays muted so your live band leads. Click and guide always go to the in-ears.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    {parts.map((key) => {
                        const info = instrument(key);
                        const on = form.data.covered_instruments.includes(key);
                        return (
                            <button
                                key={key}
                                type="button"
                                disabled={!canManage}
                                onClick={() => toggleCovered(key)}
                                className={cn(
                                    'flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition disabled:cursor-default',
                                    on
                                        ? 'border-gold/60 bg-gold/10'
                                        : 'border-line bg-panel-2 enabled:hover:border-white/20',
                                )}
                            >
                                <span
                                    className="flex size-9 items-center justify-center rounded-lg"
                                    style={{ background: `${info.color}22` }}
                                >
                                    <InstrumentIcon name={key} className="size-5" />
                                </span>
                                <span className="min-w-0">
                                    <span className="block truncate text-sm font-semibold">{info.label}</span>
                                    <span
                                        className={cn('text-[11px] font-bold uppercase', on ? 'text-gold' : 'text-dim')}
                                    >
                                        {on ? 'Absent: on track' : 'Playing live'}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
                {canManage ? (
                    <form onSubmit={save} className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
                        <Field label="Service name" error={form.errors.title}>
                            <Input
                                value={form.data.title}
                                onChange={(event) => form.setData('title', event.target.value)}
                            />
                        </Field>
                        <Field label="Date" error={form.errors.service_on}>
                            <Input
                                type="date"
                                value={form.data.service_on}
                                onChange={(event) => form.setData('service_on', event.target.value)}
                            />
                        </Field>
                        <div className="sm:col-span-2">
                            <Field label="Notes for the team" error={form.errors.notes}>
                                <Textarea
                                    value={form.data.notes}
                                    onChange={(event) => form.setData('notes', event.target.value)}
                                />
                            </Field>
                        </div>
                        <div className="flex justify-end sm:col-span-2">
                            <Button type="submit" disabled={form.processing || !form.isDirty}>
                                Save setlist
                            </Button>
                        </div>
                    </form>
                ) : setlist.notes ? (
                    <p className="mt-4 border-t border-line pt-4 text-sm whitespace-pre-line text-muted">
                        {setlist.notes}
                    </p>
                ) : null}
            </Card>

            <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
                <Card className="p-4">
                    <div className="mb-3 flex items-center justify-between px-1">
                        <h2 className="font-display text-lg font-semibold">Song order</h2>
                        {canManage && orderChanged ? (
                            <Button size="sm" onClick={saveOrder}>
                                Save songs, keys &amp; tempos
                            </Button>
                        ) : null}
                    </div>
                    {chosen.length === 0 ? (
                        <p className="px-1 text-sm text-muted">No songs yet. Add them from the library.</p>
                    ) : null}
                    <div className="space-y-2">
                        {chosen.map((song, index) => (
                            <div
                                key={song.id}
                                className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-2"
                            >
                                <span className="w-5 text-right font-mono text-sm text-dim">{index + 1}</span>
                                <SongArt title={song.title} color={song.color} className="size-10 text-xs" />
                                <Link href={`/songs/${song.id}`} className="min-w-0 flex-1">
                                    <p className="truncate font-semibold">{song.title}</p>
                                    <div className="mt-0.5 flex gap-1">
                                        {song.key && !canManage ? (
                                            <Badge color={(shifts[song.id] ?? 0) === 0 ? '#a78bfa' : '#fbbf24'}>
                                                {keyName(song.key, shifts[song.id] ?? 0)}
                                            </Badge>
                                        ) : null}
                                        {!canManage && (song.bpm || tempoOf(song.id) !== ORIGINAL_TEMPO) ? (
                                            <Badge color={tempoOf(song.id) === ORIGINAL_TEMPO ? '#22d3ee' : '#fbbf24'}>
                                                {tempoName(song.bpm, tempoOf(song.id))}
                                            </Badge>
                                        ) : null}
                                        {song.bpm ? <Badge color="#22d3ee">{song.bpm} BPM</Badge> : null}
                                        {song.trackCount === 0 ? <Badge color="#f43f5e">No stems</Badge> : null}
                                    </div>
                                </Link>
                                {canManage ? (
                                    <select
                                        value={shifts[song.id] ?? 0}
                                        onChange={(event) =>
                                            setShifts((current) => ({
                                                ...current,
                                                [song.id]: Number(event.target.value),
                                            }))
                                        }
                                        className={cn(
                                            'h-9 rounded-lg border border-line bg-panel px-2 text-sm font-semibold',
                                            (shifts[song.id] ?? 0) !== 0 && 'border-gold/60 text-gold',
                                        )}
                                        aria-label={`Key for ${song.title}`}
                                        title="The key for this service. A new key is prepared when you save."
                                    >
                                        {[...KEY_RANGE].reverse().map((shift) => (
                                            <option key={shift} value={shift}>
                                                {song.key
                                                    ? `${keyName(song.key, shift)} ${shift === 0 ? '(original)' : `(${semitoneLabel(shift)})`}`
                                                    : keyName(song.key, shift)}
                                            </option>
                                        ))}
                                    </select>
                                ) : null}
                                {canManage ? (
                                    <select
                                        value={tempoOf(song.id)}
                                        onChange={(event) =>
                                            setTempos((current) => ({
                                                ...current,
                                                [song.id]: Number(event.target.value),
                                            }))
                                        }
                                        className={cn(
                                            'h-9 rounded-lg border border-line bg-panel px-2 text-sm font-semibold',
                                            tempoOf(song.id) !== ORIGINAL_TEMPO && 'border-gold/60 text-gold',
                                        )}
                                        aria-label={`Tempo for ${song.title}`}
                                        title="The tempo for this service. A new tempo is prepared when you save."
                                    >
                                        {[...new Set([...tempoOptions(song.bpm), tempoOf(song.id)])]
                                            .sort((a, b) => b - a)
                                            .map((tempo) => (
                                                <option key={tempo} value={tempo}>
                                                    {tempoName(song.bpm, tempo)}
                                                    {tempo === ORIGINAL_TEMPO ? ' (original)' : ''}
                                                </option>
                                            ))}
                                    </select>
                                ) : null}
                                {canManage ? (
                                    <div className="flex">
                                        <IconButton
                                            label="Move up"
                                            disabled={index === 0}
                                            onClick={() => move(index, -1)}
                                        >
                                            <ArrowUp className="size-4" />
                                        </IconButton>
                                        <IconButton
                                            label="Move down"
                                            disabled={index === chosen.length - 1}
                                            onClick={() => move(index, 1)}
                                        >
                                            <ArrowDown className="size-4" />
                                        </IconButton>
                                        <IconButton
                                            label="Remove"
                                            onClick={() => setOrder((list) => list.filter((id) => id !== song.id))}
                                        >
                                            <X className="size-4" />
                                        </IconButton>
                                    </div>
                                ) : null}
                            </div>
                        ))}
                    </div>
                </Card>

                {canManage ? (
                    <Card className="p-4">
                        <h2 className="mb-3 px-1 font-display text-lg font-semibold">Add from library</h2>
                        <div className="relative mb-3">
                            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-dim" />
                            <Input
                                className="py-2 pl-9"
                                placeholder="Search…"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                        </div>
                        <div className="max-h-[420px] space-y-1 overflow-y-auto scrollbar-thin">
                            {available.map((song) => (
                                <button
                                    key={song.id}
                                    type="button"
                                    onClick={() => setOrder((list) => [...list, song.id])}
                                    className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-white/5"
                                >
                                    <SongArt title={song.title} color={song.color} className="size-9 text-xs" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-semibold">{song.title}</span>
                                        <span className="block truncate text-xs text-muted">
                                            {song.key ?? '—'} · {song.trackCount} stems
                                        </span>
                                    </span>
                                    <Plus className="size-4 text-primary-2" />
                                </button>
                            ))}
                            {available.length === 0 ? (
                                <p className="p-2 text-sm text-dim">Nothing else to add.</p>
                            ) : null}
                        </div>
                    </Card>
                ) : null}
            </div>
        </AppLayout>
    );
}

function IconButton({
    label,
    onClick,
    disabled,
    children,
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-text disabled:opacity-30"
        >
            {children}
        </button>
    );
}
