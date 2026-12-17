import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    CalendarDays,
    Check,
    ChevronsUpDown,
    House,
    KeyRound,
    ListMusic,
    LogOut,
    Menu,
    Mic,
    Plus,
    Radio,
    UsersRound,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast, Toaster } from 'sonner';
import { NowPlayingBar } from '@/components/player/now-playing-bar';
import { ThemeSwitch } from '@/components/theme-switch';
import { EqualizerMark } from '@/components/ui';
import { InstrumentIcon, instrument } from '@/lib/instruments';
import { useLeaderFromPage } from '@/lib/live';
import * as nowPlaying from '@/lib/now-playing';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import type { Permission, SharedProps } from '@/types';

const NAV: { href: string; label: string; icon: typeof House; match: (url: string) => boolean; needs?: Permission }[] =
    [
        { href: '/', label: 'Home', icon: House, match: (url) => url === '/' },
        { href: '/songs', label: 'Song Library', icon: ListMusic, match: (url) => url.startsWith('/songs') },
        { href: '/setlists', label: 'Setlists', icon: CalendarDays, match: (url) => url.startsWith('/setlists') },
        { href: '/live', label: 'Live', icon: Radio, match: (url) => url.startsWith('/live') },
        { href: '/studio', label: 'Studio', icon: Mic, match: (url) => url.startsWith('/studio'), needs: 'record' },
        {
            href: '/team',
            label: 'Team',
            icon: UsersRound,
            match: (url) => url.startsWith('/team'),
            needs: 'manage_team',
        },
    ];

/** Sonner's own gaps from the screen's edges, kept clear of the notch and the home bar. */
const toastOffset = (gap: string) => ({
    top: `max(${gap}, env(safe-area-inset-top))`,
    right: `max(${gap}, env(safe-area-inset-right))`,
    bottom: `max(${gap}, env(safe-area-inset-bottom))`,
    left: `max(${gap}, env(safe-area-inset-left))`,
});
const TOAST_OFFSET = toastOffset('24px');
const TOAST_OFFSET_PHONE = toastOffset('16px');

