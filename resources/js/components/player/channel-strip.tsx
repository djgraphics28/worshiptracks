import { memo, type ReactNode } from 'react';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { faderDb } from '@/lib/multitrack';
import { cn } from '@/lib/utils';
import type { Track } from '@/types';

export interface ChannelMix {
    volume: number;
    pan: number;
    mute: boolean;
    solo: boolean;
}

interface Props {
    track: Track;
    mix: ChannelMix;
    audible: boolean;
    meterRef: (element: HTMLDivElement | null) => void;
    onChange: (id: number, change: Partial<ChannelMix>) => void;
    /** The stem's waveform, running top to bottom, shown above the fader. */
    wave?: ReactNode;
}

export const ChannelStrip = memo(function ChannelStrip({ track, mix, audible, meterRef, onChange, wave }: Props) {
    const info = instrument(track.instrument);
    const panLabel = mix.pan === 0 ? 'C' : mix.pan < 0 ? `L${Math.abs(mix.pan)}` : `R${mix.pan}`;

    return (
        <div
            className={cn(
                'group relative flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-2xl border bg-gradient-to-b from-panel-2 to-panel px-2 pt-3 pb-2.5 transition pointer-coarse:w-28',
                audible ? 'border-line' : 'border-line opacity-55',
            )}
        >
            <span className="absolute inset-x-3 top-0 h-[3px] rounded-b-full" style={{ background: info.color }} />

            <div
                className="flex size-11 items-center justify-center rounded-xl"
                style={{ background: `${info.color}1f`, boxShadow: audible ? `0 0 18px ${info.color}33` : undefined }}
            >
                <InstrumentIcon name={track.instrument} className="size-6" />
            </div>
            <div className="w-full text-center">
                <p className="font-mono text-[10px] font-medium tracking-widest text-muted">{info.short}</p>
                <p className="truncate text-xs font-semibold" title={track.name}>
                    {track.name}
                </p>
            </div>

            {wave}

            <div className="flex h-44 items-stretch gap-2 py-1">
                <div className="relative w-1.5 overflow-hidden rounded-full bg-black/50 light:bg-tint/10">
                    <div
                        ref={meterRef}
                        className="absolute inset-x-0 bottom-0 rounded-full"
                        style={{
                            height: 'var(--level, 0%)',
                            background: 'linear-gradient(to top, #22c55e, #84cc16 60%, #facc15 85%, #ef4444)',
                        }}
                    />
                </div>
                <input
                    type="range"
                    min={0}
                    max={100}
                    value={mix.volume}
                    onChange={(event) => onChange(track.id, { volume: Number(event.target.value) })}
                    onDoubleClick={() => onChange(track.id, { volume: track.volume })}
                    className="fader vertical-fader h-full w-6"
                    style={{ ['--pct' as string]: `${mix.volume}%`, ['--fill' as string]: info.color }}
                    aria-label={`${track.name} volume`}
                    title="Double-click to reset"
                />
            </div>
            <p className="font-mono text-[10px] text-muted">{faderDb(mix.volume)} dB</p>

            <div className="w-full">
                <input
                    type="range"
                    min={-100}
                    max={100}
                    step={5}
                    value={mix.pan}
                    onChange={(event) => onChange(track.id, { pan: Number(event.target.value) })}
                    onDoubleClick={() => onChange(track.id, { pan: 0 })}
                    className="fader w-full"
                    style={{ ['--pct' as string]: `${(mix.pan + 100) / 2}%`, ['--fill' as string]: '#52525b' }}
                    aria-label={`${track.name} pan`}
                    title="Pan · double-click to centre"
                />
                <p className="text-center font-mono text-[10px] text-dim">{panLabel}</p>
            </div>

            <div className="grid w-full grid-cols-2 gap-1.5">
                <button
                    type="button"
                    onClick={() => onChange(track.id, { mute: !mix.mute })}
                    className={cn(
                        'h-8 rounded-lg text-xs font-bold transition',
                        mix.mute
                            ? 'bg-danger text-white shadow-[0_0_12px] shadow-danger/50'
                            : 'bg-tint/5 text-muted hover:bg-tint/10',
                    )}
                    title="Mute"
                >
                    M
                </button>
                <button
                    type="button"
                    onClick={() => onChange(track.id, { solo: !mix.solo })}
                    className={cn(
                        'h-8 rounded-lg text-xs font-bold transition',
                        mix.solo
                            ? 'bg-gold text-on-accent shadow-[0_0_12px] shadow-gold/50'
                            : 'bg-tint/5 text-muted hover:bg-tint/10',
                    )}
                    title="Solo"
                >
                    S
                </button>
            </div>
        </div>
    );
});
