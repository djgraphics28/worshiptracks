import { Link } from '@inertiajs/react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { Player } from '@/components/player/player';
import { SongArt } from '@/components/song-art';
import { Button } from '@/components/ui';
import AppLayout from '@/layouts/app-layout';
import type { KeyVersions, SongKey, SongSummary, Track } from '@/types';

interface Props {
    song: SongSummary;
    tracks: Track[];
    notes: string | null;
    canManage: boolean;
    keys: SongKey[];
    versions: KeyVersions;
}

export default function SongShow({ song, tracks, notes, canManage, keys, versions }: Props) {
    return (
        <AppLayout title={song.title} wide>
            <Link href="/songs" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
                <ArrowLeft className="size-4" /> Song Library
            </Link>
            <div className="mb-6 flex flex-wrap items-center gap-4">
                <SongArt title={song.title} color={song.color} className="size-20 text-2xl" />
                <div className="min-w-0 flex-1">
                    <h1 className="font-display text-3xl font-bold tracking-tight">{song.title}</h1>
                    <p className="text-muted">{song.artist ?? 'Unknown artist'}</p>
                </div>
                {canManage ? (
                    <Link href={`/songs/${song.id}/edit`}>
                        <Button tone="outline">
                            <Pencil className="size-4" /> Edit song &amp; stems
                        </Button>
                    </Link>
                ) : null}
            </div>
            <Player
                song={song}
                tracks={tracks}
                keys={keys}
                versions={versions}
                canManage={canManage}
                aside={
                    notes ? (
                        <div className="rounded-2xl border border-line bg-panel/80 p-4 xl:w-80">
                            <h3 className="mb-1 font-display font-semibold">Notes</h3>
                            <p className="text-sm whitespace-pre-line text-muted">{notes}</p>
                        </div>
                    ) : null
                }
            />
        </AppLayout>
    );
}
