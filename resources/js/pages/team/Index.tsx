import { router, useForm } from '@inertiajs/react';
import { Shield, Trash, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Input, Modal, Select } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { instrument, InstrumentIcon } from '@/lib/instruments';

interface Member {
    id: number;
    name: string;
    email: string;
    initials: string;
    role: 'admin' | 'member';
    instrument: string | null;
    isMe: boolean;
}

export default function TeamIndex({ members, instruments }: { members: Member[]; instruments: string[] }) {
    const [adding, setAdding] = useState(false);

    return (
        <AppLayout title="Team">
            <PageHeader
                title="Worship & Media Team"
                subtitle="Leaders manage songs, stems and setlists. Members rehearse and run the tracks."
                actions={
                    <Button onClick={() => setAdding(true)}>
                        <UserPlus className="size-4" /> Add member
                    </Button>
                }
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {members.map((member) => (
                    <MemberCard key={member.id} member={member} instruments={instruments} />
                ))}
            </div>
            <Modal open={adding} onClose={() => setAdding(false)} title="Add team member">
                <NewMember instruments={instruments} onDone={() => setAdding(false)} />
            </Modal>
        </AppLayout>
    );
}

function MemberCard({ member, instruments }: { member: Member; instruments: string[] }) {
    const info = instrument(member.instrument);
    const update = (change: Partial<{ role: string; instrument: string }>) =>
        router.put(
            `/team/${member.id}`,
            { name: member.name, role: member.role, instrument: member.instrument ?? '', ...change },
            { preserveScroll: true },
        );

    return (
        <Card className="p-4">
            <div className="flex items-center gap-3">
                <span
                    className="flex size-12 items-center justify-center rounded-2xl"
                    style={{ background: `${info.color}22` }}
                >
                    <InstrumentIcon name={member.instrument ?? 'other'} className="size-6" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                        {member.name} {member.isMe ? <span className="text-xs text-dim">(you)</span> : null}
                    </p>
                    <p className="truncate text-xs text-muted">{member.email}</p>
                </div>
                {member.role === 'admin' ? (
                    <Badge color="#fbbf24">
                        <Shield className="size-3" /> Leader
                    </Badge>
                ) : null}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
                <Select
                    className="py-2 text-xs"
                    value={member.instrument ?? ''}
                    onChange={(event) => update({ instrument: event.target.value })}
                >
                    <option value="">No instrument</option>
                    {instruments.map((key) => (
                        <option key={key} value={key}>
                            {instrument(key).label}
                        </option>
                    ))}
                </Select>
                <Select
                    className="py-2 text-xs"
                    value={member.role}
                    disabled={member.isMe}
                    onChange={(event) => update({ role: event.target.value })}
                >
                    <option value="member">Member</option>
                    <option value="admin">Leader</option>
                </Select>
            </div>
            {!member.isMe ? (
                <button
                    type="button"
                    onClick={() => {
                        if (confirm(`Remove ${member.name} from the team?`))
                            router.delete(`/team/${member.id}`, { preserveScroll: true });
                    }}
                    className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-dim hover:text-danger"
                >
                    <Trash className="size-3.5" /> Remove
                </button>
            ) : null}
        </Card>
    );
}

function NewMember({ instruments, onDone }: { instruments: string[]; onDone: () => void }) {
    const form = useForm({ name: '', email: '', password: '', role: 'member', instrument: '' });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/team', { preserveScroll: true, onSuccess: onDone });
    };
    return (
        <form onSubmit={submit} className="space-y-4">
            <Field label="Name" error={form.errors.name}>
                <Input
                    value={form.data.name}
                    onChange={(event) => form.setData('name', event.target.value)}
                    autoFocus
                />
            </Field>
            <Field label="Email" error={form.errors.email}>
                <Input
                    type="email"
                    value={form.data.email}
                    onChange={(event) => form.setData('email', event.target.value)}
                />
            </Field>
            <Field
                label="Temporary password"
                error={form.errors.password}
                hint="At least 8 characters. Share it with them privately."
            >
                <Input
                    type="text"
                    value={form.data.password}
                    onChange={(event) => form.setData('password', event.target.value)}
                />
            </Field>
            <div className="grid grid-cols-2 gap-3">
                <Field label="Instrument" error={form.errors.instrument}>
                    <Select
                        value={form.data.instrument}
                        onChange={(event) => form.setData('instrument', event.target.value)}
                    >
                        <option value="">—</option>
                        {instruments.map((key) => (
                            <option key={key} value={key}>
                                {instrument(key).label}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Field label="Access" error={form.errors.role}>
                    <Select value={form.data.role} onChange={(event) => form.setData('role', event.target.value)}>
                        <option value="member">Member</option>
                        <option value="admin">Leader</option>
                    </Select>
                </Field>
            </div>
            <div className="flex justify-end">
                <Button type="submit" disabled={form.processing}>
                    Add to team
                </Button>
            </div>
        </form>
    );
}
