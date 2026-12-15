import { Head, Link, router, usePage } from '@inertiajs/react';
import { CalendarDays, House, ListMusic, LogOut, Menu, UsersRound, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast, Toaster } from 'sonner';
import { NowPlayingBar } from '@/components/player/now-playing-bar';
import { EqualizerMark } from '@/components/ui';
import { InstrumentIcon, instrument } from '@/lib/instruments';
import * as nowPlaying from '@/lib/now-playing';
import { cn } from '@/lib/utils';
import type { SharedProps } from '@/types';

const NAV = [
    { href: '/', label: 'Home', icon: House, match: (url: string) => url === '/' },
    { href: '/songs', label: 'Song Library', icon: ListMusic, match: (url: string) => url.startsWith('/songs') },
    { href: '/setlists', label: 'Setlists', icon: CalendarDays, match: (url: string) => url.startsWith('/setlists') },
    { href: '/team', label: 'Team', icon: UsersRound, match: (url: string) => url.startsWith('/team'), admin: true },
];

export default function AppLayout({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
    const page = usePage<SharedProps>();
    const { auth, flash, app } = page.props;
    const [open, setOpen] = useState(false);
    const url = page.url.split('?')[0];
    const playing = nowPlaying.useNowPlaying();
    const barShown = !!playing && !playing.attached;

    useEffect(() => {
        if (flash.success) toast.success(flash.success);
        if (flash.error) toast.error(flash.error);
    }, [flash.success, flash.error]);

    const nav = NAV.filter((item) => !item.admin || auth.user?.isAdmin);

    return (
        <div className="min-h-dvh">
            <Head title={title} />
            <Toaster theme="dark" richColors position="top-right" closeButton />

            <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-stage/80 px-4 backdrop-blur lg:hidden">
                <Brand name={app.name} />
                <button
                    type="button"
                    className="rounded-lg p-2 text-muted hover:bg-white/5"
                    onClick={() => setOpen(true)}
                    aria-label="Open menu"
                >
                    <Menu className="size-5" />
                </button>
            </header>

            {open ? <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setOpen(false)} /> : null}

            <aside
                className={cn(
                    'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-panel/95 backdrop-blur transition-transform lg:translate-x-0',
                    open ? 'translate-x-0' : '-translate-x-full',
                )}
            >
                <div className="flex h-16 items-center justify-between px-5">
                    <Brand name={app.name} />
                    <button
                        type="button"
                        className="rounded-lg p-1.5 text-muted lg:hidden"
                        onClick={() => setOpen(false)}
                        aria-label="Close menu"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <nav className="flex-1 space-y-1 px-3 py-2">
                    {nav.map((item) => {
                        const active = item.match(url);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => setOpen(false)}
                                className={cn(
                                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                                    active
                                        ? 'bg-primary/15 text-text ring-1 ring-primary/30'
                                        : 'text-muted hover:bg-white/5 hover:text-text',
                                )}
                            >
                                <item.icon className={cn('size-[18px]', active && 'text-primary-2')} />
                                {item.label}
                            </Link>
                        );
                    })}
                </nav>

                <div className="m-3 rounded-2xl border border-line bg-panel-2 p-3">
                    {auth.user ? (
                        <div className="flex items-center gap-3">
                            <div className="flex size-10 items-center justify-center rounded-xl bg-panel-3">
                                <InstrumentIcon name={auth.user.instrument ?? 'other'} className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold">{auth.user.name}</p>
                                <p className="truncate text-xs text-muted">
                                    {auth.user.isAdmin ? 'Worship Leader' : 'Team'} ·{' '}
                                    {instrument(auth.user.instrument).label}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    nowPlaying.close();
                                    router.post('/logout');
                                }}
                                className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-text"
                                title="Sign out"
                                aria-label="Sign out"
                            >
                                <LogOut className="size-4" />
                            </button>
                        </div>
                    ) : null}
                </div>
            </aside>

            <main className={cn('lg:pl-64', barShown && 'pb-20')}>
                <div className={cn('mx-auto px-4 py-6 sm:px-6 lg:py-8', wide ? 'max-w-[1600px]' : 'max-w-6xl')}>
                    {children}
                </div>
            </main>
            <NowPlayingBar />
        </div>
    );
}

function Brand({ name }: { name: string }) {
    return (
        <Link href="/" className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-white shadow-lg shadow-primary/30">
                <EqualizerMark className="h-4" />
            </span>
            <span className="font-display text-[15px] leading-tight font-bold tracking-tight">{name}</span>
        </Link>
    );
}

export function PageHeader({
    title,
    subtitle,
    actions,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
                <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
                {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
    );
}
