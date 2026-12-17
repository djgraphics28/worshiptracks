import { router, useForm, usePage } from '@inertiajs/react';
import { Copy, Crown, KeyRound, Link2, Lock, Pencil, Plus, Trash, Trash2, UserPlus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { confirmDialog, deleteVisit } from '@/components/confirm-dialog';
import { Badge, Button, Card, Field, Input, Modal, Select } from '@/components/ui';
import AppLayout, { PageHeader } from '@/layouts/app-layout';
import { instrument, InstrumentIcon } from '@/lib/instruments';
import { formatDate } from '@/lib/utils';
import type { Permission, SharedProps } from '@/types';

interface Member {
    id: number;
    name: string;
    email: string;
    initials: string;
    instrument: string | null;
    roleId: number;
    isMe: boolean;
    isOwner: boolean;
}

interface Role {
    id: number;
    name: string;
    preset: string | null;
    isOwner: boolean;
    permissions: Permission[];
    members: number;
}

interface Invitation {
    id: number;
    path: string;
    note: string | null;
    roleId: number;
    expiresAt: string;
}

interface PermissionInfo {
    key: Permission;
    label: string;
    description: string;
}

interface Props {
    members: Member[];
    roles: Role[];
    invitations: Invitation[];
    permissions: PermissionInfo[];
    instruments: string[];
}

/** Shows the first validation message of a request made without a form. */
const showError = (errors: Record<string, string>) => {
    const message = Object.values(errors)[0];
    if (message) toast.error(message);
};

export default function TeamShow({ members, roles, invitations, permissions, instruments }: Props) {
    const team = usePage<SharedProps>().props.team!;
    const [renaming, setRenaming] = useState(false);
    const [inviting, setInviting] = useState(false);
    const [editingRole, setEditingRole] = useState<Role | 'new' | null>(null);
    const roleName = (id: number) => roles.find((role) => role.id === id)?.name ?? 'Unknown role';

    return (
        <AppLayout title="Team">
            <PageHeader
                title={team.name}
                subtitle="Invite the people you play with, and choose what each role can do."
                actions={
                    <>
                        <Button tone="outline" onClick={() => setRenaming(true)}>
                            <Pencil className="size-4" /> Rename
                        </Button>
                        <Button onClick={() => setInviting(true)}>
                            <UserPlus className="size-4" /> Invite someone
                        </Button>
                    </>
                }
            />

            {invitations.length > 0 ? (
                <section className="mb-8">
                    <h2 className="mb-3 font-display text-lg font-semibold">Open invite links</h2>
                    <div className="space-y-2">
                        {invitations.map((invitation) => (
                            <InviteLink
                                key={invitation.id}
                                invitation={invitation}
                                role={roleName(invitation.roleId)}
                            />
                        ))}
                    </div>
                </section>
            ) : null}

            <section className="mb-8">
                <h2 className="mb-3 font-display text-lg font-semibold">
                    People <span className="text-sm font-normal text-muted">· {members.length}</span>
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {members.map((member) => (
                        <MemberCard key={member.id} member={member} roles={roles} instruments={instruments} />
                    ))}
                </div>
            </section>

            <section>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                    <div>
                        <h2 className="font-display text-lg font-semibold">Roles &amp; permissions</h2>
                        <p className="text-sm text-muted">
                            Everyone can open the songs and setlists, play them and download mixdowns.
                        </p>
                    </div>
                    <Button tone="outline" size="sm" onClick={() => setEditingRole('new')}>
                        <Plus className="size-4" /> Add role
                    </Button>
                </div>
                <Card className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                        <thead>
                            <tr className="border-b border-line text-left text-xs text-muted">
                                <th className="px-4 py-3 font-semibold">Role</th>
                                {permissions.map((permission) => (
                                    <th
                                        key={permission.key}
                                        className="px-2 py-3 text-center font-semibold"
                                        title={permission.description}
                                    >
                                        {permission.label}
                                    </th>
                                ))}
                                <th className="w-20" />
                            </tr>
                        </thead>
                        <tbody>
                            {roles.map((role) => (
                                <RoleRow
                                    key={role.id}
                                    role={role}
                                    permissions={permissions}
                                    onEdit={() => setEditingRole(role)}
                                />
                            ))}
                        </tbody>
                    </table>
                </Card>
                <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                    {permissions.map((permission) => (
                        <div key={permission.key}>
                            <dt className="font-semibold">{permission.label}</dt>
                            <dd className="text-muted">{permission.description}.</dd>
                        </div>
                    ))}
                </dl>
            </section>

            <Modal open={renaming} onClose={() => setRenaming(false)} title="Rename the team">
                <RenameTeam name={team.name} onDone={() => setRenaming(false)} />
            </Modal>
            <Modal open={inviting} onClose={() => setInviting(false)} title="Invite someone">
                <NewInvitation roles={roles} onDone={() => setInviting(false)} />
            </Modal>
            <Modal
                open={editingRole !== null}
                onClose={() => setEditingRole(null)}
                title={editingRole === 'new' ? 'Add a role' : 'Edit role'}
            >
                {editingRole ? (
                    <RoleForm
                        role={editingRole === 'new' ? null : editingRole}
                        permissions={permissions}
                        onDone={() => setEditingRole(null)}
                    />
                ) : null}
            </Modal>
        </AppLayout>
    );
}

function InviteLink({ invitation, role }: { invitation: Invitation; role: string }) {
    const url = `${window.location.origin}${invitation.path}`;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            toast.success('Link copied. Send it to them by message or email.');
        } catch {
            toast.error('Copy the link from the box instead.');
        }
    };

    return (
        <Card className="flex flex-wrap items-center gap-3 p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-2">
                <Link2 className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                    {invitation.note ?? 'Invite link'} <span className="font-normal text-muted">· joins as {role}</span>
                </p>
                <p className="text-xs text-dim">Works once, until {formatDate(invitation.expiresAt.slice(0, 10))}</p>
            </div>
            <Input
                readOnly
                value={url}
                onFocus={(event) => event.target.select()}
                className="w-full py-2 text-xs sm:w-72 pointer-coarse:text-base"
                aria-label="Invite link"
            />
            <Button size="sm" tone="outline" onClick={copy}>
                <Copy className="size-3.5" /> Copy
            </Button>
            <button
                type="button"
                title="Cancel this link"
                aria-label="Cancel this link"
                onClick={() => router.delete(`/team/invitations/${invitation.id}`, { preserveScroll: true })}
                className="rounded-lg p-2 text-dim hover:bg-tint/5 hover:text-danger"
            >
                <X className="size-4" />
            </button>
        </Card>
    );
}

