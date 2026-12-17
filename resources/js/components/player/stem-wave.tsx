import { useEffect, useRef, type MouseEvent } from 'react';
import { inkFor, useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface Props {
    peaks: Float32Array | null;
    color: string;
    vertical?: boolean;
    dimmed?: boolean;
    /** Receives the element whose `--p` (0%–100%) the player sets as the song plays. */
    progressRef: (element: HTMLDivElement | null) => void;
    /** Called with the clicked spot, 0–1 through the song. */
    onSeek: (fraction: number) => void;
    className?: string;
}

/**
 * One stem's waveform as bars: the part already played is lit, the rest dim. Horizontal
 * waves run left to right; vertical ones top to bottom.
 */
export function StemWave({ peaks, color, vertical = false, dimmed = false, progressRef, onSeek, className }: Props) {
    const restRef = useRef<HTMLCanvasElement>(null);
    const playedRef = useRef<HTMLCanvasElement>(null);
    const { light } = useTheme();
    const ink = inkFor(color, light);

    useEffect(() => {
        const canvases = [restRef.current, playedRef.current];
        if (!peaks || canvases.some((canvas) => !canvas)) return;
        const draw = () => {
            canvases.forEach((canvas, index) => {
                if (canvas) drawBars(canvas, peaks, index === 0 ? `${ink}55` : ink, vertical);
            });
        };
        draw();
        const observer = new ResizeObserver(draw);
        observer.observe(restRef.current as HTMLCanvasElement);
        return () => observer.disconnect();
    }, [peaks, ink, vertical]);

    const seek = (event: MouseEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const fraction = vertical ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width;
        onSeek(Math.max(0, Math.min(1, fraction)));
    };

    return (
        <div
            ref={progressRef}
            onClick={seek}
            className={cn(
                'relative cursor-pointer overflow-hidden rounded-lg bg-black/40 transition-opacity light:bg-tint/5',
                dimmed && 'opacity-40',
                className,
            )}
            style={{ ['--p' as string]: '0%' }}
        >
            {peaks ? (
                <>
                    <canvas ref={restRef} className="absolute inset-0 h-full w-full" />
                    <div
                        className="absolute inset-0"
                        style={{
                            clipPath: vertical
                                ? 'inset(0 0 calc(100% - var(--p)) 0)'
                                : 'inset(0 calc(100% - var(--p)) 0 0)',
                        }}
                    >
                        <canvas ref={playedRef} className="absolute inset-0 h-full w-full" />
                    </div>
                    <div
                        className={cn(
                            'pointer-events-none absolute bg-gold shadow-[0_0_8px] shadow-gold',
                            vertical ? 'inset-x-0 h-0.5' : 'inset-y-0 w-0.5',
                        )}
                        style={vertical ? { top: 'var(--p)' } : { left: 'var(--p)' }}
                    />
                </>
            ) : (
                <div className="absolute inset-0 animate-pulse bg-tint/[0.04]" />
            )}
        </div>
    );
}

function drawBars(canvas: HTMLCanvasElement, peaks: Float32Array, color: string, vertical: boolean) {
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(ratio, ratio);
    context.fillStyle = color;

    const along = vertical ? height : width;
    const across = vertical ? width : height;
    const bars = Math.floor(along / 3);
    for (let i = 0; i < bars; i++) {
        const peak = peaks[Math.floor((i / bars) * peaks.length)] ?? 0;
        const size = Math.max(1, peak * (across - 4));
        const offset = (across - size) / 2;
        if (vertical) context.fillRect(offset, i * 3, size, 2);
        else context.fillRect(i * 3, offset, 2, size);
    }
}
