import { Play, Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ClickBeats } from '@/components/click/click-beats';
import { PlayingElsewhere } from '@/components/player/player';
import { Badge } from '@/components/ui';
import {
    CLICK_SOUNDS,
    clickLength,
    clickLengthLabel,
    fitSubdivision,
    subdivisions,
    type ClickTrack,
} from '@/lib/click';
import { faderGain } from '@/lib/multitrack';
import * as nowPlaying from '@/lib/now-playing';
import { cn, formatTime } from '@/lib/utils';

const VOLUME_KEY = 'worshiptracks.clickVolume';

interface Props {
    click: ClickTrack;
    /** The setlist item, so Live knows what comes next. */
    entryId: number;
    autoplay?: boolean;
    onEnded?: () => void;
    aside?: ReactNode;
}

/** A setlist's click track in service mode: big enough to read from the stage, and played to Live. */
export function ClickPlayer(props: Props) {
    const key = nowPlaying.clickKey(props.click, props.entryId);
    const href = typeof window === 'undefined' ? '' : window.location.pathname;
    const [allowed, setAllowed] = useState(() => !nowPlaying.playingElsewhere(key, href));
    const other = nowPlaying.useNowPlaying();

    if (!allowed && other && other.key !== key && other.engine.playing) {
        return (
            <PlayingElsewhere
                session={other}
                noun="click track"
                onLoad={() => {
                    nowPlaying.close();
                    setAllowed(true);
                }}
            />
        );
    }
    return <LoadedClick {...props} />;
}

function LoadedClick({ click, entryId, autoplay = false, onEnded, aside }: Props) {
    const sessionRef = useRef<nowPlaying.Session | null>(null);
    const onEndedRef = useRef(onEnded);
    onEndedRef.current = onEnded;
    const [playing, setPlaying] = useState(false);
    const [volume, setVolume] = useState(storedVolume);
    const fillRef = useRef<HTMLDivElement>(null);
    const timeRef = useRef<HTMLSpanElement>(null);
    const length = clickLength(click);
    const sound = CLICK_SOUNDS.find((option) => option.value === click.sound)?.label;
    const subdivision = subdivisions(click.timeSignature).find(
        (option) => option.value === fitSubdivision(click.timeSignature, click.subdivision),
    );

    useEffect(() => {
        const session = nowPlaying.attachClick(click, entryId, window.location.pathname, volume);
        sessionRef.current = session;
        session.onEnded = () => {
            setPlaying(false);
            onEndedRef.current?.();
        };
        setPlaying(session.engine.playing);
        if (autoplay && !session.engine.playing) void session.engine.play().then(() => setPlaying(true));
        return () => {
            nowPlaying.detach(session);
            sessionRef.current = null;
        };
        // The player remounts for another click: its key is the click's settings.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const session = sessionRef.current;
        if (!session) return;
        session.master = volume;
        session.engine.setMaster(faderGain(volume));
        localStorage.setItem(VOLUME_KEY, String(volume));
    }, [volume]);

    useEffect(() => {
        let frame = 0;
        let last = 0;
        const loop = (now: number) => {
            const engine = sessionRef.current?.engine;
            if (engine) {
                engine.tick();
                const at = engine.position;
                if (fillRef.current && engine.duration > 0) {
                    fillRef.current.style.width = `${Math.min(100, (at / engine.duration) * 100)}%`;
                }
                if (timeRef.current) timeRef.current.textContent = formatTime(at);
                if (now - last > 120) {
                    last = now;
                    setPlaying(engine.playing);
                }
            }
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, []);

    /** Stopping goes back to the start, so the next play counts the band in again. */
    const toggle = useCallback(() => {
        const engine = sessionRef.current?.engine;
        if (!engine) return;
        if (engine.playing) {
            engine.pause();
            engine.seek(0);
            setPlaying(false);
        } else {
            void engine.play().then(() => setPlaying(true));
        }
    }, []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName) || target.isContentEditable) return;
            if (event.code === 'Space') {
                event.preventDefault();
                toggle();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [toggle]);

    const position = useCallback(() => {
        const engine = sessionRef.current?.engine;
        return engine?.playing ? engine.position : null;
    }, []);

    return (
        <div className="grid gap-4 xl:grid-cols-[1fr_auto]">
            <div className="rounded-2xl border border-line bg-panel/80 p-5 sm:p-6">
                <div className="flex flex-wrap gap-1.5">
                    <Badge color="#22d3ee">{click.bpm} BPM</Badge>
                    <Badge color="#94a3b8">{click.timeSignature}</Badge>
                    {click.key ? <Badge color="#a78bfa">Key {click.key}</Badge> : null}
                    {sound ? <Badge color="#94a3b8">{sound}</Badge> : null}
                    {subdivision && subdivision.value > 1 ? <Badge color="#94a3b8">{subdivision.label}</Badge> : null}
                    {click.countIn > 0 ? (
                        <Badge color="#fbbf24">
                            {click.countIn} {click.countIn === 1 ? 'bar' : 'bars'} count-in
                        </Badge>
                    ) : null}
                    <Badge color="#94a3b8">{clickLengthLabel(click)}</Badge>
                </div>

                <ClickBeats click={click} size="lg" position={position} className="py-10 sm:py-14" />

                {length !== null ? (
                    <div className="mb-5">
                        <div className="h-1.5 overflow-hidden rounded-full bg-tint/10">
                            <div ref={fillRef} className="h-full w-0 rounded-full bg-live" />
                        </div>
                        <p className="mt-1.5 flex justify-between font-mono text-xs text-muted tabular-nums">
                            <span ref={timeRef}>0:00</span>
                            <span>{formatTime(length)}</span>
                        </p>
                    </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-4">
                    <button
                        type="button"
                        onClick={toggle}
                        className={cn(
                            'flex size-16 shrink-0 items-center justify-center rounded-full text-white shadow-xl transition',
                            playing
                                ? 'bg-live text-on-accent shadow-live/30'
                                : 'bg-primary shadow-primary/40 hover:scale-105',
                        )}
                        aria-label={playing ? 'Stop the click (space)' : 'Start the click (space)'}
                        title="Space"
                    >
                        {playing ? (
                            <Square className="size-6 fill-current" />
                        ) : (
                            <Play className="ml-1 size-7 fill-current" />
                        )}
                    </button>
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold">{playing ? 'Click playing' : 'Click stopped'}</p>
                        <p className="text-sm text-muted">
                            {playing
                                ? click.bars === null
                                    ? 'It keeps going until you stop it.'
                                    : 'It stops by itself at the end.'
                                : click.countIn > 0
                                  ? 'Press play or space: it counts the band in first.'
                                  : 'Press play or space to start.'}
                        </p>
                    </div>
                    <label className="flex w-full items-center gap-3 sm:w-56">
                        <Volume2 className="size-5 shrink-0 text-muted" />
                        <input
                            type="range"
                            min={0}
                            max={100}
                            value={volume}
                            onChange={(event) => setVolume(Number(event.target.value))}
                            className="flex-1 accent-primary"
                            aria-label="Click volume"
                        />
                    </label>
                </div>
            </div>
            {aside}
        </div>
    );
}

/** The volume last used for clicks. One turned right down comes back up, so a click is never silent by surprise. */
function storedVolume() {
    if (typeof window === 'undefined') return 80;
    const saved = Number(window.localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(saved) && saved > 0 ? Math.min(100, saved) : 80;
}
