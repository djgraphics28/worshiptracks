import { useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import { cn, songColor } from '@/lib/utils';

export const KEYS = [
    'C',
    'C#',
    'Db',
    'D',
    'Eb',
    'E',
    'F',
    'F#',
    'Gb',
    'G',
    'Ab',
    'A',
    'Bb',
    'B',
    'Cm',
    'C#m',
    'Dm',
    'Ebm',
    'Em',
    'Fm',
    'F#m',
    'Gm',
    'G#m',
    'Am',
    'Bbm',
    'Bm',
];

export interface SongFormValues {
    title: string;
    artist: string;
    song_key: string;
    bpm: string;
    time_signature: string;
    color: string;
    notes: string;
}

export function SongForm({
    initial,
    colors,
    action,
    method,
    submitLabel,
    onDone,
}: {
    initial: SongFormValues;
    colors: string[];
    action: string;
    method: 'post' | 'put';
    submitLabel: string;
    onDone?: () => void;
}) {
    const form = useForm(initial);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.transform((data) => ({ ...data, bpm: data.bpm === '' ? null : Number(data.bpm) }));
        form.submit(method, action, { preserveScroll: true, onSuccess: onDone });
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <Field label="Song title" error={form.errors.title}>
                <Input
                    value={form.data.title}
                    onChange={(event) => form.setData('title', event.target.value)}
                    placeholder="e.g. Great Is Thy Faithfulness"
                    autoFocus
                />
            </Field>
            <Field label="Artist / original" error={form.errors.artist}>
                <Input
                    value={form.data.artist}
                    onChange={(event) => form.setData('artist', event.target.value)}
                    placeholder="Optional"
                />
            </Field>
            <div className="grid grid-cols-3 gap-3">
                <Field label="Key" error={form.errors.song_key}>
                    <Select
                        value={form.data.song_key}
                        onChange={(event) => form.setData('song_key', event.target.value)}
                    >
                        <option value="">—</option>
                        {KEYS.map((key) => (
                            <option key={key}>{key}</option>
                        ))}
                    </Select>
                </Field>
                <Field label="BPM" error={form.errors.bpm}>
                    <Input
                        type="number"
                        min={20}
                        max={300}
                        value={form.data.bpm}
                        onChange={(event) => form.setData('bpm', event.target.value)}
                        placeholder="72"
                    />
                </Field>
                <Field label="Time" error={form.errors.time_signature}>
                    <Select
                        value={form.data.time_signature}
                        onChange={(event) => form.setData('time_signature', event.target.value)}
                    >
                        {['4/4', '3/4', '6/8', '2/4', '12/8'].map((value) => (
                            <option key={value}>{value}</option>
                        ))}
                    </Select>
                </Field>
            </div>
            <Field label="Colour">
                <div className="flex flex-wrap gap-2">
                    {colors.map((color) => (
                        <button
                            key={color}
                            type="button"
                            onClick={() => form.setData('color', color)}
                            className={cn(
                                'size-8 rounded-full transition',
                                form.data.color === color
                                    ? 'scale-110 ring-2 ring-text ring-offset-2 ring-offset-panel'
                                    : 'opacity-70 hover:opacity-100',
                            )}
                            style={{ background: songColor(color) }}
                            aria-label={color}
                        />
                    ))}
                </div>
            </Field>
            <Field label="Notes for the team" error={form.errors.notes}>
                <Textarea
                    value={form.data.notes}
                    onChange={(event) => form.setData('notes', event.target.value)}
                    placeholder="Arrangement, cues, who starts…"
                />
            </Field>
            <div className="flex justify-end">
                <Button type="submit" disabled={form.processing}>
                    {submitLabel}
                </Button>
            </div>
        </form>
    );
}
