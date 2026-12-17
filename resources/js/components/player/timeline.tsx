import { useEffect, useRef, type RefObject } from 'react';
import { formatTime, songColor } from '@/lib/utils';
import { cn } from '@/lib/utils';
import type { Section } from '@/types';

interface Props {
    duration: number;
    sections: Section[];
    peaks: Float32Array | null;
    color: string;
    activeSection: number;
    loopSection: number | null;
    playheadRef: RefObject<HTMLDivElement | null>;
    onSeek: (seconds: number) => void;
}

const SECTION_TINTS = ['#8b5cf6', '#0ea5e9', '#f59e0b', '#10b981', '#f43f5e', '#6366f1', '#14b8a6', '#f97316'];

export function sectionTint(name: string) {
    const base = name.replace(/\s*\d+$/, '').toLowerCase();
    let hash = 0;
    for (const char of base) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return SECTION_TINTS[hash % SECTION_TINTS.length];
}

export function Timeline({ duration, sections, peaks, color, activeSection, loopSection, playheadRef, onSeek }: Props) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const hex = songColor(color);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !peaks) return;
        const draw = () => {
            const ratio = window.devicePixelRatio || 1;
            const width = canvas.clientWidth;
            const height = canvas.clientHeight;
            canvas.width = width * ratio;
            canvas.height = height * ratio;
            const context = canvas.getContext('2d');
            if (!context) return;
            context.scale(ratio, ratio);
            context.clearRect(0, 0, width, height);
            const gradient = context.createLinearGradient(0, 0, 0, height);
            gradient.addColorStop(0, hex);
            gradient.addColorStop(1, `${hex}55`);
            context.fillStyle = gradient;
            const bars = Math.floor(width / 3);
            for (let i = 0; i < bars; i++) {
                const peak = peaks[Math.floor((i / bars) * peaks.length)] ?? 0;
                const h = Math.max(1.5, peak * (height - 4));
                context.fillRect(i * 3, (height - h) / 2, 2, h);
            }
        };
        draw();
        const observer = new ResizeObserver(draw);
        observer.observe(canvas);
        return () => observer.disconnect();
    }, [peaks, hex]);

    const seekFrom = (event: React.MouseEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        onSeek(((event.clientX - rect.left) / rect.width) * duration);
    };

    return (
        <div className="space-y-2">
            <div className="flex h-9 gap-1 pointer-coarse:h-11">
                {sections.length === 0 ? (
                    <div className="flex flex-1 items-center rounded-lg border border-dashed border-line px-3 text-xs text-dim">
                        No section markers yet
                    </div>
                ) : (
                    sections.map((section, index) => {
                        const end = sections[index + 1]?.time ?? duration;
                        const width = duration > 0 ? ((end - section.time) / duration) * 100 : 0;
                        const tint = sectionTint(section.name);
                        const active = index === activeSection;
                        return (
                            <button
                                key={`${section.name}-${index}`}
                                type="button"
                                onClick={() => onSeek(section.time)}
                                className={cn(
                                    'relative min-w-0 overflow-hidden rounded-lg px-2 text-left text-[11px] font-bold tracking-wide uppercase transition',
                                    active ? 'text-white' : 'text-text/70 hover:text-text',
                                )}
                                style={{
                                    width: `${width}%`,
                                    background: active ? tint : `${tint}33`,
                                    boxShadow: active ? `0 0 20px ${tint}66` : undefined,
                                    outline: loopSection === index ? '2px solid var(--color-gold)' : undefined,
                                }}
                                title={`${section.name} · ${formatTime(section.time)} (press ${index + 1})`}
                            >
                                <span className="block truncate">
                                    <span className="mr-1 font-mono opacity-60">{index + 1}</span>
                                    {section.name}
                                </span>
                            </button>
                        );
                    })
                )}
            </div>

            <div
                className="relative h-20 cursor-pointer overflow-hidden rounded-xl border border-line bg-black/40 light:bg-tint/5"
                onClick={seekFrom}
            >
                {sections.map((section, index) => (
                    <div
                        key={index}
                        className="absolute inset-y-0 w-px bg-tint/15"
                        style={{ left: `${duration > 0 ? (section.time / duration) * 100 : 0}%` }}
                    />
                ))}
                {peaks ? (
                    <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
                ) : (
                    <div className="absolute inset-0 animate-pulse bg-tint/[0.03]" />
                )}
                <div
                    ref={playheadRef}
                    className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-gold shadow-[0_0_10px] shadow-gold"
                >
                    <span className="absolute -top-0 -left-[5px] size-3 rotate-45 bg-gold" />
                </div>
            </div>
        </div>
    );
}
