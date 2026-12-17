import { Link, router, useForm } from '@inertiajs/react';
import {
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    FileArchive,
    Metronome,
    Play,
    Plus,
    Printer,
    Search,
    SlidersHorizontal,
    Trash,
    X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ClickArt } from '@/components/click/click-art';
import { ClickEditor } from '@/components/click/click-editor';
import { confirmDialog, deleteVisit } from '@/components/confirm-dialog';
import { SongArt } from '@/components/song-art';
import { Badge, Button, Card, Field, Input, Textarea } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { CLICK_SOUNDS, clickLength, clickLengthLabel, newClick, normalizeClick, type ClickTrack } from '@/lib/click';
import { instrument, InstrumentIcon, isCue } from '@/lib/instruments';
import { KEY_RANGE, keyName, ORIGINAL_TEMPO, semitoneLabel, tempoName, tempoOptions } from '@/lib/keys';
import { cn, formatDate, formatTime } from '@/lib/utils';
import type { SongSummary } from '@/types';

/** A song in the key and tempo chosen for the service, or a click track on its own. */
type Entry = { id: number; semitones: number; tempo: number } | { click: ClickTrack };

type Item =
    | { key: string; kind: 'song'; id: number; semitones: number; tempo: number }
    | { key: string; kind: 'click'; click: ClickTrack };

interface Props {
    setlist: { id: number; title: string; serviceOn: string; notes: string | null; covered: string[] };
    entries: Entry[];
    library: SongSummary[];
    instruments: string[];
    canManage: boolean;
}

let made = 0;
const newKey = () => `click-${++made}`;

function itemsOf(entries: Entry[]): Item[] {
    return entries.map((entry) =>
        'click' in entry
            ? { key: newKey(), kind: 'click', click: normalizeClick(entry.click) }
            : { key: `song-${entry.id}`, kind: 'song', ...entry },
    );
}

/** The running order as the server takes it. */
function payloadOf(items: Item[]) {
    return items.map((item) =>
        item.kind === 'click'
            ? { click: item.click, semitones: 0, tempo: ORIGINAL_TEMPO }
            : { id: item.id, semitones: item.semitones, tempo: item.tempo },
    );
}