export default function AppLayout({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
    const page = usePage<SharedProps>();
    const { auth, flash, app, team, live } = page.props;
    useLeaderFromPage(live);
    const [open, setOpen] = useState(false);
    const url = page.url.split('?')[0];
    const playing = nowPlaying.useNowPlaying();
    const barShown = !!playing && !playing.attached;

    useEffect(() => {
        if (flash.success) toast.success(flash.success);
        if (flash.error) toast.error(flash.error);
    }, [flash.success, flash.error]);

    const nav = NAV.filter((item) => !item.needs || team?.permissions.includes(item.needs));
    const { light } = useTheme();

    return (
        <div className="min-h-dvh">
            <Head title={title} />
            <Toaster
                theme={light ? 'light' : 'dark'}
                richColors
                position="top-right"
                closeButton
                offset={TOAST_OFFSET}
                mobileOffset={TOAST_OFFSET_PHONE}
            />

            <header className="sticky top-0 z-40 border-b border-line bg-stage/80 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
                <div className="flex h-14 items-center justify-between px-safe-4">
                    <Brand name={app.name} />
                    <button
                        type="button"
                        className="-mr-1 flex items-center justify-center rounded-lg p-2 text-muted hover:bg-tint/5"
                        onClick={() => setOpen(true)}
                        aria-label="Open menu"
                    >
                        <Menu className="size-5" />
                    </button>
                </div>
            </header>

            {open ? (
                <div
                    className="fixed inset-0 z-40 bg-black/60 lg:hidden light:bg-black/30"
                    onClick={() => setOpen(false)}
                />
            ) : null}

            <aside
                className={cn(
                    'fixed inset-y-0 left-0 z-50 flex w-[calc(16rem+env(safe-area-inset-left))] flex-col overflow-y-auto overscroll-contain border-r border-line bg-panel/95 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur transition-transform lg:w-64 lg:translate-x-0',
                    open ? 'translate-x-0' : '-translate-x-full',
                )}
            >
                <div className="flex h-16 shrink-0 items-center justify-between px-5">
                    <Brand name={app.name} />
                    <button
                        type="button"
                        className="-mr-1.5 flex items-center justify-center rounded-lg p-1.5 text-muted lg:hidden"
                        onClick={() => setOpen(false)}
                        aria-label="Close menu"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <TeamSwitcher />

                <nav className="flex-1 space-y-1 px-3 py-2">
                    {nav.map((item) => {
                        const active = item.match(url);
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={() => setOpen(false)}
                                className={cn(
                                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition pointer-coarse:py-3',
                                    active
                                        ? 'bg-primary/15 text-text ring-1 ring-primary/30'
                                        : 'text-muted hover:bg-tint/5 hover:text-text',
                                )}
                            >
                                <item.icon className={cn('size-[18px]', active && 'text-primary-2')} />
                                {item.label}
                                {item.href === '/live' && live ? (
                                    <span className="ml-auto flex items-center gap-1.5 rounded-full bg-live/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-live uppercase">
                                        <span className="size-1.5 animate-pulse rounded-full bg-live" /> Live
                                    </span>
                                ) : null}
                            </Link>
                        );
                    })}
                </nav>

                <div className="m-3 shrink-0 rounded-2xl border border-line bg-panel-2 p-3">
                    {auth.user ? (
                        // On touch screens the two buttons are finger-sized, so they move under the name.
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-panel-3">
                                <InstrumentIcon name={auth.user.instrument ?? 'other'} className="size-4" />
                            </div>
                            <div className="min-w-0 flex-1 pointer-coarse:min-w-[8rem]">
                                <p className="truncate text-sm font-semibold">{auth.user.name}</p>
                                <p className="truncate text-xs text-muted">
                                    {team?.role ?? 'No team'} · {instrument(auth.user.instrument).label}
                                </p>
                            </div>
                            <div className="-mr-1 flex shrink-0 pointer-coarse:ml-auto">
                                <Link
                                    href="/passcode"
                                    className="flex items-center justify-center rounded-lg p-1 text-muted hover:bg-tint/5 hover:text-text pointer-coarse:size-11"
                                    title="Change your passcode"
                                    aria-label="Change your passcode"
                                >
                                    <KeyRound className="size-4" />
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => {
                                        nowPlaying.close();
                                        router.post('/logout');
                                    }}
                                    className="flex items-center justify-center rounded-lg p-1 text-muted hover:bg-tint/5 hover:text-text"
                                    title="Sign out"
                                    aria-label="Sign out"
                                >
                                    <LogOut className="size-4" />
                                </button>
                            </div>
                        </div>
                    ) : null}
                    <ThemeSwitch className={auth.user ? 'mt-3' : undefined} />
                </div>
            </aside>

            <main
                className={cn(
                    'lg:pl-64',
                    barShown &&
                        'pb-[calc(5rem+env(safe-area-inset-bottom))] pointer-coarse:pb-[calc(5.75rem+env(safe-area-inset-bottom))]',
                )}
            >
                <div
                    className={cn(
                        'mx-auto px-safe-4 pt-6 pb-safe-6 sm:px-safe-6 lg:pt-8 lg:pb-safe-8',
                        wide ? 'max-w-[1600px]' : 'max-w-6xl',
                    )}
                >
                    {children}
                </div>
            </main>
            <NowPlayingBar />
        </div>
    );
}

/** The current church or band, and a menu to switch to another or start a new one. */
function TeamSwitcher() {
    const { team, teams } = usePage<SharedProps>().props;
    const [open, setOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent) => {
            if (!menu.current?.contains(event.target as Node)) setOpen(false);
        };
        window.addEventListener('mousedown', close);
        return () => window.removeEventListener('mousedown', close);
    }, [open]);

    if (!team) return null;
    return (
        <div ref={menu} className="relative px-3 pb-2">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-3 py-2 text-left transition hover:border-tint/20"
                aria-expanded={open}
            >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-xs font-bold text-primary-2">
                    {team.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{team.name}</span>
                    <span className="block truncate text-[11px] text-muted">{team.role}</span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 text-dim" />
            </button>
            {open ? (
                <div className="absolute inset-x-3 top-full z-10 mt-1 overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
                    <p className="px-3 pt-2.5 pb-1 text-[11px] font-bold tracking-wider text-dim uppercase">
                        Your teams
                    </p>
                    {teams.map((other) => (
                        <button
                            key={other.id}
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                if (other.id === team.id) return;
                                nowPlaying.close();
                                router.put('/current-team', { team_id: other.id });
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-tint/5"
                        >
                            <span className="min-w-0 flex-1 truncate">{other.name}</span>
                            {other.id === team.id ? <Check className="size-4 text-primary-2" /> : null}
                        </button>
                    ))}
                    <Link
                        href="/teams/create"
                        onClick={() => setOpen(false)}
                        className="flex items-center gap-2 border-t border-line px-3 py-2.5 text-sm font-semibold text-primary-2 hover:bg-tint/5 pointer-coarse:py-3"
                    >
                        <Plus className="size-4" /> Start a new team
                    </Link>
                </div>
            ) : null}
        </div>
    );
}

function Brand({ name }: { name: string }) {
    return (
        <Link href="/" className="flex items-center gap-2.5 pointer-coarse:min-h-11">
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
