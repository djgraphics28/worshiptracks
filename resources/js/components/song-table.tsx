import { router } from '@inertiajs/react';
import { ArrowDown, ArrowUp, LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DeleteSongIcon } from '@/components/delete-song-button';
import { SongArt } from '@/components/song-art';
import { InstrumentIcon } from '@/lib/instruments';
import { cn } from '@/lib/utils';
import type { SongSummary } from '@/types';

type Column = 'title' | 'artist' | 'key' | 'bpm' | 'timeSignature' | 'trackCount';

const COLUMNS: { key: Column; label: string; className?: string }[] = [
    { key: 'title', label: 'Song' },
    { key: 'artist', label: 'Artist', className: 'hidden md:table-cell' },
    { key: 'key', label: 'Key' },
    { key: 'bpm', label: 'BPM' },
    { key: 'timeSignature', label: 'Time', className: 'hidden sm:table-cell' },
    { key: 'trackCount', label: 'Stems', className: 'hidden xl:table-cell' },
];

/**
 * The library as a sortable table: one song a row, for scanning keys and tempos at a glance. The
 * songs in `deletable` get a delete button at the end of their row.
 */
export function SongTable({ songs, deletable = [] }: { songs: SongSummary[]; deletable?: number[] }) {
    const deletes = deletable.length > 0;
    const [sort, setSort] = useState<{ column: Column; descending: boolean }>({ column: 'title', descending: false });

    const sorted = useMemo(() => {
        const value = (song: SongSummary) => song[sort.column] ?? null;
        return [...songs].sort((a, b) => {
            const left = value(a);
            const right = value(b);
            if (left === right) return a.title.localeCompare(b.title);
            if (left === null) return 1;
            if (right === null) return -1;
            const order =
                typeof left === 'number' && typeof right === 'number'
                    ? left - right
                    : String(left).localeCompare(String(right), undefined, { numeric: true });
            return sort.descending ? -order : order;
        });
    }, [songs, sort]);

    return (
        <div className="relative overflow-x-auto rounded-2xl border border-line bg-panel/80">
            <table className="w-full text-sm">
                <thead>
                    <tr className="border-b border-line text-left text-xs tracking-wide text-dim uppercase">
                        {COLUMNS.map((column) => {
                            const active = sort.column === column.key;
                            return (
                                <th key={column.key} className={cn('px-3 py-2.5 font-semibold', column.className)}>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setSort({
                                                column: column.key,
                                                descending: active ? !sort.descending : false,
                                            })
                                        }
                                        className={cn(
                                            'inline-flex items-center gap-1 uppercase transition hover:text-text',
                                            active && 'text-text',
                                        )}
                                        aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}
                                    >
                                        {column.label}
                                        {active ? (
                                            sort.descending ? (
                                                <ArrowDown className="size-3" />
                                            ) : (
                                                <ArrowUp className="size-3" />
                                            )
                                        ) : null}
                                    </button>
                                </th>
                            );
                        })}
                        {deletes ? (
                            <th className="w-12 px-3 py-2.5">
                                <span className="sr-only">Delete</span>
                            </th>
                        ) : null}
                    </tr>
                </thead>
                <tbody>
                    {sorted.map((song) => (
                        <tr
                            key={song.id}
                            onClick={() => router.visit(`/songs/${song.id}`)}
                            className="cursor-pointer border-b border-line/60 transition last:border-0 hover:bg-tint/5"
                        >
                            <td className="px-3 py-2">
                                <a
                                    href={`/songs/${song.id}`}
                                    onClick={(event) => event.preventDefault()}
                                    className="flex min-w-0 items-center gap-3"
                                >
                                    <SongArt
                                        title={song.title}
                                        color={song.color}
                                        className="size-9 shrink-0 text-xs"
                                    />
                                    <span className="min-w-0">
                                        <span className="block truncate font-semibold">
                                            {song.title}
                                            {song.versionName ? (
                                                <span className="ml-2 text-xs font-medium text-gold">
                                                    {song.versionName}
                                                </span>
                                            ) : null}
                                        </span>
                                        <span className="block truncate text-xs text-muted md:hidden">
                                            {song.artist ?? 'Unknown artist'}
                                        </span>
                                    </span>
                                </a>
                            </td>
                            <td className="hidden px-3 py-2 text-muted md:table-cell">
                                {song.artist ?? <span className="text-dim">Unknown</span>}
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#a78bfa] light:text-[#6d28d9]">
                                {song.key ?? '—'}
                            </td>
                            <td className="px-3 py-2 font-mono text-[#22d3ee] tabular-nums light:text-[#0e7490]">
                                {song.bpm ?? '—'}
                            </td>
                            <td className="hidden px-3 py-2 text-muted sm:table-cell">{song.timeSignature}</td>
                            <td className="hidden px-3 py-2 xl:table-cell">
                                {song.split?.status === 'splitting' ? (
                                    <span className="flex items-center gap-1 text-xs font-semibold text-gold">
                                        <LoaderCircle className="size-3.5 animate-spin" /> Splitting…
                                    </span>
                                ) : song.split?.status === 'failed' ? (
                                    <span className="text-xs font-semibold text-danger">Split failed</span>
                                ) : song.trackCount === 0 ? (
                                    <span className="text-xs text-dim">No stems yet</span>
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <span className="w-5 text-right font-mono text-muted tabular-nums">
                                            {song.trackCount}
                                        </span>
                                        <span className="flex gap-1">
                                            {Array.from(new Set(song.instruments))
                                                .slice(0, 8)
                                                .map((key) => (
                                                    <span
                                                        key={key}
                                                        className="flex size-6 items-center justify-center rounded-md bg-tint/5"
                                                    >
                                                        <InstrumentIcon name={key} className="size-3" />
                                                    </span>
                                                ))}
                                        </span>
                                    </span>
                                )}
                            </td>
                            {deletes ? (
                                <td className="px-3 py-2">
                                    {deletable.includes(song.id) ? <DeleteSongIcon song={song} /> : null}
                                </td>
                            ) : null}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
