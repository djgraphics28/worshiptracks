import { Metronome } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The tile a click track shows where a song shows its art: a metronome over an even beat. */
export function ClickArt({ className }: { className?: string }) {
    return (
        <div
            className={cn(
                'relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl text-white',
                className,
            )}
            style={{ background: 'linear-gradient(135deg, #64748b, #47556988 70%, #0b0d12)' }}
            aria-hidden
        >
            <svg className="absolute inset-0 h-full w-full opacity-25" viewBox="0 0 100 100" preserveAspectRatio="none">
                {Array.from({ length: 8 }, (_, i) => (
                    <rect
                        key={i}
                        x={i * 12.5 + 4}
                        y={i % 4 === 0 ? 30 : 55}
                        width="4"
                        height={i % 4 === 0 ? 70 : 45}
                        rx="2"
                        fill="white"
                    />
                ))}
            </svg>
            <Metronome className="relative size-1/2 drop-shadow" />
        </div>
    );
}
