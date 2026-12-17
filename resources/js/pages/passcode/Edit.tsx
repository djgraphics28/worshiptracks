import { Link, router, useForm } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';
import type { FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Button, Field, Input } from '@/components/ui';

interface Props {
    /** They signed in with a temporary passcode from the team's admin, so they choose their own first. */
    temporary: boolean;
}

export default function PasscodeEdit({ temporary }: Props) {
    const form = useForm({ current_passcode: '', passcode: '', passcode_confirmation: '' });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.put('/passcode', { onFinish: () => form.reset() });
    };

    return (
        <AuthShell title="Your passcode">
            <h2 className="font-display text-3xl font-bold tracking-tight">
                {temporary ? 'Choose your passcode' : 'Change your passcode'}
            </h2>
            <p className="mt-1.5 text-sm text-muted">
                {temporary
                    ? 'You signed in with a temporary passcode. Choose your own, with numbers only you know. You sign in with it from now on.'
                    : 'Your other phones and computers sign out, and you sign in there with the new passcode.'}
            </p>

            <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
                {temporary ? null : (
                    <Field label="Current passcode" error={form.errors.current_passcode}>
                        <Input
                            type="password"
                            inputMode="numeric"
                            autoComplete="current-password"
                            autoFocus
                            value={form.data.current_passcode}
                            onChange={(event) => form.setData('current_passcode', event.target.value)}
                        />
                    </Field>
                )}
                <Field label="New passcode" error={form.errors.passcode} hint="6 to 12 numbers">
                    <Input
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        autoFocus={temporary}
                        value={form.data.passcode}
                        onChange={(event) => form.setData('passcode', event.target.value)}
                    />
                </Field>
                <Field label="Type it again" error={form.errors.passcode_confirmation}>
                    <Input
                        type="password"
                        inputMode="numeric"
                        autoComplete="new-password"
                        enterKeyHint="done"
                        value={form.data.passcode_confirmation}
                        onChange={(event) => form.setData('passcode_confirmation', event.target.value)}
                    />
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                    Save passcode <ArrowRight className="size-4" />
                </Button>
            </form>

            <p className="mt-6 text-center text-sm text-muted">
                {temporary ? (
                    <button
                        type="button"
                        onClick={() => router.post('/logout')}
                        className="font-semibold text-primary-2 hover:underline"
                    >
                        Not you? Sign out
                    </button>
                ) : (
                    <Link href="/" className="font-semibold text-primary-2 hover:underline pointer-coarse:py-3.5">
                        Back to the app
                    </Link>
                )}
            </p>
        </AuthShell>
    );
}
