import { router } from '@inertiajs/react';
import { Flag, Plus, Trash } from 'lucide-react';
import { useState } from 'react';
import { Button, Input } from '@/components/ui';
import { formatTime } from '@/lib/utils';
import type { Section } from '@/types';

const QUICK = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Interlude', 'Tag', 'Outro'];

export function MarkerEditor({
    songId,
    sections,
    position,
    onClose,
}: {
    songId: number;
    sections: Section[];
    position: () => number;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<Section[]>(sections);
    const [saving, setSaving] = useState(false);

    const add = (name: string) => {
        const time = Math.round(position() * 100) / 100;
        setDraft((list) => [...list, { name, time }].sort((a, b) => a.time - b.time));
    };

    const save = () => {
        setSaving(true);
        router.put(
            `/songs/${songId}/sections`,
            {
                sections: draft
                    .filter((section) => section.name.trim() !== '')
                    .map((section) => ({ name: section.name, time: section.time })),
            },
            { preserveScroll: true, preserveState: true, onFinish: () => setSaving(false), onSuccess: onClose },
        );
    };

    return (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Flag className="size-4 text-primary-2" />
                    <h3 className="font-display font-semibold">Section markers</h3>
                </div>
                <p className="text-xs text-muted">Play the song, then tap a name when that part begins.</p>
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">
                {QUICK.map((name) => (
                    <button
                        key={name}
                        type="button"
                        onClick={() => add(name)}
                        className="flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10"
                    >
                        <Plus className="size-3" /> {name}
                    </button>
                ))}
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto scrollbar-thin">
                {draft.map((section, index) => (
                    <div key={index} className="flex items-center gap-2">
                        <span className="w-6 text-right font-mono text-xs text-dim">{index + 1}</span>
                        <Input
                            className="py-1.5"
                            value={section.name}
                            onChange={(event) =>
                                setDraft((list) =>
                                    list.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)),
                                )
                            }
                        />
                        <Input
                            className="w-24 py-1.5 font-mono"
                            type="number"
                            step="0.1"
                            min={0}
                            value={section.time}
                            onChange={(event) =>
                                setDraft((list) =>
                                    list.map((item, i) =>
                                        i === index ? { ...item, time: Number(event.target.value) } : item,
                                    ),
                                )
                            }
                        />
                        <span className="w-12 font-mono text-xs text-muted">{formatTime(section.time)}</span>
                        <button
                            type="button"
                            className="rounded-lg p-2 text-muted hover:bg-danger/15 hover:text-danger"
                            onClick={() => setDraft((list) => list.filter((_, i) => i !== index))}
                            aria-label="Remove marker"
                        >
                            <Trash className="size-4" />
                        </button>
                    </div>
                ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
                <Button tone="ghost" onClick={onClose}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={saving}>
                    Save markers
                </Button>
            </div>
        </div>
    );
}
