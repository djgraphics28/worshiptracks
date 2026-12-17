import { router, usePage } from '@inertiajs/react';
import { Plus, Settings2, Trash2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { Button, Input, Modal } from '@/components/ui';
import { INSTRUMENTS, InstrumentIcon } from '@/lib/instruments';
import { useCan } from '@/lib/team';
import { cn } from '@/lib/utils';
import type { MuteGroup, SharedProps, Track } from '@/types';

interface Props {
    tracks: Track[];
    /** Whether each stem is muted, by track id. */
    muted: (id: number) => boolean;
    onMute: (ids: number[], mute: boolean) => void;
}

/**
 * The team's mute groups as buttons over the track list: one press mutes every stem of the group,
 * the next brings them all back. Groups without a stem in this song stay out of the way.
 */
export function MuteGroups({ tracks, muted, onMute }: Props) {
    const { muteGroups: groups = [] } = usePage<SharedProps>().props;
    const canManage = useCan('manage_songs');
    const [editing, setEditing] = useState(false);

    const present = groups
        .map((group) => ({
            ...group,
            ids: tracks.filter((track) => group.instruments.includes(track.instrument)).map((track) => track.id),
        }))
        .filter((group) => group.ids.length > 0);

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {present.length > 0 ? (
                <span className="flex items-center gap-1 text-[11px] font-bold tracking-wider text-dim uppercase">
                    <VolumeX className="size-3.5" /> Mute groups
                </span>
            ) : null}
            {present.map((group) => {
                const allMuted = group.ids.every(muted);
                const someMuted = !allMuted && group.ids.some(muted);
                return (
                    <button
                        key={group.name}
                        type="button"
                        onClick={() => onMute(group.ids, !allMuted)}
                        aria-pressed={allMuted}
                        title={`${allMuted ? 'Unmute' : 'Mute'} ${group.instruments
                            .map((key) => INSTRUMENTS[key]?.label ?? key)
                            .join(', ')}`}
                        className={cn(
                            'rounded-lg px-2.5 py-1 text-xs font-bold transition',
                            allMuted
                                ? 'bg-danger text-white'
                                : someMuted
                                  ? 'bg-danger/20 text-danger'
                                  : 'bg-tint/5 text-muted hover:text-text',
                        )}
                    >
                        {group.name}
                    </button>
                );
            })}
            {canManage ? (
                <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="rounded-lg p-1.5 text-dim hover:bg-tint/5 hover:text-text"
                    title="Edit the team’s mute groups"
                    aria-label="Edit mute groups"
                >
                    <Settings2 className="size-3.5" />
                </button>
            ) : null}
            {editing ? <MuteGroupEditor groups={groups} onClose={() => setEditing(false)} /> : null}
        </div>
    );
}

function MuteGroupEditor({ groups, onClose }: { groups: MuteGroup[]; onClose: () => void }) {
    const [draft, setDraft] = useState<MuteGroup[]>(() => groups.map((group) => ({ ...group })));
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const change = (index: number, update: Partial<MuteGroup>) =>
        setDraft((current) => current.map((group, at) => (at === index ? { ...group, ...update } : group)));
    const toggle = (index: number, key: string) => {
        const instruments = draft[index].instruments;
        change(index, {
            instruments: instruments.includes(key) ? instruments.filter((item) => item !== key) : [...instruments, key],
        });
    };

    return (
        <Modal open title="Mute groups" onClose={onClose} wide>
            <p className="mb-4 text-sm text-muted">
                Each group is a button over the track list in every song. Pressing it mutes all of its instruments at
                once, and pressing it again brings them back.
            </p>
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto pr-1">
                {draft.map((group, index) => (
                    <div key={index} className="rounded-xl border border-line bg-black/20 p-3 light:bg-tint/[0.03]">
                        <div className="mb-2 flex items-center gap-2">
                            <Input
                                value={group.name}
                                maxLength={24}
                                onChange={(event) => change(index, { name: event.target.value })}
                                placeholder="Group name"
                                aria-label="Group name"
                            />
                            <button
                                type="button"
                                onClick={() => setDraft((current) => current.filter((_, at) => at !== index))}
                                className="rounded-lg p-2 text-muted hover:bg-tint/5 hover:text-danger"
                                aria-label={`Remove ${group.name || 'this group'}`}
                            >
                                <Trash2 className="size-4" />
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {Object.values(INSTRUMENTS).map((item) => {
                                const on = group.instruments.includes(item.key);
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        onClick={() => toggle(index, item.key)}
                                        aria-pressed={on}
                                        className={cn(
                                            'flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold transition',
                                            on
                                                ? 'border-primary/60 bg-primary/20 text-text'
                                                : 'border-line text-muted hover:text-text',
                                        )}
                                    >
                                        <InstrumentIcon name={item.key} className="size-3.5" /> {item.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
            {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <Button
                    tone="ghost"
                    size="sm"
                    disabled={draft.length >= 12}
                    onClick={() => setDraft((current) => [...current, { name: '', instruments: [] }])}
                >
                    <Plus className="size-3.5" /> Add a group
                </Button>
                <div className="flex gap-2">
                    <Button tone="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        disabled={saving}
                        onClick={() => {
                            setSaving(true);
                            setError(null);
                            router.put(
                                '/mute-groups',
                                { groups: draft.map((group) => ({ ...group, name: group.name.trim() })) },
                                {
                                    preserveScroll: true,
                                    preserveState: true,
                                    onSuccess: onClose,
                                    onError: (errors) => setError(Object.values(errors)[0] ?? 'Check the groups.'),
                                    onFinish: () => setSaving(false),
                                },
                            );
                        }}
                    >
                        Save groups
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
