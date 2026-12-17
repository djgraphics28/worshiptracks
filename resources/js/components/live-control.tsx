import { Check, Copy, Loader2, Radio, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { TalkButton } from '@/components/talkback';
import { Button } from '@/components/ui';
import { conductor, endLive, useLeading, useLiveState } from '@/lib/live';
import { cn } from '@/lib/utils';

/** The address band members open on their phones: the one the app knows, or the one this page came from. */
function joinAddress(lanAddress: string | null) {
    if (lanAddress) return `${lanAddress}/live`;
    const host = window.location.hostname;
    const local = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.test');
    return local ? null : `${window.location.origin}/live`;
}

/**
 * Copies text, also on a page opened by its network address over plain HTTP, where browsers
 * offer no clipboard API.
 */
async function copyText(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const field = document.createElement('textarea');
        field.value = text;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.append(field);
        field.select();
        try {
            return document.execCommand('copy');
        } finally {
            field.remove();
        }
    }
}

/** The link band members open on their phones, kept in view for the leader to send. */
function BandLink({ address }: { address: string }) {
    const [copied, setCopied] = useState(false);
    const link = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(timer);
    }, [copied]);

    const copy = async () => {
        if (await copyText(address)) {
            setCopied(true);
            toast.success('Link copied. Send it to your bandmates.');
            return;
        }
        if (link.current) window.getSelection()?.selectAllChildren(link.current);
        toast.error('Press ⌘C or Ctrl+C to copy the selected link.');
    };

    return (
        <div
            className="flex h-8 max-w-full items-center gap-2 rounded-xl border border-live/30 bg-live/10 pr-1 pl-2.5 text-xs pointer-coarse:h-12 pointer-coarse:pr-0.5"
            title="Bandmates on this Wi-Fi open this link on their phones"
        >
            <Smartphone className="size-3.5 shrink-0 text-live" />
            <span className="hidden font-semibold text-muted sm:inline">Band link</span>
            <span ref={link} className="truncate font-mono font-bold text-text select-all">
                {address}
            </span>
            <button
                type="button"
                onClick={() => void copy()}
                className="flex h-6 shrink-0 items-center gap-1 rounded-lg bg-tint/10 px-2 font-semibold text-text transition hover:bg-tint/20"
            >
                {copied ? <Check className="size-3.5 text-live" /> : <Copy className="size-3.5" />}
                {copied ? 'Copied' : 'Copy'}
            </button>
        </div>
    );
}

/**
 * Service mode's Go live switch. While live, this device's player leads, on whichever page the
 * leader goes: the band's phones follow every play, stop and jump, each in its owner's in-ear mix.
 */
export function LiveControl({ setlistId, lanAddress }: { setlistId: number; lanAddress: string | null }) {
    const leading = useLeading();
    const { state, connected } = useLiveState(null, leading);
    const [open, setOpen] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    const address = joinAddress(lanAddress);
    const listeners = state?.listeners ?? [];
    const ready = listeners.filter((listener) => listener.ready).length;

    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent) => {
            if (!panel.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);

    if (!leading) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    tone="outline"
                    size="sm"
                    onClick={() => {
                        conductor.lead(setlistId, { takeOver: true });
                        setOpen(true);
                    }}
                    title="Let the band's phones follow this player"
                >
                    <Radio className="size-4" /> Go live
                </Button>
                {address ? <BandLink address={address} /> : null}
            </div>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <div ref={panel} className="relative">
                <button
                    type="button"
                    onClick={() => setOpen((value) => !value)}
                    className="flex h-8 items-center gap-2 rounded-xl bg-live px-3 text-xs font-bold text-on-accent"
                >
                    <span className={cn('size-2 rounded-full bg-on-accent', connected && 'animate-pulse')} />
                    LIVE · {listeners.length} {listeners.length === 1 ? 'phone' : 'phones'}
                    {listeners.length > 0 ? ` (${ready} ready)` : ''}
                </button>
                {open ? (
                    <div className="absolute left-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-panel p-4 shadow-2xl">
                        <p className="font-display font-bold">The band follows this player</p>
                        <p className="mt-1 text-xs text-muted">
                            Play, stop, jumps and loops reach every phone, which plays in step through its owner's own
                            in-ear mix. Play starts half a second after you press it, so everyone starts together.
                        </p>
                        <div className="mt-3 rounded-xl bg-tint/5 p-3 text-xs">
                            {address ? (
                                <>
                                    <span className="text-muted">Phones on this Wi-Fi open</span>
                                    <span className="mt-0.5 block font-mono text-sm font-bold break-all text-text">
                                        {address}
                                    </span>
                                </>
                            ) : (
                                <span className="text-gold">
                                    Phones can't reach this computer yet. Start the app for the band's Wi-Fi with{' '}
                                    <code className="font-mono">npm run live</code>, then open it from its network
                                    address.
                                </span>
                            )}
                        </div>
                        <ul className="mt-3 space-y-1.5">
                            {listeners.map((listener) => (
                                <li key={listener.id} className="flex items-center gap-2 text-sm">
                                    <Smartphone className="size-4 text-muted" />
                                    <span className="flex-1 truncate">{listener.name}</span>
                                    {listener.ready ? (
                                        <span className="flex items-center gap-1 text-xs font-semibold text-live">
                                            <Check className="size-3.5" /> Ready
                                        </span>
                                    ) : (
                                        <span className="flex items-center gap-1 text-xs text-muted">
                                            <Loader2 className="size-3.5 animate-spin" /> Loading
                                        </span>
                                    )}
                                </li>
                            ))}
                            {listeners.length === 0 ? (
                                <li className="text-sm text-muted">No phones yet. They appear here as they join.</li>
                            ) : null}
                        </ul>
                        <Button
                            tone="danger"
                            size="sm"
                            className="mt-4 w-full"
                            onClick={() => {
                                setOpen(false);
                                void endLive();
                            }}
                        >
                            End live
                        </Button>
                    </div>
                ) : null}
            </div>
            <TalkButton />
            {address ? <BandLink address={address} /> : null}
        </div>
    );
}
