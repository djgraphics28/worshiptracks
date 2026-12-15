import { Head, useForm, usePage } from '@inertiajs/react';
import { ArrowRight, Drum, GuitarElectric, KeyboardMusic, MicVocal } from 'lucide-react';
import type { FormEvent } from 'react';
import { Button, EqualizerMark, Field, Input } from '@/components/ui';
import type { SharedProps } from '@/types';

interface Props {
    demoAccounts: { label: string; email: string }[];
}

export default function Login({ demoAccounts }: Props) {
    const { app } = usePage<SharedProps>().props;
    const form = useForm({ email: '', password: '', remember: true });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/login', { onFinish: () => form.reset('password') });
    };

    return (
        <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
            <Head title="Sign in" />
            <div className="relative hidden overflow-hidden border-r border-line bg-panel lg:block">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(139,92,246,0.35),transparent_55%),radial-gradient(circle_at_80%_80%,rgba(251,191,36,0.18),transparent_50%)]" />
                <div className="relative flex h-full flex-col justify-between p-12">
                    <div className="flex items-center gap-3">
                        <span className="flex size-11 items-center justify-center rounded-2xl bg-primary text-white">
                            <EqualizerMark className="h-5" />
                        </span>
                        <span className="font-display text-xl font-bold">{app.name}</span>
                    </div>
                    <div>
                        <div className="mb-8 flex gap-3">
                            {[Drum, GuitarElectric, KeyboardMusic, MicVocal].map((Icon, index) => (
                                <span
                                    key={index}
                                    className="flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-white/5 backdrop-blur"
                                >
                                    <Icon className="size-7 text-white/80" />
                                </span>
                            ))}
                        </div>
                        <h1 className="font-display text-5xl leading-[1.05] font-bold tracking-tight">
                            Every part covered,
                            <br />
                            <span className="bg-gradient-to-r from-primary-2 to-gold bg-clip-text text-transparent">
                                every Sunday.
                            </span>
                        </h1>
                        <p className="mt-5 max-w-md text-lg text-muted">
                            Multitracks for your worship team. When the drummer is away, switch the drum track on and
                            lead with confidence.
                        </p>
                    </div>
                    <div className="flex h-16 items-end gap-1 opacity-60">
                        {Array.from({ length: 48 }, (_, i) => (
                            <span
                                key={i}
                                className="eq-bar w-full rounded-t bg-gradient-to-t from-primary to-primary-2"
                                style={{ height: `${25 + ((i * 41) % 75)}%`, animationDelay: `${(i % 8) * 0.12}s` }}
                            />
                        ))}
                    </div>
                </div>
            </div>

            <div className="flex items-center justify-center p-6">
                <div className="w-full max-w-sm">
                    <div className="mb-8 flex items-center gap-3 lg:hidden">
                        <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-white">
                            <EqualizerMark className="h-4" />
                        </span>
                        <span className="font-display text-lg font-bold">{app.name}</span>
                    </div>
                    <h2 className="font-display text-3xl font-bold tracking-tight">Welcome back</h2>
                    <p className="mt-1.5 text-sm text-muted">Sign in to rehearse and run Sunday's tracks.</p>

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
                        <Field label="Password" error={form.errors.password}>
                            <Input
                                type="password"
                                autoComplete="current-password"
                                placeholder="••••••••"
                                value={form.data.password}
                                onChange={(event) => form.setData('password', event.target.value)}
                            />
                        </Field>
                        <label className="flex items-center gap-2 text-sm text-muted">
                            <input
                                type="checkbox"
                                checked={form.data.remember}
                                onChange={(event) => form.setData('remember', event.target.checked)}
                                className="size-4 accent-[#8b5cf6]"
                            />
                            Keep me signed in on this device
                        </label>
                        <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                            Sign in <ArrowRight className="size-4" />
                        </Button>
                    </form>

                    {demoAccounts.length > 0 ? (
                        <div className="mt-8 rounded-2xl border border-line bg-panel p-4">
                            <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                                Demo accounts · password “password”
                            </p>
                            <div className="space-y-1.5">
                                {demoAccounts.map((account) => (
                                    <button
                                        key={account.email}
                                        type="button"
                                        onClick={() =>
                                            form.setData({ email: account.email, password: 'password', remember: true })
                                        }
                                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-white/5"
                                    >
                                        <span className="font-semibold">{account.label}</span>
                                        <span className="text-xs text-muted">{account.email}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
