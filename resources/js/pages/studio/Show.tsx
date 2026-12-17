import { Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import { SongArt } from '@/components/song-art';
import { StartFromScratch } from '@/components/studio/start-click';
import { Workspace } from '@/components/studio/workspace';
import AppLayout from '@/layouts/app-layout';
import { tracksKey } from '@/lib/now-playing';
import type { SongSummary, Track } from '@/types';

export default function StudioShow({ song, tracks }: { song: SongSummary; tracks: Track[] }) {
    return (
        <AppLayout title={`Studio · ${song.title}`} wide>
            <Link
                href="/studio"
                className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text pointer-coarse:mb-0 pointer-coarse:min-h-11"
            >
                <ArrowLeft className="size-4" /> Studio
            </Link>
            <div className="mb-4 flex items-center gap-3">
                <SongArt title={song.title} color={song.color} className="size-12 text-base" />
                <div className="min-w-0">
                    <h1 className="truncate font-display text-2xl font-bold tracking-tight">
                        {song.title}
                        {song.versionName ? (
                            <span className="ml-2 align-middle text-sm font-semibold text-gold">
                                {song.versionName}
                            </span>
                        ) : null}
                    </h1>
                    <p className="text-sm text-muted">{song.artist ?? 'Unknown artist'}</p>
                </div>
            </div>
            {tracks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">
                    This song has nothing to record to yet.
                    <StartFromScratch song={song} />
                </div>
            ) : (
                <Workspace key={tracksKey(tracks)} song={song} tracks={tracks} />
            )}
        </AppLayout>
    );
}
