import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui';
import { instrument } from '@/lib/instruments';
import { formatDate } from '@/lib/utils';

interface PrintedSong {
    id: number;
    title: string;
    artist: string | null;
    key: string | null;
    bpm: number | null;
    timeSignature: string;
    sections: string[];
    notes: string | null;
}

interface Props {
    setlist: { id: number; title: string; serviceOn: string; notes: string | null; covered: string[] };
    songs: PrintedSong[];
}

/** A plain running order for the band to print or save as PDF. */
export default function SetlistPrint({ setlist, songs }: Props) {
    const date = formatDate(setlist.serviceOn, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    return (
        <div className="min-h-dvh bg-white text-black print:min-h-0">
            <Head title={`${setlist.title} – running order`} />
            <div className="mx-auto max-w-3xl px-safe-8 pt-safe-8 pb-safe-8 print:p-0">
                <div className="mb-6 flex items-center justify-between gap-3 print:hidden">
                    <Link
                        href={`/setlists/${setlist.id}`}
                        className="inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-black pointer-coarse:min-h-11"
                    >
                        <ArrowLeft className="size-4" /> Back to the setlist
                    </Link>
                    <Button onClick={() => window.print()}>
                        <Printer className="size-4" /> Print or save as PDF
                    </Button>
                </div>

                <header className="border-b-2 border-black pb-3">
                    <h1 className="text-3xl font-bold">{setlist.title}</h1>
                    <p className="mt-1 text-neutral-600">{date}</p>
                    {setlist.covered.length > 0 ? (
                        <p className="mt-2 text-sm">
                            <b>Tracks cover:</b> {setlist.covered.map((key) => instrument(key).label).join(', ')}
                        </p>
                    ) : null}
                    {setlist.notes ? <p className="mt-2 text-sm whitespace-pre-line">{setlist.notes}</p> : null}
                </header>

                {songs.length === 0 ? (
                    <p className="mt-6 text-neutral-600">No songs in this setlist yet.</p>
                ) : (
                    <ol className="mt-2">
                        {songs.map((song, index) => (
                            <li
                                key={`${song.id}-${index}`}
                                className="break-inside-avoid border-b border-neutral-300 py-4"
                            >
                                <div className="flex items-baseline gap-4">
                                    <span className="w-8 shrink-0 text-2xl font-bold tabular-nums">{index + 1}</span>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                                            <h2 className="text-xl font-bold">{song.title}</h2>
                                            <p className="text-lg font-semibold whitespace-nowrap">
                                                {[
                                                    song.key ? `Key ${song.key}` : null,
                                                    song.bpm ? `${song.bpm} BPM` : null,
                                                    song.timeSignature,
                                                ]
                                                    .filter(Boolean)
                                                    .join('  ·  ')}
                                            </p>
                                        </div>
                                        {song.artist ? <p className="text-neutral-600">{song.artist}</p> : null}
                                        {song.sections.length > 0 ? (
                                            <p className="mt-1.5 text-sm">{song.sections.join(' → ')}</p>
                                        ) : null}
                                        {song.notes ? (
                                            <p className="mt-1.5 text-sm whitespace-pre-line text-neutral-700 italic">
                                                {song.notes}
                                            </p>
                                        ) : null}
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </div>
    );
}
