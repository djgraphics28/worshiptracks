import { Link } from '@inertiajs/react';
import { Play } from 'lucide-react';
import { SongArt } from '@/components/song-art';
import { Badge } from '@/components/ui';
import { InstrumentIcon } from '@/lib/instruments';
import type { SongSummary } from '@/types';

export function SongRow({ song, index, covered }: { song: SongSummary; index?: number; covered?: string[] }) {
    return (
        <Link
            href={`/songs/${song.id}`}
            className="group flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-tint/5"
        >
            {index !== undefined ? (
                <span className="w-5 text-right font-mono text-sm text-dim">{index + 1}</span>
            ) : null}
            <div className="relative">
                <SongArt title={song.title} color={song.color} className="size-11 text-sm" />
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50 opacity-0 transition group-hover:opacity-100">
                    <Play className="size-4 fill-white text-white" />
                </span>
            </div>
            <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                    {song.title}
                    {song.versionName ? (
                        <span className="ml-2 text-xs font-medium text-gold">{song.versionName}</span>
                    ) : null}
                </p>
                <p className="truncate text-xs text-muted">{song.artist ?? 'Unknown artist'}</p>
            </div>
            <div className="hidden gap-1 sm:flex">
                {Array.from(new Set(song.instruments)).map((key) => (
                    <span
                        key={key}
                        className="flex size-7 items-center justify-center rounded-lg"
                        style={{
                            background: covered?.includes(key)
                                ? 'rgb(251 191 36 / 0.18)'
                                : 'color-mix(in srgb, var(--color-tint) 4%, transparent)',
                        }}
                    >
                        <InstrumentIcon name={key} className="size-3.5" />
                    </span>
                ))}
            </div>
            <div className="flex shrink-0 gap-1">
                {song.key ? <Badge color="#a78bfa">{song.key}</Badge> : null}
                {song.bpm ? <Badge color="#22d3ee">{song.bpm}</Badge> : null}
            </div>
        </Link>
    );
}