export default function SetlistShow({ setlist, entries, library, instruments, canManage }: Props) {
    const [items, setItems] = useState(() => itemsOf(entries));
    const [editing, setEditing] = useState<{ key: string | null; click: ClickTrack } | null>(null);
    const [saving, setSaving] = useState(false);
    const [search, setSearch] = useState('');
    const form = useForm({
        title: setlist.title,
        service_on: setlist.serviceOn,
        notes: setlist.notes ?? '',
        covered_instruments: setlist.covered,
    });

    const byId = useMemo(() => new Map(library.map((song) => [song.id, song])), [library]);
    const shown = items.filter((item) => item.kind === 'click' || byId.has(item.id));
    const saved = useMemo(() => JSON.stringify(payloadOf(itemsOf(entries))), [entries]);
    const orderChanged = JSON.stringify(payloadOf(items)) !== saved;
    const parts = instruments.filter((key) => !isCue(key));
    const inOrder = new Set(items.flatMap((item) => (item.kind === 'song' ? [item.id] : [])));
    const available = library.filter(
        (song) => !inOrder.has(song.id) && song.title.toLowerCase().includes(search.toLowerCase()),
    );

    const toggleCovered = (key: string) => {
        const list = form.data.covered_instruments;
        form.setData('covered_instruments', list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);
    };

    const save = (event?: FormEvent) => {
        event?.preventDefault();
        form.put(`/setlists/${setlist.id}`, { preserveScroll: true });
    };

    const saveOrder = (list = items) =>
        router.put(
            `/setlists/${setlist.id}/songs`,
            { songs: payloadOf(list) },
            {
                preserveScroll: true,
                onStart: () => setSaving(true),
                onFinish: () => setSaving(false),
                onError: (errors) =>
                    toast.error(Object.values(errors)[0] ?? 'The running order could not be saved. Try again.'),
            },
        );

    const move = (index: number, by: number) =>
        setItems((list) => {
            const next = [...list];
            const [item] = next.splice(index, 1);
            next.splice(index + by, 0, item);
            return next;
        });

    const change = (key: string, values: { semitones?: number; tempo?: number }) =>
        setItems((list) =>
            list.map((item) => (item.key === key && item.kind === 'song' ? { ...item, ...values } : item)),
        );

    const remove = (key: string) => setItems((list) => list.filter((item) => item.key !== key));

    /** A click track added or changed is saved straight away, with the rest of the running order. */
    const saveClick = (click: ClickTrack) => {
        const next: Item[] = editing?.key
            ? items.map((item) => (item.key === editing.key && item.kind === 'click' ? { ...item, click } : item))
            : [...items, { key: newKey(), kind: 'click', click }];
        setItems(next);
        setEditing(null);
        saveOrder(next);
    };

    return (
        <AppLayout title={setlist.title}>
            <Link
                href="/setlists"
                className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text pointer-coarse:mb-1 pointer-coarse:min-h-11"
            >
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
                        <Link href={`/setlists/${setlist.id}/print`}>
                            <Button tone="outline" size="lg">
                                <Printer className="size-4" /> Print
                            </Button>
                        </Link>
                        {canManage ? (
                            <a
                                href={`/setlists/${setlist.id}/export`}
                                download
                                title="Every song's stems in the key and tempo chosen here, with the running order"
                            >
                                <Button tone="outline" size="lg">
                                    <FileArchive className="size-4" /> Export
                                </Button>
                            </a>
                        ) : null}
                        {canManage ? (
                            <Button
                                tone="danger"
                                onClick={() =>
                                    void confirmDialog({
                                        title: `Delete “${setlist.title}”?`,
                                        message:
                                            'The setlist and its running order are deleted. Its songs stay in the library.',
                                        confirmLabel: 'Delete setlist',
                                        busyLabel: 'Deleting…',
                                        action: () => deleteVisit(`/setlists/${setlist.id}`, { preserveScroll: false }),
                                    })
                                }
                                aria-label="Delete setlist"
                                title="Delete setlist"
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
                                        : 'border-line bg-panel-2 enabled:hover:border-tint/20',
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

            <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
                <Card className="p-4">
                    <div className="mb-3 flex items-center justify-between gap-3 px-1">
                        <h2 className="font-display text-lg font-semibold">Running order</h2>
                        {canManage && orderChanged ? (
                            <Button size="sm" onClick={() => saveOrder()} disabled={saving}>
                                {saving ? 'Saving…' : 'Save running order'}
                            </Button>
                        ) : null}
                    </div>
                    {shown.length === 0 ? (
                        <p className="px-1 pb-2 text-sm text-muted">
                            Nothing here yet. Add songs from the library, or a click track on its own.
                        </p>
                    ) : null}
                    <div className="space-y-2">
                        {shown.map((item, index) => {
                            const moves = canManage ? (
                                <div className="flex">
                                    <IconButton label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                                        <ArrowUp className="size-4" />
                                    </IconButton>
                                    <IconButton
                                        label="Move down"
                                        disabled={index === shown.length - 1}
                                        onClick={() => move(index, 1)}
                                    >
                                        <ArrowDown className="size-4" />
                                    </IconButton>
                                    <IconButton label="Remove" onClick={() => remove(item.key)}>
                                        <X className="size-4" />
                                    </IconButton>
                                </div>
                            ) : null;
                            if (item.kind === 'click') {
                                return (
                                    <ClickRow
                                        key={item.key}
                                        number={index + 1}
                                        click={item.click}
                                        onEdit={
                                            canManage ? () => setEditing({ key: item.key, click: item.click }) : null
                                        }
                                    >
                                        {moves}
                                    </ClickRow>
                                );
                            }
                            const song = byId.get(item.id)!;
                            return (
                                <div
                                    key={item.key}
                                    className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-xl border border-line bg-panel-2 p-2"
                                >
                                    <span className="w-5 text-right font-mono text-sm text-dim">{index + 1}</span>
                                    <SongArt title={song.title} color={song.color} className="size-10 text-xs" />
                                    <Link href={`/songs/${song.id}`} className="min-w-0 flex-1 basis-40">
                                        <p className="truncate font-semibold">{song.title}</p>
                                        <div className="mt-0.5 flex gap-1">
                                            {song.key && !canManage ? (
                                                <Badge color={item.semitones === 0 ? '#a78bfa' : '#fbbf24'}>
                                                    {keyName(song.key, item.semitones)}
                                                </Badge>
                                            ) : null}
                                            {!canManage && (song.bpm || item.tempo !== ORIGINAL_TEMPO) ? (
                                                <Badge color={item.tempo === ORIGINAL_TEMPO ? '#22d3ee' : '#fbbf24'}>
                                                    {tempoName(song.bpm, item.tempo)}
                                                </Badge>
                                            ) : null}
                                            {song.bpm ? <Badge color="#22d3ee">{song.bpm} BPM</Badge> : null}
                                            {song.trackCount === 0 ? <Badge color="#f43f5e">No stems</Badge> : null}
                                        </div>
                                    </Link>
                                    {canManage ? (
                                        <div className="flex min-w-0 gap-3 max-sm:w-full">
                                            <select
                                                value={item.semitones}
                                                onChange={(event) =>
                                                    change(item.key, { semitones: Number(event.target.value) })
                                                }
                                                className={cn(
                                                    'h-9 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm font-semibold pointer-coarse:h-11 pointer-coarse:text-base',
                                                    item.semitones !== 0 && 'border-gold/60 text-gold',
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
                                            <select
                                                value={item.tempo}
                                                onChange={(event) =>
                                                    change(item.key, { tempo: Number(event.target.value) })
                                                }
                                                className={cn(
                                                    'h-9 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm font-semibold pointer-coarse:h-11 pointer-coarse:text-base',
                                                    item.tempo !== ORIGINAL_TEMPO && 'border-gold/60 text-gold',
                                                )}
                                                aria-label={`Tempo for ${song.title}`}
                                                title="The tempo for this service. A new tempo is prepared when you save."
                                            >
                                                {[...new Set([...tempoOptions(song.bpm), item.tempo])]
                                                    .sort((a, b) => b - a)
                                                    .map((tempo) => (
                                                        <option key={tempo} value={tempo}>
                                                            {tempoName(song.bpm, tempo)}
                                                            {tempo === ORIGINAL_TEMPO ? ' (original)' : ''}
                                                        </option>
                                                    ))}
                                            </select>
                                        </div>
                                    ) : null}
                                    {moves}
                                </div>
                            );
                        })}
                    </div>
                    {canManage ? (
                        <button
                            type="button"
                            onClick={() => setEditing({ key: null, click: newClick() })}
                            className="mt-2 flex w-full items-center gap-3 rounded-xl border border-dashed border-tint/15 p-2 text-left text-muted transition hover:border-primary/50 hover:bg-primary/5 hover:text-text"
                        >
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint/5">
                                <Metronome className="size-5" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold">Add a click track</span>
                                <span className="block text-xs text-dim">
                                    A click on its own, no song: for a count-in, prayer or a spontaneous moment.
                                </span>
                            </span>
                            <Plus className="mr-2 size-4 text-primary-2" />
                        </button>
                    ) : null}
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
                                    onClick={() =>
                                        setItems((list) => [
                                            ...list,
                                            {
                                                key: `song-${song.id}`,
                                                kind: 'song',
                                                id: song.id,
                                                semitones: 0,
                                                tempo: ORIGINAL_TEMPO,
                                            },
                                        ])
                                    }
                                    className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-tint/5"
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

            {editing ? (
                <ClickEditor
                    click={editing.click}
                    adding={!editing.key}
                    onSave={saveClick}
                    onClose={() => setEditing(null)}
                />
            ) : null}
        </AppLayout>
    );
}

/** A click track in the running order: what it plays at a glance, and a tap to change it. */
function ClickRow({
    number,
    click,
    onEdit,
    children,
}: {
    number: number;
    click: ClickTrack;
    onEdit: (() => void) | null;
    children: ReactNode;
}) {
    const length = clickLength(click);
    const sound = CLICK_SOUNDS.find((option) => option.value === click.sound)?.label;
    const details = (
        <>
            <p className="flex items-center gap-2 truncate font-semibold">
                <span className="truncate">{click.title}</span>
                <span className="shrink-0 rounded-md bg-tint/5 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-muted uppercase">
                    Click track
                </span>
            </p>
            <div className="mt-0.5 flex flex-wrap gap-1">
                <Badge color="#22d3ee">{click.bpm} BPM</Badge>
                <Badge color="#94a3b8">{click.timeSignature}</Badge>
                {click.key ? <Badge color="#a78bfa">{click.key}</Badge> : null}
                <Badge color="#94a3b8">
                    {clickLengthLabel(click)}
                    {length === null ? '' : ` · ${formatTime(length)}`}
                </Badge>
                {sound ? <Badge color="#94a3b8">{sound}</Badge> : null}
            </div>
            {click.notes ? <p className="mt-1 truncate text-xs text-muted">{click.notes}</p> : null}
        </>
    );
    return (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-xl border border-line bg-panel-2 p-2">
            <span className="w-5 text-right font-mono text-sm text-dim">{number}</span>
            <ClickArt className="size-10" />
            {onEdit ? (
                <button
                    type="button"
                    onClick={onEdit}
                    className="min-w-0 flex-1 basis-40 text-left"
                    title="Change this click track"
                >
                    {details}
                </button>
            ) : (
                <div className="min-w-0 flex-1 basis-40">{details}</div>
            )}
            {onEdit ? (
                <Button tone="outline" size="sm" onClick={onEdit} aria-label={`Set up ${click.title}`}>
                    <SlidersHorizontal className="size-3.5" /> Set up
                </Button>
            ) : null}
            {children}
        </div>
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
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className="rounded-lg p-2 text-muted hover:bg-tint/5 hover:text-text disabled:opacity-30"
        >
            {children}
        </button>
    );
}