function MemberCard({ member, roles, instruments }: { member: Member; roles: Role[]; instruments: string[] }) {
    const info = instrument(member.instrument);
    const [resetting, setResetting] = useState(false);
    const update = (change: Partial<{ team_role_id: number; instrument: string }>) =>
        router.put(
            `/team/members/${member.id}`,
            { team_role_id: member.roleId, instrument: member.instrument ?? '', ...change },
            { preserveScroll: true, onError: showError },
        );

    return (
        <>
            <Card className="p-4">
                <div className="flex items-center gap-3">
                    <span
                        className="flex size-12 shrink-0 items-center justify-center rounded-2xl"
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
                    {member.isOwner ? (
                        <Badge color="#fbbf24">
                            <Crown className="size-3" /> Owner
                        </Badge>
                    ) : null}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                    <Select
                        className="py-2 text-xs pointer-coarse:text-base"
                        value={member.instrument ?? ''}
                        onChange={(event) => update({ instrument: event.target.value })}
                        aria-label="Instrument"
                    >
                        <option value="">No instrument</option>
                        {instruments.map((key) => (
                            <option key={key} value={key}>
                                {instrument(key).label}
                            </option>
                        ))}
                    </Select>
                    <Select
                        className="py-2 text-xs pointer-coarse:text-base"
                        value={member.roleId}
                        disabled={member.isOwner}
                        onChange={(event) => update({ team_role_id: Number(event.target.value) })}
                        aria-label="Role"
                    >
                        {roles
                            .filter((role) => role.isOwner === member.isOwner)
                            .map((role) => (
                                <option key={role.id} value={role.id}>
                                    {role.name}
                                </option>
                            ))}
                    </Select>
                </div>
                {!member.isMe && !member.isOwner ? (
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <button
                            type="button"
                            onClick={() => setResetting(true)}
                            className="flex items-center gap-1.5 text-xs font-semibold text-dim hover:text-text"
                        >
                            <KeyRound className="size-3.5" /> Reset passcode
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                void confirmDialog({
                                    title: `Remove ${member.name} from the team?`,
                                    message:
                                        'They lose access to the team’s songs and setlists right away. You can invite them back any time.',
                                    confirmLabel: 'Remove from team',
                                    busyLabel: 'Removing…',
                                    action: () => deleteVisit(`/team/members/${member.id}`),
                                })
                            }
                            className="flex items-center gap-1.5 text-xs font-semibold text-dim hover:text-danger"
                        >
                            <Trash className="size-3.5" /> Remove from team
                        </button>
                    </div>
                ) : null}
            </Card>
            <Modal open={resetting} onClose={() => setResetting(false)} title={`New passcode for ${member.name}`}>
                {resetting ? <ResetPasscode member={member} onDone={() => setResetting(false)} /> : null}
            </Modal>
        </>
    );
}

