import { Trash } from 'lucide-react';
import { confirmDialog, deleteVisit } from '@/components/confirm-dialog';
import { Button } from '@/components/ui';
import * as nowPlaying from '@/lib/now-playing';
import { cn } from '@/lib/utils';

interface DeletableSong {
    id: number;
    title: string;
}

/** Asks first, then deletes the song with all its stems and goes to the library. */
function deleteSong(song: DeletableSong) {
    return confirmDialog({
        title: `Delete “${song.title}”?`,
        message:
            'Its stems and prepared keys are deleted for the whole team, and it’s taken out of every setlist. Members’ own versions stay. This can’t be undone.',
        confirmLabel: 'Delete song',
        busyLabel: 'Deleting…',
        action: () =>
            deleteVisit(`/songs/${song.id}`, {
                preserveScroll: window.location.pathname === '/songs',
                onSuccess: () => {
                    if (nowPlaying.current()?.song.id === song.id) nowPlaying.close();
                },
            }),
    });
}

export function DeleteSongButton({ song }: { song: DeletableSong }) {
    return (
        <Button tone="danger" onClick={() => void deleteSong(song)}>
            <Trash className="size-4" /> Delete song
        </Button>
    );
}

/** A small delete button on a song in the library, which doesn't open the song. */
export function DeleteSongIcon({ song, className }: { song: DeletableSong; className?: string }) {
    return (
        <button
            type="button"
            title={`Delete “${song.title}”`}
            aria-label={`Delete ${song.title}`}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void deleteSong(song);
            }}
            className={cn(
                'flex size-8 items-center justify-center rounded-lg text-dim transition hover:bg-danger/15 hover:text-danger',
                className,
            )}
        >
            <Trash className="size-4" />
        </button>
    );
}
