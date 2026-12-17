import { Link, router } from '@inertiajs/react';
import { AlertTriangle, ArrowLeft, Copy, Info, LoaderCircle, Pencil, RotateCcw, Scissors } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Player } from '@/components/player/player';
import { DeleteSongButton } from '@/components/delete-song-button';
import { SongArt } from '@/components/song-art';
import { SPLIT_ON_THE_MAC } from '@/components/song-split';
import { Button } from '@/components/ui';
import AppLayout from '@/layouts/app-layout';
import type { KeyVersions, SongChart, SongKey, SongSummary, SplitSummary, Track } from '@/types';

interface Props {
    song: SongSummary;
    tracks: Track[];
    /** The chords and lyrics, shown following the song as it plays. */
    chart: SongChart | null;
    notes: string | null;
    canManage: boolean;
    /** Whether the user's role deletes songs, or this is their own version. */
    canDelete: boolean;
    /** Whether the user's role lets them record their own versions. */
    canRecord: boolean;
    keys: SongKey[];
    versions: KeyVersions;
    split: SplitSummary | null;
    /** Whether this server can split songs: only the church Mac has Demucs. */
    splitsHere: boolean;
    /** The song this is someone's own version of. */
    original: { id: number; title: string; versionName: string | null } | null;
    /** Team members' own versions of this song. */
    songVersions: { id: number; name: string | null; mine: boolean }[];
}

export default function SongShow({
    song,
    tracks,
    chart,
    notes,
    canManage,
    canDelete,
    canRecord,
    keys,
    versions,
    split,
    splitsHere,
    original,
    songVersions,
}: Props) {
    const splitting = split?.status === 'splitting';
    const [copying, setCopying] = useState(false);
    const mine = songVersions.find((version) => version.mine);
    const ownVersion = song.basedOn != null && canManage;

    useEffect(() => {
        if (!splitting) return;
        const timer = setInterval(() => router.reload({ only: ['song', 'tracks', 'split', 'versions'] }), 4000);
        return () => clearInterval(timer);
    }, [splitting]);

    const player = (
        <Player
            song={song}
            tracks={tracks}
            keys={keys}
            versions={versions}
            canManage={canManage}
            canRecord={canManage}
            chart={chart}
            aside={
                notes ? (
                    <div className="rounded-2xl border border-line bg-panel/80 p-4 xl:w-80">
                        <h3 className="mb-1 font-display font-semibold">Notes</h3>
                        <p className="text-sm whitespace-pre-line text-muted">{notes}</p>
                    </div>
                ) : null
            }
        />
    );

    return (
        <AppLayout title={song.title} wide>
            <Link
                href="/songs"
                className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text pointer-coarse:mb-1 pointer-coarse:min-h-11"
            >
                <ArrowLeft className="size-4" /> Song Library
            </Link>
            <div className="mb-6 flex flex-wrap items-center gap-4">
                <SongArt title={song.title} color={song.color} className="size-20 text-2xl" />
                <div className="min-w-64 flex-1">
                    <h1 className="font-display text-3xl font-bold tracking-tight">
                        {song.title}
                        {song.versionName ? (
                            <span className="ml-3 align-middle text-base font-semibold text-gold">
                                {song.versionName}
                            </span>
                        ) : null}
                    </h1>
                    <p className="text-muted">
                        {song.artist ?? 'Unknown artist'}
                        {original ? (
                            <>
                                {' · '}
                                <Link href={`/songs/${original.id}`} className="underline hover:text-text">
                                    based on {original.versionName ? `${original.versionName} of ` : 'the '}“
                                    {original.title}”
                                </Link>
                            </>
                        ) : null}
                    </p>
                    {songVersions.length > 0 ? (
                        <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
                            Versions:
                            {songVersions.map((version) => (
                                <Link
                                    key={version.id}
                                    href={`/songs/${version.id}`}
                                    className="text-gold hover:underline"
                                >
                                    {version.mine ? 'Your version' : version.name}
                                </Link>
                            ))}
                        </p>
                    ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {ownVersion || !canRecord ? null : mine ? (
                        <Link href={`/songs/${mine.id}`}>
                            <Button tone="outline">
                                <Copy className="size-4" /> Open my version
                            </Button>
                        </Link>
                    ) : (
                        <Button
                            tone="outline"
                            disabled={copying || splitting}
                            title="Make a copy of this song that is yours, to record your own parts into"
                            onClick={() => {
                                setCopying(true);
                                router.post(`/songs/${song.id}/versions`, {}, { onFinish: () => setCopying(false) });
                            }}
                        >
                            {copying ? <LoaderCircle className="size-4 animate-spin" /> : <Copy className="size-4" />}{' '}
                            Make my version
                        </Button>
                    )}
                    {canManage ? (
                        <Link href={`/songs/${song.id}/edit`}>
                            <Button tone="outline">
                                <Pencil className="size-4" /> Edit song &amp; stems
                            </Button>
                        </Link>
                    ) : null}
                    {canDelete ? <DeleteSongButton song={song} /> : null}
                </div>
            </div>
            {split && split.status !== 'split' ? (
                <SplitStatus songId={song.id} split={split} canManage={canManage} splitsHere={splitsHere} />
            ) : (
                <>
                    {split?.note ? (
                        <p className="mb-4 flex items-start gap-2 rounded-xl border border-line bg-panel/60 px-4 py-3 text-sm text-muted">
                            <Info className="mt-0.5 size-4 shrink-0 text-primary-2" />
                            <span>These stems were split from a recording. {split.note}</span>
                        </p>
                    ) : null}
                    {player}
                </>
            )}
        </AppLayout>
    );
}

function SplitStatus({
    songId,
    split,
    canManage,
    splitsHere,
}: {
    songId: number;
    split: SplitSummary;
    canManage: boolean;
    splitsHere: boolean;
}) {
    if (split.status === 'failed') {
        return (
            <div className="rounded-2xl border border-danger/40 bg-danger/10 p-6">
                <p className="flex items-center gap-2 font-display font-semibold text-danger">
                    <AlertTriangle className="size-5" /> Splitting this song didn’t work
                </p>
                <p className="mt-2 text-sm text-muted">{splitsHere ? split.error : SPLIT_ON_THE_MAC}</p>
                {canManage ? (
                    <Button
                        tone="outline"
                        className="mt-4"
                        onClick={() => router.put(`/songs/${songId}/split`, {}, { preserveScroll: true })}
                    >
                        <RotateCcw className="size-4" /> Try again
                    </Button>
                ) : null}
            </div>
        );
    }
    return (
        <div className="flex flex-col items-center rounded-2xl border border-line bg-panel/80 px-6 py-14 text-center">
            <div className="relative mb-4">
                <Scissors className="size-10 text-primary-2" />
                <LoaderCircle className="absolute -right-3 -bottom-3 size-5 animate-spin text-gold" />
            </div>
            <p className="font-display text-lg font-semibold">Splitting into stems…</p>
            <p className="mt-2 max-w-sm text-sm text-muted">
                Separating drums, bass, guitar, keys and vocals. It takes about two minutes for a song, longer if others
                are waiting. You can leave this page; the song will be ready in the library.
            </p>
        </div>
    );
}
