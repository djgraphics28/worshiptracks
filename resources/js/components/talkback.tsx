import { Loader2, Mic, MicOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import {
    canTalk,
    localhostAddress,
    saveTalkLevel,
    savedTalkLevel,
    TalkbackReceiver,
    talkback,
    useTalkback,
} from '@/lib/talkback';
import { cn } from '@/lib/utils';

function typing(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
}

/**
 * The leader's talkback, next to the Live switch: turned on, it holds the microphone open but
 * silent, and every phone following Live hears the leader while Talk is held, or while T is.
 */
export function TalkButton() {
    const { status, talking, heard } = useTalkback();
    const [help, setHelp] = useState(false);

    useEffect(() => {
        if (status !== 'on') return;
        const down = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== 't' || event.repeat || event.metaKey || event.ctrlKey || event.altKey)
                return;
            if (typing(event.target)) return;
            event.preventDefault();
            talkback.talk(true);
        };
        const up = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() === 't') talkback.talk(false);
        };
        const release = () => talkback.talk(false);
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', release);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', release);
            release();
        };
    }, [status]);

    if (!canTalk()) {
        return (
            <div className="relative">
                <Button tone="outline" size="sm" onClick={() => setHelp((value) => !value)}>
                    <MicOff className="size-4" /> Talkback
                </Button>
                {help ? (
                    <div className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-panel p-4 text-xs shadow-2xl">
                        <p className="font-display text-sm font-bold">Talk from the computer running the app</p>
                        <p className="mt-1 text-muted">
                            Browsers lend the microphone only to secure pages. Lead from this page on this computer
                            instead, and the phones still join by the band link.
                        </p>
                        <a
                            href={localhostAddress()}
                            className="mt-2 block font-mono font-bold break-all text-primary-2"
                        >
                            {localhostAddress()}
                        </a>
                        <p className="mt-2 text-dim">Its https address, like worshiptracks.test, works too.</p>
                    </div>
                ) : null}
            </div>
        );
    }

    if (status !== 'on') {
        return (
            <Button
                tone="outline"
                size="sm"
                disabled={status === 'starting'}
                onClick={() => void talkback.start()}
                title={
                    status === 'blocked'
                        ? 'The browser blocked the microphone. Allow it for this site, then try again.'
                        : 'Talk to the band in their earphones'
                }
            >
                {status === 'starting' ? (
                    <Loader2 className="size-4 animate-spin" />
                ) : status === 'blocked' ? (
                    <MicOff className="size-4 text-danger" />
                ) : (
                    <Mic className="size-4" />
                )}
                {status === 'blocked' ? 'Mic blocked' : 'Talkback'}
            </Button>
        );
    }

    return (
        <div className="flex items-center gap-1">
            <button
                type="button"
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    talkback.talk(true);
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={() => talkback.talk(false)}
                onPointerCancel={() => talkback.talk(false)}
                onLostPointerCapture={() => talkback.talk(false)}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    if (!event.repeat) talkback.talk(true);
                }}
                onKeyUp={(event) => {
                    if (event.key === 'Enter') talkback.talk(false);
                }}
                onBlur={() => talkback.talk(false)}
                onContextMenu={(event) => event.preventDefault()}
                aria-pressed={talking}
                title="Hold to talk to the band, or hold T"
                className={cn(
                    'flex h-8 touch-none items-center gap-2 rounded-xl px-3 text-xs font-bold transition select-none',
                    talking
                        ? 'bg-danger text-white shadow-lg shadow-danger/30'
                        : 'border border-gold/40 bg-gold/10 text-gold hover:bg-gold/20',
                )}
            >
                <Mic className={cn('size-4', talking && 'animate-pulse')} />
                {talking ? 'Talking…' : 'Hold to talk'}
                <span className={cn('font-semibold', talking ? 'text-white/80' : 'text-muted')}>
                    · {heard} {heard === 1 ? 'phone hears' : 'phones hear'} you
                </span>
            </button>
            <button
                type="button"
                onClick={() => talkback.stop()}
                className="flex size-8 items-center justify-center rounded-xl text-muted transition hover:bg-tint/5 hover:text-text"
                title="Turn talkback off and close the microphone"
                aria-label="Turn talkback off"
            >
                <X className="size-4" />
            </button>
        </div>
    );
}

/**
 * A phone's talkback: the leader's voice in this phone's earphones, at the member's own level,
 * and a banner while the leader talks.
 */
export function TalkbackPanel({
    context,
    leader,
    listening,
}: {
    context: AudioContext;
    leader: { name: string; device: string | null };
    listening: boolean;
}) {
    const [, setVersion] = useState(0);
    const receiver = useRef<TalkbackReceiver | null>(null);
    receiver.current ??= new TalkbackReceiver(context, () => setVersion((version) => version + 1));
    const phone = receiver.current;
    const [level, setLevel] = useState(savedTalkLevel);

    useEffect(() => {
        phone.start();
        return () => phone.stop();
    }, [phone]);
    useEffect(() => phone.follow(leader.device), [phone, leader.device]);
    useEffect(() => phone.setListening(listening), [phone, listening]);
    useEffect(() => {
        phone.setLevel(level);
        saveTalkLevel(level);
    }, [phone, level]);

    let status: string;
    if (!phone.connected) status = `Waiting for ${leader.name} to turn on talkback.`;
    else if (!listening) status = `Tap Start listening to hear ${leader.name}.`;
    else status = `You hear ${leader.name} while they hold Talk, over your mix.`;

    return (
        <>
            {phone.talking && listening ? (
                <div
                    className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
                    role="status"
                >
                    <span className="flex items-center gap-2 rounded-full bg-danger px-4 py-2 text-sm font-bold text-white shadow-2xl">
                        <Mic className="size-4 animate-pulse" /> {leader.name} is talking
                    </span>
                </div>
            ) : null}
            <section className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-bold">Talkback</h2>
                    <span
                        className={cn(
                            'flex items-center gap-1.5 text-xs font-semibold',
                            phone.connected ? 'text-live' : 'text-muted',
                        )}
                    >
                        <span className={cn('size-2 rounded-full', phone.connected ? 'bg-live' : 'bg-dim')} />
                        {phone.connected ? 'On' : 'Off'}
                    </span>
                </div>
                <p className="mt-1 text-sm text-muted">{status}</p>
                <div className="mt-4 flex items-center gap-3">
                    <Mic className="size-5 text-muted" />
                    <span className="w-24 text-sm font-semibold">Talk level</span>
                    <input
                        type="range"
                        min={0}
                        max={100}
                        value={level}
                        onChange={(event) => setLevel(Number(event.target.value))}
                        className="flex-1 accent-live"
                        aria-label="Talkback level"
                    />
                    <span className="w-8 text-right font-mono text-xs text-muted">{level}</span>
                </div>
            </section>
        </>
    );
}
