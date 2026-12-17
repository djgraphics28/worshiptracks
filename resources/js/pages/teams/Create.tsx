import { Link, router, useForm } from '@inertiajs/react';
import { ArrowLeft, ArrowRight, LogOut } from 'lucide-react';
import type { FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Button, Field, Input } from '@/components/ui';

export default function TeamCreate({ inATeam }: { inATeam: boolean }) {
    const form = useForm({ name: '' });
    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/teams');
    };

    return (
        <AuthShell title="Start a team">
            {inATeam ? (
                <Link
                    href="/"
                    className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text pointer-coarse:mb-3 pointer-coarse:min-h-11"
                >
                    <ArrowLeft className="size-4" /> Back
                </Link>
            ) : null}
            <h2 className="font-display text-3xl font-bold tracking-tight">Start a team</h2>
            <p className="mt-1.5 text-sm text-muted">
                {inATeam
                    ? 'Another church, band or project, with its own songs, setlists and people.'
                    : 'You are not in a team yet. Start one, or ask your team leader for an invite link.'}
            </p>
            <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
                <Field label="Church or band name" error={form.errors.name}>
                    <Input
                        autoFocus
                        placeholder="Grace Church Worship, The Northside Band…"
                        value={form.data.name}
                        onChange={(event) => form.setData('name', event.target.value)}
                    />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                    Start the team <ArrowRight className="size-4" />
                </Button>
            </form>
            {inATeam ? null : (
                <button
                    type="button"
                    onClick={() => router.post('/logout')}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"
                >
                    <LogOut className="size-4" /> Sign out
                </button>
            )}
        </AuthShell>
    );
}
