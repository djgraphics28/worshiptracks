import { instrument, InstrumentIcon } from '@/lib/instruments';
import { cn } from '@/lib/utils';
import type { Section, Track } from '@/types';
import type { ChannelMix } from './channel-strip';
import { StemWave } from './stem-wave';

interface Props {
    tracks: Track[];
    mix: Record<number, ChannelMix>;
    anySolo: boolean;
    duration: number;
    sections: Section[];
    peaksOf: (id: number) => Float32Array | null;
    meterRef: (id: number) => (element: HTMLDivElement | null) => void;
    progressRef: (id: number) => (element: HTMLDivElement | null) => void;
    onChange: (id: number, change: Partial<ChannelMix>) => void;
    onSeek: (seconds: number) => void;
}

/** Every stem as a horizontal lane, like a recording studio's arrange view. */
export function TrackLanes({
    tracks,
    mix,
    anySolo,
    duration,
    sections,
    peaksOf,
    meterRef,
    progressRef,
    onChange,
    onSeek,
}: Props) {
    return (
        <div className="space-y-1.5">
            {tracks.map((track) => {
                const info = instrument(track.instrument);
                const channel = mix[track.id];
                const audible = !channel.mute && (!anySolo || channel.solo);
                return (
                    <div key={track.id} className="flex items-stretch gap-2">
                        <div
                            className={cn(
                                'relative flex w-52 shrink-0 items-center gap-2.5 overflow-hidden rounded-xl border border-line bg-panel-2 py-1.5 pr-2 pl-3 sm:w-64',
                                !audible && 'opacity-55',
                            )}
                        >
                            <span
                                className="absolute inset-y-2 left-0 w-[3px] rounded-r-full"
                                style={{ background: info.color }}
                            />
                            <div
                                className="flex size-9 shrink-0 items-center justify-center rounded-lg"
                                style={{ background: `${info.color}1f` }}
                            >
                                <InstrumentIcon name={track.instrument} className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold" title={track.name}>
                                    {track.name}
                                </p>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={channel.volume}
                                    onChange={(event) => onChange(track.id, { volume: Number(event.target.value) })}
                                    onDoubleClick={() => onChange(track.id, { volume: track.volume })}
                                    className="fader mt-1 w-full"
                                    style={{
                                        ['--pct' as string]: `${channel.volume}%`,
                                        ['--fill' as string]: info.color,
                                    }}
                                    aria-label={`${track.name} volume`}
                                    title="Volume · double-click to reset"
                                />
                                <div className="mt-1 h-1 overflow-hidden rounded-full bg-black/50 light:bg-tint/10">
                                    <div
                                        ref={meterRef(track.id)}
                                        className="h-full rounded-full"
                                        style={{
                                            width: 'var(--level, 0%)',
                                            background:
                                                'linear-gradient(to right, #22c55e, #84cc16 60%, #facc15 85%, #ef4444)',
                                        }}
                                    />
                                </div>
                            </div>
                            <div className="flex shrink-0 flex-col gap-1">
                                <LaneButton
                                    active={channel.mute}
                                    tone="mute"
                                    onClick={() => onChange(track.id, { mute: !channel.mute })}
                                >
                                    M
                                </LaneButton>
                                <LaneButton
                                    active={channel.solo}
                                    tone="solo"
                                    onClick={() => onChange(track.id, { solo: !channel.solo })}
                                >
                                    S
                                </LaneButton>
                            </div>
                        </div>
                        <div className="relative min-w-0 flex-1">
                            <StemWave
                                peaks={peaksOf(track.id)}
                                color={info.color}
                                dimmed={!audible}
                                progressRef={progressRef(track.id)}
                                onSeek={(fraction) => onSeek(fraction * duration)}
                                className="h-full min-h-16"
                            />
                            {sections.map((section, index) => (
                                <div
                                    key={index}
                                    className="pointer-events-none absolute inset-y-0 w-px bg-tint/15"
                                    style={{ left: `${duration > 0 ? (section.time / duration) * 100 : 0}%` }}
                                />
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function LaneButton({
    active,
    tone,
    onClick,
    children,
}: {
    active: boolean;
    tone: 'mute' | 'solo';
    onClick: () => void;
    children: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                'size-6 rounded-md text-[10px] font-bold transition',
                active
                    ? tone === 'mute'
                        ? 'bg-danger text-white'
                        : 'bg-gold text-on-accent'
                    : 'bg-tint/5 text-muted hover:bg-tint/10',
            )}
            title={tone === 'mute' ? 'Mute' : 'Solo'}
        >
            {children}
        </button>
    );
}
