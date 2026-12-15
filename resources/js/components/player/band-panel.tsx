import { Headphones, UserCheck } from 'lucide-react';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { cn } from '@/lib/utils';

interface Props {
    parts: string[];
    covered: Set<string>;
    cuesOn: boolean;
    split: boolean;
    onToggle: (part: string) => void;
    onAll: (covered: boolean) => void;
    onCues: () => void;
    onSplit: () => void;
}

/**
 * "Who's here today?": each part is either played live by someone in the band,
 * or covered by the track when that player is away.
 */
export function BandPanel({ parts, covered, cuesOn, split, onToggle, onAll, onCues, onSplit }: Props) {
    return (
        <div className="rounded-2xl border border-line bg-panel/80 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="font-display font-semibold">Who's playing today?</h3>
                    <p className="text-xs text-muted">
                        Tap a part when its player is <span className="font-semibold text-gold">absent</span>: the track
                        will cover it.
                    </p>
                </div>
                <div className="flex gap-1.5">
                    <button
                        type="button"
                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-muted hover:bg-white/5 hover:text-text"
                        onClick={() => onAll(false)}
                    >
                        Full band
                    </button>
                    <button
                        type="button"
                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-muted hover:bg-white/5 hover:text-text"
                        onClick={() => onAll(true)}
                    >
                        All tracks
                    </button>
                </div>
            </div>

            <div className="flex flex-wrap gap-2">
                {parts.map((part) => {
                    const info = instrument(part);
                    const onTrack = covered.has(part);
                    return (
                        <button
                            key={part}
                            type="button"
                            onClick={() => onToggle(part)}
                            className={cn(
                                'group flex items-center gap-2.5 rounded-xl border py-2 pr-3 pl-2 text-left transition',
                                onTrack ? 'border-gold/60 bg-gold/10' : 'border-line bg-panel-2 hover:border-white/20',
                            )}
                        >
                            <span
                                className="flex size-9 items-center justify-center rounded-lg"
                                style={{ background: `${info.color}22` }}
                            >
                                <InstrumentIcon name={part} className="size-5" />
                            </span>
                            <span>
                                <span className="block text-sm leading-tight font-semibold">{info.label}</span>
                                <span
                                    className={cn(
                                        'block text-[11px] font-bold tracking-wide uppercase',
                                        onTrack ? 'text-gold' : 'text-live',
                                    )}
                                >
                                    {onTrack ? '▶ Track plays' : '● Live player'}
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>

            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                <button
                    type="button"
                    onClick={onCues}
                    className={cn(
                        'flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        cuesOn ? 'bg-white/10 text-text' : 'bg-white/5 text-dim line-through',
                    )}
                >
                    <UserCheck className="size-3.5" /> Click &amp; guide {cuesOn ? 'on' : 'off'}
                </button>
                <button
                    type="button"
                    onClick={onSplit}
                    className={cn(
                        'flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        split
                            ? 'bg-primary/20 text-primary-2 ring-1 ring-primary/40'
                            : 'bg-white/5 text-muted hover:text-text',
                    )}
                    title="Sends click and guide to the left output only (band in-ears) and the music to the right (front of house)."
                >
                    <Headphones className="size-3.5" /> In-ear split {split ? 'on: click left, music right' : 'off'}
                </button>
            </div>
        </div>
    );
}
