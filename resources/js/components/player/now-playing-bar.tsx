import { Link } from '@inertiajs/react';
import { LoaderCircle, Maximize2, Pause, Play, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ClickArt } from '@/components/click/click-art';
import { SongArt } from '@/components/song-art';
import { EqualizerMark } from '@/components/ui';
import * as nowPlaying from '@/lib/now-playing';
import type { Session } from '@/lib/now-playing';
import { cn, formatTime, songColor } from '@/lib/utils';

/** The song still playing after its page was left, docked at the bottom of every page. */
export function NowPlayingBar() {
    const session = nowPlaying.useNowPlaying();
    if (!session || session.attached) return null;
    return <Bar session={session} />;
}

function Bar({ session }: { session: Session }) {
    const { song, engine } = session;
    const looping = !!session.click && session.click.bars === null;
    const fillRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState(engine.position);
    const [playing, setPlaying] = useState(engine.playing);
    const section = song.sections.reduce<string | null>(
        (active, item) => (position >= item.time ? item.name : active),
        null,
    );

    useEffect(() => {
        let frame = 0;
        let last = 0;
        const loop = (now: number) => {
            engine.tick();
            if (fillRef.current && engine.duration > 0) {
                fillRef.current.style.width = `${(engine.position / engine.duration) * 100}%`;
            }
            if (now - last > 250) {
                last = now;
                setPosition(engine.position);
                setPlaying(engine.playing);
            }
            frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(frame);
    }, [engine]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName) || target.isContentEditable) return;
            if (event.code === 'Space') {
                event.preventDefault();
                void nowPlaying.toggle();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const seek = (event: PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        engine.seek(((event.clientX - box.left) / box.width) * engine.duration);
        setPosition(engine.position);
    };

    return (
        <div className="fixed inset-x-0 bottom-0 z-30 lg:pl-64">
            {/* On touch screens a finger-high strip, reaching into the bar's top padding, takes the tap. */}
            <div
                className="group relative z-10 h-1.5 cursor-pointer bg-tint/10 hover:h-2.5 pointer-coarse:h-3 pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-top-4 pointer-coarse:before:-bottom-4"
                onPointerDown={seek}
                role="slider"
                aria-label="Song position"
                aria-valuemin={0}
                aria-valuemax={Math.round(engine.duration)}
                aria-valuenow={Math.round(position)}
            >
                <div
                    ref={fillRef}
                    className="h-full"
                    style={{
                        background: songColor(song.color),
                        width: `${(position / Math.max(1, engine.duration)) * 100}%`,
                    }}
                />
            </div>
            <div className="flex items-center gap-3 border-t border-line bg-panel/95 px-safe-4 pt-2.5 pb-safe-2.5 backdrop-blur sm:gap-4 pointer-coarse:pt-4">
                {session.click ? (
                    <ClickArt className="size-11" />
                ) : (
                    <SongArt title={song.title} color={song.color} className="size-11 text-sm" />
                )}
                <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-sm font-semibold">
                        {playing ? <EqualizerMark className="h-3 shrink-0 text-live" /> : null}
                        <span className="truncate">{song.title}</span>
                    </p>
                    <p className="truncate text-xs text-muted">
                        {[song.artist, section].filter(Boolean).join(' · ') || 'Now playing'}
                    </p>
                </div>

                {looping ? null : (
                    <span className="hidden font-mono text-xs text-muted tabular-nums sm:block">
                        {formatTime(position)} / {formatTime(engine.duration)}
                    </span>
                )}

                <button
                    type="button"
                    onClick={() => void nowPlaying.toggle().then(() => setPlaying(engine.playing))}
                    disabled={!session.ready}
                    className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40',
                        playing ? 'bg-live text-on-accent' : 'bg-primary text-white hover:scale-105',
                    )}
                    aria-label={playing ? 'Pause (space)' : 'Play (space)'}
                    title="Space"
                >
                    {!session.ready ? (
                        <LoaderCircle className="size-5 animate-spin" />
                    ) : playing ? (
                        <Pause className="size-5 fill-current" />
                    ) : (
                        <Play className="ml-0.5 size-5 fill-current" />
                    )}
                </button>
                <Link
                    href={session.href}
                    className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-tint/5 hover:text-text pointer-coarse:size-11"
                    title="Open the player and mixer"
                    aria-label="Open the player and mixer"
                >
                    <Maximize2 className="size-4" />
                </Link>
                <button
                    type="button"
                    onClick={nowPlaying.close}
                    className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-tint/5 hover:text-text"
                    title="Stop and close"
                    aria-label="Stop and close"
                >
                    <X className="size-4" />
                </button>
            </div>
        </div>
    );
}
