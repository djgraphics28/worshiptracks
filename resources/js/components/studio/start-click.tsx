import { router } from '@inertiajs/react';
import { LoaderCircle, Metronome } from 'lucide-react';
import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import type { SongSummary } from '@/types';

/** For a song with no stems yet: a click track to record the band to, from scratch. */
export function StartFromScratch({ song }: { song: SongSummary }) {
    const [bpm, setBpm] = useState(String(song.bpm ?? 72));
    const [minutes, setMinutes] = useState('5');
    const [busy, setBusy] = useState(false);

    return (
        <div className="mx-auto mt-6 max-w-md rounded-xl border border-line bg-panel/60 p-4 text-left">
            <p className="mb-1 font-display font-semibold text-text">Or record it yourselves</p>
            <p className="mb-3 text-sm text-muted">
                Start with a click track at the song’s tempo ({song.timeSignature}), then record each part to it.
            </p>
            <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    setBusy(true);
                    router.post(
                        `/songs/${song.id}/click`,
                        { bpm: Number(bpm), minutes: Number(minutes) },
                        { preserveScroll: true, onFinish: () => setBusy(false) },
                    );
                }}
            >
                <label className="block w-24 space-y-1">
                    <span className="text-xs font-semibold text-muted">BPM</span>
                    <Input
                        type="number"
                        min={30}
                        max={300}
                        required
                        value={bpm}
                        onChange={(event) => setBpm(event.target.value)}
                    />
                </label>
                <label className="block w-24 space-y-1">
                    <span className="text-xs font-semibold text-muted">Minutes</span>
                    <Input
                        type="number"
                        min={1}
                        max={20}
                        required
                        value={minutes}
                        onChange={(event) => setMinutes(event.target.value)}
                    />
                </label>
                <Button type="submit" disabled={busy}>
                    {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Metronome className="size-4" />} Make a
                    click track
                </Button>
            </form>
        </div>
    );
}
