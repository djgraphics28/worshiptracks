import { Link, usePage } from '@inertiajs/react';
import { ArrowRight, CalendarDays, Drum, Headphones, Layers, ListMusic, Play, Plus, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { SongRow } from '@/components/song-row';
import { Button, Card, EmptyState } from '@/components/ui';
import AppLayout from '@/layouts/app-layout';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { formatDate } from '@/lib/utils';
import type { SharedProps, SongSummary } from '@/types';

interface Props {
    next: { id: number; title: string; serviceOn: string; covered: string[]; songs: SongSummary[] } | null;
    recent: SongSummary[];
    stats: { songs: number; stems: number; setlists: number; team: number };
    canManage: boolean;
    /** Whether the user's role plans setlists. */
    canPlan: boolean;
}

export default function Dashboard({ next, recent, stats, canManage, canPlan }: Props) {
    const { auth, live } = usePage<SharedProps>().props;
    const firstName = auth.user?.name.split(' ')[0] ?? 'friend';

    return (
        <AppLayout title="Home">
            <div className="mb-8">
                <p className="text-sm font-semibold text-primary-2">Welcome, {firstName} 👋</p>
                <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">Ready for Sunday?</h1>
            </div>

            {live && live.conductorId !== auth.user?.id ? (
                <Link
                    href="/live"
                    className="mb-6 flex flex-wrap items-center gap-4 rounded-3xl border border-live/40 bg-live/10 p-5 transition hover:bg-live/15"
                >
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-live text-on-accent">
                        <Headphones className="size-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-xs font-bold tracking-widest text-live uppercase">
                            <span className="size-2 animate-pulse rounded-full bg-live" /> Live now
                        </span>
                        <span className="block font-display text-lg font-bold">
                            {live.conductor ?? 'Your leader'} is leading{live.song ? ` “${live.song}”` : ''}
                        </span>
                        <span className="block text-sm text-muted">
                            Join on your phone to hear the click and your own mix in step with the band.
                        </span>
                    </span>
                    <span className="flex items-center gap-1 text-sm font-semibold text-live">
                        Join <ArrowRight className="size-4" />
                    </span>
                </Link>
            ) : null}

            {next ? (
                <div className="relative mb-8 overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/25 via-panel to-panel p-6 sm:p-8">
                    <div className="absolute -top-10 -right-10 size-56 rounded-full bg-gold/10 blur-3xl" />
                    <div className="relative flex flex-wrap items-start justify-between gap-6">
                        <div>
                            <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-gold uppercase">
                                <CalendarDays className="size-4" /> Next service ·{' '}
                                {formatDate(next.serviceOn, { weekday: 'long', month: 'long', day: 'numeric' })}
                            </p>
                            <h2 className="mt-2 font-display text-2xl font-bold sm:text-3xl">{next.title}</h2>
                            <p className="mt-1 text-sm text-muted">{next.songs.length} songs</p>
                            {next.covered.length > 0 ? (
                                <div className="mt-4 flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold text-muted">Tracks covering:</span>
                                    {next.covered.map((key) => (
                                        <span
                                            key={key}
                                            className="flex items-center gap-1.5 rounded-lg bg-gold/15 px-2.5 py-1 text-xs font-bold text-gold"
                                        >
                                            <InstrumentIcon name={key} className="size-3.5" colored={false} />{' '}
                                            {instrument(key).label}
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="mt-4 text-xs font-semibold text-live">
                                    Full band: tracks play click and guide only
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Link href={`/setlists/${next.id}/play`}>
                                <Button size="lg">
                                    <Play className="size-5 fill-current" /> Start service mode
                                </Button>
                            </Link>
                            <Link href={`/setlists/${next.id}`}>
                                <Button size="lg" tone="outline">
                                    {canPlan ? 'Edit setlist' : 'Open setlist'}
                                </Button>
                            </Link>
                        </div>
                    </div>
                    {next.songs.length > 0 ? (
                        <div className="relative mt-6 rounded-2xl bg-black/30 p-2 light:bg-tint/[0.03]">
                            {next.songs.map((song, index) => (
                                <SongRow key={`${song.id}-${index}`} song={song} index={index} covered={next.covered} />
                            ))}
                        </div>
                    ) : null}
                </div>
            ) : (
                <div className="mb-8">
                    <EmptyState icon={<CalendarDays className="size-10" />} title="No upcoming setlist">
                        {canPlan ? (
                            <Link href="/setlists" className="font-semibold text-primary-2">
                                Plan Sunday's songs →
                            </Link>
                        ) : (
                            'Your worship leader has not planned the next service yet.'
                        )}
                    </EmptyState>
                </div>
            )}

            <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat icon={<ListMusic className="size-5" />} label="Songs" value={stats.songs} color="#8b5cf6" />
                <Stat icon={<Layers className="size-5" />} label="Stems" value={stats.stems} color="#22d3ee" />
                <Stat
                    icon={<CalendarDays className="size-5" />}
                    label="Setlists"
                    value={stats.setlists}
                    color="#f59e0b"
                />
                <Stat icon={<UsersRound className="size-5" />} label="Team" value={stats.team} color="#10b981" />
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
                <Card className="p-5">
                    <div className="mb-3 flex items-center justify-between">
                        <h3 className="font-display text-lg font-semibold">Recently updated</h3>
                        <Link
                            href="/songs"
                            className="flex items-center gap-1 text-sm font-semibold text-primary-2 pointer-coarse:-my-2 pointer-coarse:min-h-11"
                        >
                            Library <ArrowRight className="size-4" />
                        </Link>
                    </div>
                    {recent.length > 0 ? (
                        recent.map((song) => <SongRow key={song.id} song={song} />)
                    ) : (
                        <p className="text-sm text-muted">No songs yet.</p>
                    )}
                </Card>
                <Card className="p-5">
                    <h3 className="mb-4 font-display text-lg font-semibold">How it works</h3>
                    <ol className="space-y-4 text-sm">
                        <Step n={1} title="Upload the stems">
                            Each song gets its multitrack stems: click, guide, drums, bass, keys, pads…{' '}
                            {canManage ? (
                                <Link
                                    href="/songs"
                                    className="font-semibold whitespace-nowrap text-primary-2 pointer-coarse:py-3.5"
                                >
                                    Add a song
                                </Link>
                            ) : null}
                        </Step>
                        <Step n={2} title="Plan the setlist">
                            Pick Sunday's songs, then mark who is absent (for example{' '}
                            <Drum className="inline size-4 text-orange-400" /> drums).
                        </Step>
                        <Step n={3} title="Run service mode">
                            The media team presses play. Only the missing parts and the click play, so the live band
                            sounds full.
                        </Step>
                    </ol>
                    {canManage ? (
                        <Link href="/songs" className="mt-5 block">
                            <Button tone="outline" className="w-full">
                                <Plus className="size-4" /> New song
                            </Button>
                        </Link>
                    ) : null}
                </Card>
            </div>
        </AppLayout>
    );
}

function Stat({ icon, label, value, color }: { icon: ReactNode; label: string; value: number; color: string }) {
    return (
        <Card className="flex items-center gap-3 p-4">
            <span
                className="ink flex size-11 items-center justify-center rounded-xl"
                style={{ background: `${color}22`, ['--ink' as string]: color }}
            >
                {icon}
            </span>
            <div>
                <p className="font-display text-2xl leading-none font-bold">{value}</p>
                <p className="mt-1 text-xs text-muted">{label}</p>
            </div>
        </Card>
    );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/20 font-display text-sm font-bold text-primary-2">
                {n}
            </span>
            <div>
                <p className="font-semibold">{title}</p>
                <p className="mt-0.5 text-muted">{children}</p>
            </div>
        </li>
    );
}