/** For someone who forgot their passcode: they sign in once with a temporary one, then choose their own. */
function ResetPasscode({ member, onDone }: { member: Member; onDone: () => void }) {
    const form = useForm({ passcode: '' });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.put(`/team/members/${member.id}/passcode`, { preserveScroll: true, onSuccess: onDone });
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-muted">
                {member.name} signs in once with this temporary passcode, then chooses their own. It signs them out on
                every phone and computer.
            </p>
            <Field
                label="Temporary passcode"
                error={form.errors.passcode}
                hint="6 to 12 numbers. Tell it to them yourself."
            >
                <Input
                    autoFocus
                    inputMode="numeric"
                    autoComplete="off"
                    value={form.data.passcode}
                    onChange={(event) => form.setData('passcode', event.target.value)}
                />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
                <Button tone="ghost" onClick={onDone}>
                    Cancel
                </Button>
                <Button type="submit" disabled={form.processing}>
                    Set temporary passcode
                </Button>
            </div>
        </form>
    );
}

function RoleRow({ role, permissions, onEdit }: { role: Role; permissions: PermissionInfo[]; onEdit: () => void }) {
    const toggle = (key: Permission) => {
        const chosen = role.permissions.includes(key)
            ? role.permissions.filter((item) => item !== key)
            : [...role.permissions, key];
        router.put(
            `/team/roles/${role.id}`,
            { name: role.name, permissions: chosen },
            { preserveScroll: true, onError: showError },
        );
    };

    return (
        <tr className="border-b border-line last:border-0">
            <td className="px-4 py-3">
                <p className="flex items-center gap-1.5 font-semibold">
                    {role.isOwner ? <Lock className="size-3.5 text-gold" /> : null}
                    {role.name}
                </p>
                <p className="text-xs text-dim">
                    {role.members === 1 ? '1 person' : `${role.members} people`}
                    {role.isOwner ? ' · always everything' : ''}
                </p>
            </td>
            {permissions.map((permission) => (
                <td key={permission.key} className="px-2 py-3 text-center">
                    <label className="inline-flex cursor-pointer items-center justify-center align-middle pointer-coarse:size-11">
                        <input
                            type="checkbox"
                            className="size-4 accent-primary disabled:opacity-60"
                            checked={role.permissions.includes(permission.key)}
                            disabled={role.isOwner}
                            onChange={() => toggle(permission.key)}
                            aria-label={`${role.name}: ${permission.label}`}
                        />
                    </label>
                </td>
            ))}
            <td className="px-2 py-3">
                {role.isOwner ? null : (
                    <div className="flex justify-end gap-1">
                        <button
                            type="button"
                            onClick={onEdit}
                            className="rounded-lg p-1.5 text-dim hover:bg-tint/5 hover:text-text"
                            title="Rename"
                            aria-label={`Rename ${role.name}`}
                        >
                            <Pencil className="size-3.5" />
                        </button>
                        <button
                            type="button"
                            disabled={role.members > 0}
                            onClick={() =>
                                void confirmDialog({
                                    title: `Delete the ${role.name} role?`,
                                    message: 'No one has this role, so nobody loses access. This can’t be undone.',
                                    confirmLabel: 'Delete role',
                                    busyLabel: 'Deleting…',
                                    action: () => deleteVisit(`/team/roles/${role.id}`),
                                })
                            }
                            className="rounded-lg p-1.5 text-dim hover:bg-tint/5 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                            title={role.members > 0 ? 'Give its people another role first' : 'Delete'}
                            aria-label={`Delete ${role.name}`}
                        >
                            <Trash2 className="size-3.5" />
                        </button>
                    </div>
                )}
            </td>
        </tr>
    );
}

