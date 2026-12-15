import { songColor } from '@/lib/utils';
import { cn } from '@/lib/utils';

/** A square "album cover" made from the song's colour and initials. */
export function SongArt({ title, color, className }: { title: string; color: string; className?: string }) {
    const hex = songColor(color);
    const initials = title
        .replace(/\(.*?\)/g, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();

    return (
        <div
            className={cn(
                'relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl font-display font-bold text-white',
                className,
            )}
            style={{ background: `linear-gradient(135deg, ${hex}, ${hex}55 70%, #0b0d12)` }}
        >
            <svg
                className="absolute inset-0 h-full w-full opacity-30"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden
            >
                {Array.from({ length: 14 }, (_, i) => {
                    const h = 20 + ((i * 37 + title.length * 13) % 60);
                    return <rect key={i} x={i * 7 + 2} y={100 - h} width="4" height={h} rx="2" fill="white" />;
                })}
            </svg>
            <span className="relative drop-shadow">{initials}</span>
        </div>
    );
}
