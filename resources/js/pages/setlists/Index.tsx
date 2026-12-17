import { Link, useForm } from '@inertiajs/react';
import { CalendarDays, ChevronRight, Metronome, Play, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Field, Input, Modal } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { cn, formatDate, songColor } from '@/lib/utils';

interface Row {
    id: number;
    title: string;
    serviceOn: string;
    covered: string[];
    songs: { title: string; key: string | null; color: string; click: boolean }[];
}

export default function SetlistsIndex({
    setlists,
    today,
    canManage,
}: {
    setlists: Row[];
    today: string;
    canManage: boolean;
}) {
    const [creating, setCreating] = useState(false);
    const upcoming = setlists.filter((row) => row.serviceOn >= today).reverse();
    const past = setlists.filter((row) => row.serviceOn < today);

    return (
        <AppLayout title="Setlists">
            <PageHeader
                title="Setlists"
                subtitle="Plan each service's songs and mark which band parts the tracks should cover."
                actions={
                    canManage ? (
                        <Button onClick={() => setCreating(true)}>
                            <Plus className="size-4" /> New setlist
                        </Button>
                    ) : null
                }
            />

            {setlists.length === 0 ? (
                <EmptyState icon={<CalendarDays className="size-10" />} title="No setlists yet" />
            ) : (
                <div className="space-y-8">
                    {upcoming.length > 0 ? <Group title="Upcoming" rows={upcoming} highlight /> : null}
                    {past.length > 0 ? <Group title="Past services" rows={past} /> : null}
                </div>
            )}

            <Modal open={creating} onClose={() => setCreating(false)} title="New setlist">
                <NewSetlistForm today={today} />
            </Modal>
        </AppLayout>
    );
}

function Group({ title, rows, highlight }: { title: string; rows: Row[]; highlight?: boolean }) {
    return (
        <section>
            <h2 className="mb-3 text-xs font-bold tracking-widest text-muted uppercase">{title}</h2>
            <div className="space-y-3">
                {rows.map((row) => (
                    <Card key={row.id} className={cn('flex items-start gap-4 p-4', highlight && 'border-primary/25')}>
                        <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-panel-3">
                            <span className="text-[11px] font-bold text-primary-2 uppercase">
                                {formatDate(row.serviceOn, { month: 'short' })}
                            </span>
                            <span className="font-display text-2xl leading-none font-bold">
                                {formatDate(row.serviceOn, { day: 'numeric' })}
                            </span>
                        </div>
                        <div className="min-w-0 flex-1 space-y-2.5">
                            <div className="flex items-start gap-3">
                                <Link href={`/setlists/${row.id}`} className="min-w-0 flex-1 pointer-coarse:min-h-11">
                                    <p className="font-display text-lg leading-tight font-semibold">{row.title}</p>
                                    <p className="mt-0.5 text-xs text-muted">
                                        {formatDate(row.serviceOn, {
                                            weekday: 'long',
                                            year: 'numeric',
                                            month: 'long',
                                            day: 'numeric',
                                        })}
                                    </p>
                                </Link>
                                <div className="flex shrink-0 items-center gap-1">
                                    <Link href={`/setlists/${row.id}/play`}>
                                        <Button size="sm" tone="live">
                                            <Play className="size-3.5 fill-current" /> Play
                                        </Button>
                                    </Link>
                                    <Link
                                        href={`/setlists/${row.id}`}
                                        className="flex items-center justify-center rounded-lg p-2 text-muted hover:bg-tint/5 pointer-coarse:size-11"
                                        aria-label={`Open ${row.title}`}
                                    >
                                        <ChevronRight className="size-4" />
                                    </Link>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {row.songs.map((song, index) => (
                                    <span
                                        key={index}
                                        className="flex items-center gap-1.5 rounded-md bg-tint/5 px-2 py-0.5 text-xs whitespace-nowrap"
                                    >
                                        {song.click ? (
                                            <Metronome
                                                className="size-3 shrink-0 text-muted"
                                                aria-label="Click track"
                                            />
                                        ) : (
                                            <span
                                                className="size-2 shrink-0 rounded-full"
                                                style={{ background: songColor(song.color) }}
                                            />
                                        )}
                                        {song.title}
                                        {song.key ? <span className="text-dim">· {song.key}</span> : null}
                                    </span>
                                ))}
                                {row.songs.length === 0 ? <span className="text-xs text-dim">No songs yet</span> : null}
                            </div>
                            {row.covered.length > 0 ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-0.5 text-[11px] font-semibold tracking-wide text-dim uppercase">
                                        On track
                                    </span>
                                    {row.covered.map((key) => (
                                        <span
                                            key={key}
                                            className="flex items-center gap-1 rounded-md bg-gold/15 px-1.5 py-0.5 text-[11px] font-bold text-gold"
                                            title={`${instrument(key).label} on track`}
                                        >
                                            <InstrumentIcon name={key} className="size-3" colored={false} />
                                            {instrument(key).short}
                                        </span>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    </Card>
                ))}
            </div>
        </section>
    );
}

function NewSetlistForm({ today }: { today: string }) {
    const form = useForm({ title: 'Sunday Worship', service_on: today });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/setlists');
    };
    return (
        <form onSubmit={submit} className="space-y-4">
            <Field label="Service name" error={form.errors.title}>
                <Input
                    value={form.data.title}
                    onChange={(event) => form.setData('title', event.target.value)}
                    autoFocus
                />
            </Field>
            <Field label="Date" error={form.errors.service_on}>
                <Input
                    type="date"
                    value={form.data.service_on}
                    onChange={(event) => form.setData('service_on', event.target.value)}
                />
            </Field>
            <div className="flex justify-end">
                <Button type="submit" disabled={form.processing}>
                    Create setlist
                </Button>
            </div>
        </form>
    );
}
