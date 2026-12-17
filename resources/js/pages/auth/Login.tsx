import { Link, useForm } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Button, Field, Input } from '@/components/ui';

interface Person {
    id: number;
    name: string;
}

interface Props {
    people: Person[];
}

export default function Login({ people }: Props) {
    const [withEmail, setWithEmail] = useState(people.length === 0);

    return (
        <AuthShell title="Sign in">
            <h2 className="font-display text-3xl font-bold tracking-tight">Welcome back</h2>
            <p className="mt-1.5 text-sm text-muted">
                {withEmail ? 'Sign in to rehearse and run your tracks.' : 'Tap your name, then type your passcode.'}
            </p>

            {withEmail ? <EmailForm /> : <PasscodeForm people={people} />}

            {people.length > 0 ? (
                <button
                    type="button"
                    onClick={() => setWithEmail(!withEmail)}
                    className="mt-5 w-full text-center text-sm font-semibold text-primary-2 hover:underline"
                >
                    {withEmail ? 'Sign in with your passcode' : 'Use email and password instead'}
                </button>
            ) : null}
            <p className="mt-6 text-center text-sm text-muted">
                New here?{' '}
                <Link href="/register" className="font-semibold text-primary-2 hover:underline pointer-coarse:py-3.5">
                    Start your church or band
                </Link>
            </p>
        </AuthShell>
    );
}

/** Tap your name, then type your passcode: quick on a phone at the start of a service. */
function PasscodeForm({ people }: { people: Person[] }) {
    const form = useForm<{ user_id: number | null; passcode: string; remember: boolean }>({
        user_id: null,
        passcode: '',
        remember: true,
    });
    const chosen = people.find((person) => person.id === form.data.user_id);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/login/passcode', { onFinish: () => form.reset('passcode') });
    };

    if (!chosen) {
        return (
            <div className="mt-8">
                <p className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Who are you?</p>
                <div className="grid grid-cols-2 gap-2">
                    {people.map((person) => (
                        <button
                            key={person.id}
                            type="button"
                            onClick={() => {
                                form.clearErrors();
                                form.setData('user_id', person.id);
                            }}
                            title={person.name}
                            className="min-h-12 rounded-xl border border-line bg-panel px-3 py-2 text-sm leading-snug font-semibold text-balance break-words transition hover:border-primary hover:bg-primary/10"
                        >
                            {person.name}
                        </button>
                    ))}
                </div>
                {form.errors.user_id ? (
                    <p className="mt-2 text-xs font-medium text-danger">{form.errors.user_id}</p>
                ) : null}
            </div>
        );
    }

    return (
        <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
                <span className="truncate font-semibold">{chosen.name}</span>
                <button
                    type="button"
                    onClick={() => {
                        form.clearErrors();
                        form.setData({ user_id: null, passcode: '', remember: form.data.remember });
                    }}
                    className="shrink-0 text-xs font-semibold text-muted hover:text-text pointer-coarse:-my-2.5 pointer-coarse:-mr-2 pointer-coarse:px-2"
                >
                    Not you?
                </button>
            </div>
            <Field label="Passcode" error={form.errors.passcode}>
                <Input
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    enterKeyHint="go"
                    autoFocus
                    placeholder="••••••"
                    value={form.data.passcode}
                    onChange={(event) => form.setData('passcode', event.target.value)}
                    className="text-center text-xl tracking-[0.4em]"
                />
            </Field>
            <RememberMe checked={form.data.remember} onChange={(remember) => form.setData('remember', remember)} />
            <Button type="submit" size="lg" className="w-full" disabled={form.processing || form.data.passcode === ''}>
                Sign in <ArrowRight className="size-4" />
            </Button>
        </form>
    );
}

function EmailForm() {
    const form = useForm({ email: '', password: '', remember: true });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/login', { onFinish: () => form.reset('password') });
    };

    return (
        <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <Field label="Email" error={form.errors.email}>
                <Input
                    type="email"
                    autoComplete="username"
                    autoFocus
                    placeholder="you@church.org"
                    value={form.data.email}
                    onChange={(event) => form.setData('email', event.target.value)}
                />
            </Field>
            <Field label="Password or passcode" error={form.errors.password}>
                <Input
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={form.data.password}
                    onChange={(event) => form.setData('password', event.target.value)}
                />
            </Field>
            <RememberMe checked={form.data.remember} onChange={(remember) => form.setData('remember', remember)} />
            <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                Sign in <ArrowRight className="size-4" />
            </Button>
        </form>
    );
}

function RememberMe({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
    return (
        <label className="flex items-center gap-2 text-sm text-muted">
            <input
                type="checkbox"
                checked={checked}
                onChange={(event) => onChange(event.target.checked)}
                className="size-4 accent-primary"
            />
            Keep me signed in on this device
        </label>
    );
}
