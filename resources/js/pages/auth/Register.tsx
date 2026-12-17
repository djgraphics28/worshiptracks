import { Link, useForm } from '@inertiajs/react';
import { ArrowRight, UsersRound } from 'lucide-react';
import type { FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Button, Field, Input } from '@/components/ui';

interface Props {
    /** The invite link this sign-up came from: the new account joins that team. */
    invitation: { token: string; team: string; role: string } | null;
}

export default function Register({ invitation }: Props) {
    const form = useForm({
        name: '',
        email: '',
        password: '',
        team_name: '',
        invite: invitation?.token ?? '',
    });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/register', { onFinish: () => form.reset('password') });
    };

    return (
        <AuthShell title="Create your account">
            <h2 className="font-display text-3xl font-bold tracking-tight">
                {invitation ? `Join ${invitation.team}` : 'Start your team'}
            </h2>
            <p className="mt-1.5 text-sm text-muted">
                {invitation
                    ? `Create your account to join as ${invitation.role}.`
                    : 'For a church worship team, a band, or anyone who plays to tracks. Invite the others once you are in.'}
            </p>

            <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
                {invitation ? (
                    <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-3 text-sm">
                        <UsersRound className="size-5 shrink-0 text-primary-2" />
                        <span>
                            Joining <strong>{invitation.team}</strong> as {invitation.role}
                        </span>
                    </div>
                ) : (
                    <Field label="Church or band name" error={form.errors.team_name}>
                        <Input
                            autoFocus
                            placeholder="Grace Church Worship, The Northside Band…"
                            value={form.data.team_name}
                            onChange={(event) => form.setData('team_name', event.target.value)}
                        />
                    </Field>
                )}
                <Field label="Your name" error={form.errors.name}>
                    <Input
                        autoComplete="name"
                        autoFocus={!!invitation}
                        value={form.data.name}
                        onChange={(event) => form.setData('name', event.target.value)}
                    />
                </Field>
                <Field label="Email" error={form.errors.email}>
                    <Input
                        type="email"
                        autoComplete="email"
                        placeholder="you@church.org"
                        value={form.data.email}
                        onChange={(event) => form.setData('email', event.target.value)}
                    />
                </Field>
                <Field label="Password" error={form.errors.password} hint="At least 8 characters.">
                    <Input
                        type="password"
                        autoComplete="new-password"
                        value={form.data.password}
                        onChange={(event) => form.setData('password', event.target.value)}
                    />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                    {invitation ? 'Create account and join' : 'Create account'} <ArrowRight className="size-4" />
                </Button>
            </form>
            <p className="mt-6 text-center text-sm text-muted">
                Already have an account?{' '}
                <Link href="/login" className="font-semibold text-primary-2 hover:underline pointer-coarse:py-3.5">
                    Sign in
                </Link>
            </p>
        </AuthShell>
    );
}