function RoleForm({
    role,
    permissions,
    onDone,
}: {
    role: Role | null;
    permissions: PermissionInfo[];
    onDone: () => void;
}) {
    const form = useForm<{ name: string; permissions: Permission[] }>({
        name: role?.name ?? '',
        permissions: role?.permissions ?? [],
    });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        const options = { preserveScroll: true, onSuccess: onDone };
        if (role) form.put(`/team/roles/${role.id}`, options);
        else form.post('/team/roles', options);
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <Field label="Name" error={form.errors.name}>
                <Input
                    autoFocus
                    placeholder="Sound Tech, Vocalist…"
                    value={form.data.name}
                    onChange={(event) => form.setData('name', event.target.value)}
                />
            </Field>
            <div className="space-y-2">
                {permissions.map((permission) => (
                    <label
                        key={permission.key}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 hover:bg-tint/5"
                    >
                        <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-primary"
                            checked={form.data.permissions.includes(permission.key)}
                            onChange={(event) =>
                                form.setData(
                                    'permissions',
                                    event.target.checked
                                        ? [...form.data.permissions, permission.key]
                                        : form.data.permissions.filter((key) => key !== permission.key),
                                )
                            }
                        />
                        <span>
                            <span className="block text-sm font-semibold">{permission.label}</span>
                            <span className="block text-xs text-muted">{permission.description}.</span>
                        </span>
                    </label>
                ))}
                {form.errors.permissions ? <p className="text-xs text-danger">{form.errors.permissions}</p> : null}
            </div>
            <div className="flex justify-end gap-2 pt-2">
                <Button tone="ghost" onClick={onDone}>
                    Cancel
                </Button>
                <Button type="submit" disabled={form.processing}>
                    {role ? 'Save role' : 'Add role'}
                </Button>
            </div>
        </form>
    );
}

function NewInvitation({ roles, onDone }: { roles: Role[]; onDone: () => void }) {
    const choices = roles.filter((role) => !role.isOwner);
    const musician = choices.find((role) => role.preset === 'musician') ?? choices[0];
    const form = useForm({ team_role_id: musician?.id ?? 0, note: '' });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/team/invitations', { preserveScroll: true, onSuccess: onDone });
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-muted">
                You get a link to send them. Whoever opens it joins with the role you choose, once, within a week.
            </p>
            <Field label="Who it's for" error={form.errors.note} hint="Only you see this, to tell links apart.">
                <Input
                    autoFocus
                    placeholder="Sarah, keys"
                    value={form.data.note}
                    onChange={(event) => form.setData('note', event.target.value)}
                />
            </Field>
            <Field label="Role" error={form.errors.team_role_id}>
                <Select
                    value={form.data.team_role_id}
                    onChange={(event) => form.setData('team_role_id', Number(event.target.value))}
                >
                    {choices.map((role) => (
                        <option key={role.id} value={role.id}>
                            {role.name}
                        </option>
                    ))}
                </Select>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
                <Button tone="ghost" onClick={onDone}>
                    Cancel
                </Button>
                <Button type="submit" disabled={form.processing}>
                    <Link2 className="size-4" /> Make the link
                </Button>
            </div>
        </form>
    );
}

function RenameTeam({ name, onDone }: { name: string; onDone: () => void }) {
    const form = useForm({ name });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.put('/team', { preserveScroll: true, onSuccess: onDone });
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <Field label="Church or band name" error={form.errors.name}>
                <Input
                    autoFocus
                    value={form.data.name}
                    onChange={(event) => form.setData('name', event.target.value)}
                />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
                <Button tone="ghost" onClick={onDone}>
                    Cancel
                </Button>
                <Button type="submit" disabled={form.processing}>
                    Save
                </Button>
            </div>
        </form>
    );
}
