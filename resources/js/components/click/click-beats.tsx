import { useEffect, useMemo, useRef } from 'react';
import { beatAt, clickTiming, type ClickTrack } from '@/lib/click';
import { cn } from '@/lib/utils';

interface Props {
    click: ClickTrack;
    /** Seconds into the click now, or null while it's stopped. */
    position: () => number | null;
    /** `lg` adds the big beat number for the stage: the beat of the bar, or a countdown during the count-in. */
    size?: 'sm' | 'lg';
    /** Shown while a click that plays until stopped is going, since its bars repeat. */
    loopLabel?: string;
    className?: string;
}

/** The click you can see: a light for each beat of the bar, in step with what plays. */
export function ClickBeats({ click, position, size = 'sm', loopLabel = 'Until you stop it', className }: Props) {
    const timing = useMemo(() => clickTiming(click), [click]);
    const dots = useRef<(HTMLSpanElement | null)[]>([]);
    const number = useRef<HTMLSpanElement>(null);
    const label = useRef<HTMLSpanElement>(null);
    const big = size === 'lg';
    dots.current.length = timing.beats;

    useEffect(() => {
        let frame = 0;
        const draw = () => {
            const at = position();
            const where = at === null ? null : beatAt(timing, at);
            dots.current.forEach((dot, index) => {
                if (!dot) return;
                dot.dataset.state = !where || where.beat !== index ? 'idle' : where.phase < 0.18 ? 'hit' : 'on';
                dot.dataset.count = where?.counting ? 'true' : 'false';
            });
            if (number.current) {
                number.current.dataset.count = where?.counting ? 'true' : 'false';
                number.current.textContent = !where
                    ? '·'
                    : where.counting
                      ? String(click.countIn * timing.beats - (where.bar * timing.beats + where.beat))
                      : String(where.beat + 1);
            }
            if (label.current) {
                label.current.textContent = !where
                    ? 'Ready'
                    : where.counting
                      ? 'Count-in'
                      : click.bars === null
                        ? loopLabel
                        : `Bar ${Math.min(where.bar + 1, click.bars)} of ${click.bars}`;
            }
            frame = requestAnimationFrame(draw);
        };
        frame = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(frame);
    }, [timing, position, click.countIn, click.bars, loopLabel]);

    return (
        <div className={cn('flex flex-col items-center', big ? 'gap-4' : 'gap-2', className)}>
            {big ? (
                <span
                    ref={number}
                    className="font-display text-7xl leading-none font-bold text-text tabular-nums data-[count=true]:text-gold sm:text-8xl"
                    aria-hidden
                >
                    ·
                </span>
            ) : null}
            <div className={cn('flex flex-wrap items-center justify-center', big ? 'gap-3' : 'gap-1.5')}>
                {Array.from({ length: timing.beats }, (_, index) => (
                    <span
                        key={index}
                        ref={(element) => {
                            dots.current[index] = element;
                        }}
                        data-state="idle"
                        className={cn(
                            'rounded-full bg-tint/15 transition-[transform,background-color] duration-75',
                            'data-[state=on]:bg-live/60 data-[state=hit]:scale-125 data-[state=hit]:bg-live',
                            'data-[count=true]:data-[state=on]:bg-gold/60 data-[count=true]:data-[state=hit]:bg-gold',
                            big ? 'size-6 sm:size-8' : 'size-3',
                            index === 0 && click.accent && (big ? 'ring-4 ring-tint/20' : 'ring-2 ring-tint/20'),
                        )}
                    />
                ))}
            </div>
            <span
                ref={label}
                className={cn(
                    'font-bold tracking-widest text-muted uppercase',
                    big ? 'text-xs sm:text-sm' : 'text-[10px]',
                )}
            >
                Ready
            </span>
        </div>
    );
}
