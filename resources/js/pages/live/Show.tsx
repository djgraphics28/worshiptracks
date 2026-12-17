import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Headphones, Minus, Plus, Radio, Volume2, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClickArt } from '@/components/click/click-art';
import { ClickBeats } from '@/components/click/click-beats';
import { ChordChart } from '@/components/player/chord-chart';
import { SongArt } from '@/components/song-art';
import { TalkbackPanel } from '@/components/talkback';
import { ThemeButton } from '@/components/theme-switch';
import { Button } from '@/components/ui';
import { describeClick } from '@/lib/click';
import { send } from '@/lib/http';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { ORIGINAL_TEMPO } from '@/lib/keys';
import { clock, Follower, leaderPosition, useLiveState, type LiveState, type MonitorMix } from '@/lib/live';
import { cn, formatTime } from '@/lib/utils';

interface Props {
    live: LiveState | null;
    mix: MonitorMix;
    canLead: boolean;
    /** The address phones on the band's network open, when the app listens beyond this computer. */
    lanAddress: string | null;
}

const DELAY_KEY = 'worshiptracks.liveDelay';

/** Live on a phone: the leader's song, in step with the band, in this member's own in-ear mix. */
export default function LiveShow({ live, mix: savedMix, canLead, lanAddress }: Props) {
    const { state, connected } = useLiveState(live);
    const [mix, setMix] = useState(savedMix);
    const [, setVersion] = useState(0);
    const follower = useRef<Follower | null>(null);
    follower.current ??= new Follower(savedMix, () => setVersion((version) => version + 1));
    const phone = follower.current;
    const timeRef = useRef<HTMLSpanElement>(null);
    const barRef = useRef<HTMLDivElement>(null);
    const [accuracy, setAccuracy] = useState<number | null>(null);

    useEffect(() => {
        const saved = Number(localStorage.getItem(DELAY_KEY));
        if (saved) phone.setDelay(saved);
        const measure = () =>
            clock.sync().then(() => {
                setAccuracy(clock.accuracy);
                phone.resync();
            });
        void measure();
        const resync = setInterval(() => void clock.sync(4).then(() => setAccuracy(clock.accuracy)), 20_000);
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            clock.reset();
            void measure();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearInterval(resync);
            document.removeEventListener('visibilitychange', onVisible);
            phone.dispose();
        };
    }, [phone]);

    useEffect(() => phone.update(state), [phone, state]);
    useEffect(() => phone.setMix(mix), [phone, mix]);

    // Saves the mix a moment after the last change made here. Fresh page props aren't a change: saving
    // then would send this page's copy over one the member saved on another device.
    const lastSaved = useRef(savedMix);
    useEffect(() => {
        if (mix === lastSaved.current) return;
        const timer = setTimeout(() => {
            lastSaved.current = mix;
            void send('PUT', '/live/mix', mix);
        }, 600);
        return () => clearTimeout(timer);
    }, [mix]);

    // Checks in every 10 seconds while listening, and as soon as the song is ready.
    const listening = phone.unlocked;
    const readySongId = phone.readySongId;
    useEffect(() => {
        if (!listening) return;
        const checkIn = () => void send('PUT', '/live/listener', { song_id: readySongId });
        checkIn();
        const timer = setInterval(checkIn, 10_000);
        return () => clearInterval(timer);
    }, [listening, readySongId]);

    // Keeps the screen on where the browser allows it.
    useEffect(() => {
        if (!listening || !('wakeLock' in navigator)) return;
        let lock: WakeLockSentinel | null = null;
        void navigator.wakeLock
            .request('screen')
            .then((sentinel) => (lock = sentinel))
            .catch(() => null);
        return () => void lock?.release();
    }, [listening]);

    useEffect(() => {
        let frame = 0;
        const loop = () => {
            const duration = phone.duration;
            const at = Math.min(phone.position, duration || phone.position);
            if (timeRef.current) timeRef.current.textContent = formatTime(at);
            if (barRef.current) barRef.current.style.width = duration > 0 ? `${(at / duration) * 100}%` : '0%';
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, [phone]);

    const song = state?.song ?? null;
    const click = state?.click ?? null;
    const stateRef = useRef(state);
    stateRef.current = state;
    // The beat the leader is on: heard here, or followed by the clock on a phone that isn't playing.
    const clickPosition = useCallback(() => {
        const current = stateRef.current;
        if (!current?.playing) return null;
        return phone.playing ? phone.position : leaderPosition(current, clock.now());
    }, [phone]);
    const tempo = state?.tempo ?? ORIGINAL_TEMPO;
    const sections = useMemo(
        () => (song?.sections ?? []).map((section) => ({ ...section, time: (section.time * ORIGINAL_TEMPO) / tempo })),
        [song, tempo],
    );
    const section = sections.filter((item) => item.time <= phone.position + 0.05).at(-1);
    const kinds = useMemo(() => {
        if (state?.click) return ['click'];
        const seen = [...new Set((state?.tracks ?? []).map((track) => track.instrument))];
        return seen.length > 0 ? seen : ['click', 'guide'];
    }, [state]);

    const setLevel = (kind: string, level: number) =>
        setMix((current) => ({ ...current, levels: { ...current.levels, [kind]: level } }));
    const nudge = (ms: number) => {
        const delay = Math.max(-400, Math.min(400, phone.delay + ms));
        localStorage.setItem(DELAY_KEY, String(delay));
        phone.setDelay(delay);
    };

    // One column on phones. On iPads and wider, the song and its chart on the left, the member's own
    // controls on the right.
    return (
        <div className="min-h-dvh bg-stage">
            <Head title="Live" />
            <div className="mx-auto flex max-w-lg flex-col gap-4 px-safe-4 pt-safe-3 pb-safe-10 md:grid md:max-w-5xl md:grid-cols-[minmax(0,1fr)_20rem] md:items-start md:gap-5 md:px-safe-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <header className="flex items-center justify-between md:col-span-2">
                    <Link
                        href="/"
                        className="-ml-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-tint/5 pointer-coarse:min-h-11"
                    >
                        <ArrowLeft className="size-4" /> App
                    </Link>
                    <div className="flex items-center gap-1">
                        <ThemeButton />
                        <span
                            className={cn(
                                'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold',
                                connected ? 'bg-live/15 text-live' : 'bg-danger/15 text-danger',
                            )}
                        >
                            {connected ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
                            {connected ? 'Connected' : 'Reconnecting…'}
                        </span>
                    </div>
                </header>

                <div className="flex min-w-0 flex-col gap-4">
                    {state && click ? (
                        <section className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-5">
                            <LedBy state={state} />
                            <div className="mt-3 flex items-center gap-4">
                                <ClickArt className="size-16 shrink-0" />
                                <div className="min-w-0">
                                    <h1 className="line-clamp-2 font-display text-2xl leading-tight font-bold break-words">
                                        {click.title}
                                    </h1>
                                    <p className="text-sm text-muted">Click track · {describeClick(click)}</p>
                                </div>
                            </div>
                            <ClickBeats
                                click={click}
                                size="lg"
                                position={clickPosition}
                                loopLabel="Until the leader stops it"
                                className="py-8"
                            />
                            {click.bars !== null ? (
                                <>
                                    <p className="text-right font-mono text-sm text-muted">
                                        <span ref={timeRef}>0:00</span> / {formatTime(phone.duration)}
                                    </p>
                                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-tint/10">
                                        <div ref={barRef} className="h-full rounded-full bg-live" />
                                    </div>
                                </>
                            ) : null}
                            {click.notes ? (
                                <p className="mt-4 rounded-2xl bg-gold/10 px-4 py-3 text-sm font-semibold text-gold">
                                    {click.notes}
                                </p>
                            ) : null}
                            <Status phone={phone} state={state} />
                        </section>
                    ) : state && song ? (
                        <section className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-5">
                            <LedBy state={state} />
                            <div className="mt-3 flex items-center gap-4">
                                <SongArt title={song.title} color={song.color} className="size-16 shrink-0 text-xl" />
                                <div className="min-w-0">
                                    <h1 className="line-clamp-2 font-display text-2xl leading-tight font-bold break-words">
                                        {song.title}
                                    </h1>
                                    <p className="text-sm text-muted">
                                        {[song.key ? `Key ${song.key}` : null, song.bpm ? `${song.bpm} BPM` : null]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </p>
                                </div>
                            </div>
                            <div className="mt-5 flex items-end justify-between">
                                <span className="text-sm font-bold tracking-wide text-gold uppercase">
                                    {section?.name ?? (state.playing ? 'Playing' : 'Ready')}
                                </span>
                                <span className="font-mono text-sm text-muted">
                                    <span ref={timeRef}>0:00</span> / {formatTime(phone.duration)}
                                </span>
                            </div>
                            <div className="mt-2 h-2 overflow-hidden rounded-full bg-tint/10">
                                <div ref={barRef} className="h-full rounded-full bg-live" />
                            </div>
                            <Status phone={phone} state={state} />
                        </section>
                    ) : (
                        <section className="rounded-3xl border border-line bg-panel/80 p-6 text-center">
                            <Radio className="mx-auto size-10 text-muted" />
                            <h1 className="mt-3 font-display text-xl font-bold">Waiting for the leader</h1>
                            <p className="mt-1 text-sm text-muted">
                                Keep this page open. When your leader goes live, the song loads here and plays in step
                                with the band.
                            </p>
                            {canLead ? (
                                <p className="mt-3 text-sm text-muted">
                                    To lead, open a setlist in{' '}
                                    <Link
                                        href="/setlists"
                                        className="font-semibold text-primary-2 pointer-coarse:py-3.5"
                                    >
                                        Service mode
                                    </Link>{' '}
                                    and press Go live.
                                </p>
                            ) : null}
                        </section>
                    )}

                    {!listening ? (
                        <Button tone="live" size="lg" className="h-16 text-lg" onClick={() => void phone.unlock()}>
                            <Headphones className="size-6" /> Start listening
                        </Button>
                    ) : null}

                    {state && song && state.chart ? (
                        <ChordChart
                            key={song.id}
                            chart={state.chart}
                            sections={sections}
                            semitones={state.semitones}
                            tempo={tempo}
                            playedKey={song.key}
                            // Follows the leader even on a phone that isn't playing, for singers reading along.
                            position={() => (phone.playing ? phone.position : leaderPosition(state, clock.now()))}
                            className="max-h-[65dvh] md:max-h-[75dvh]"
                        />
                    ) : null}
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    {state?.conductor ? (
                        <TalkbackPanel context={phone.context} leader={state.conductor} listening={listening} />
                    ) : null}

                    <section className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-5">
                        <div className="flex items-center justify-between">
                            <h2 className="font-display text-lg font-bold">My in-ear mix</h2>
                            <span className="text-xs text-muted">Saved for every song</span>
                        </div>
                        <div className="mt-4 space-y-3">
                            {kinds.map((kind) => (
                                <Level
                                    key={kind}
                                    kind={kind}
                                    level={mix.levels[kind] ?? 0}
                                    onChange={(level) => setLevel(kind, level)}
                                />
                            ))}
                            <div className="flex items-center gap-3 border-t border-line pt-3">
                                <Volume2 className="size-5 text-muted" />
                                <span className="w-24 text-sm font-semibold">Master</span>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={mix.master}
                                    onChange={(event) => setMix({ ...mix, master: Number(event.target.value) })}
                                    className="min-w-0 flex-1 accent-live"
                                    aria-label="Master level"
                                />
                            </div>
                        </div>
                    </section>

                    <section className="rounded-3xl border border-line bg-panel/80 p-4 sm:p-5">
                        <h2 className="font-display text-lg font-bold">Sync</h2>
                        <p className="mt-1 text-sm text-muted">
                            Hearing the click before or after the band? Move it here. Bluetooth earphones usually need
                            about −150 ms; wired ones need nothing.
                        </p>
                        <div className="mt-3 flex items-center justify-between gap-3">
                            <Button tone="outline" onClick={() => nudge(-10)} aria-label="Play earlier">
                                <Minus className="size-4" /> Earlier
                            </Button>
                            <span className="font-mono text-lg font-bold">
                                {phone.delay > 0 ? '+' : ''}
                                {phone.delay} ms
                            </span>
                            <Button tone="outline" onClick={() => nudge(10)} aria-label="Play later">
                                Later <Plus className="size-4" />
                            </Button>
                        </div>
                        <p className="mt-3 text-xs text-dim">
                            Clock {accuracy === null ? 'syncing…' : `within ±${Math.max(1, Math.round(accuracy))} ms`}{' '}
                            of the leader's. Use wired earphones and keep this screen on during the service.
                            {lanAddress ? ` Phones join at ${lanAddress}/live.` : ''}
                        </p>
                    </section>
                </div>
            </div>
        </div>
    );
}

function LedBy({ state }: { state: LiveState }) {
    return (
        <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-live uppercase">
            <span className={cn('size-2 rounded-full bg-live', state.playing && 'animate-pulse')} />
            Live · led by {state.conductor?.name ?? 'your leader'}
        </p>
    );
}

function Status({ phone, state }: { phone: Follower; state: LiveState }) {
    const { loaded, total, error } = phone.loading;
    let text: string;
    let tone = 'text-muted';
    if (error) {
        text = error;
        tone = 'text-danger';
    } else if (!phone.ready) {
        text = state.click
            ? 'Getting the click ready…'
            : total > 0
              ? `Loading your stems… ${loaded} of ${total}`
              : 'Turn on a part below to hear it.';
    } else if (!phone.unlocked) {
        text = 'Tap Start listening to hear the band.';
        tone = 'text-gold';
    } else if (state.playing) {
        const off = Math.round(Math.abs(phone.drift) * 1000);
        text = `Playing in step with the band (±${off} ms)`;
        tone = 'text-live';
    } else {
        text = 'Ready. Waiting for the leader to press play.';
    }
    return <p className={cn('mt-4 text-sm font-semibold', tone)}>{text}</p>;
}

function Level({ kind, level, onChange }: { kind: string; level: number; onChange: (level: number) => void }) {
    const info = instrument(kind);
    const on = level > 0;
    const last = useRef(level || 80);
    if (level > 0) last.current = level;

    return (
        <div className="flex items-center gap-3">
            <button
                type="button"
                onClick={() => onChange(on ? 0 : last.current)}
                className={cn(
                    'flex w-[8.5rem] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-left text-sm font-semibold transition sm:w-36 sm:gap-2 sm:px-3 md:w-28 lg:w-36',
                    on ? 'border-live/40 bg-live/10 text-text' : 'border-line bg-tint/5 text-dim',
                )}
                aria-pressed={on}
            >
                <InstrumentIcon name={kind} className="size-4" colored={on} />
                <span className="line-clamp-2 min-w-0 leading-tight break-words">{info.label}</span>
            </button>
            <input
                type="range"
                min={0}
                max={100}
                value={level}
                onChange={(event) => onChange(Number(event.target.value))}
                className="min-w-0 flex-1 accent-live"
                aria-label={`${info.label} level`}
            />
            <span className="w-8 text-right font-mono text-xs text-muted">{level}</span>
        </div>
    );
}
