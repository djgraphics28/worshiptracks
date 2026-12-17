import { Head, usePage } from '@inertiajs/react';
import { Drum, GuitarElectric, KeyboardMusic, MicVocal } from 'lucide-react';
import type { ReactNode } from 'react';
import { EqualizerMark } from '@/components/ui';
import type { SharedProps } from '@/types';

/** The sign-in, sign-up and invite pages: a stage on the left, the form on the right. */
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
    const { app } = usePage<SharedProps>().props;

    return (
        <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
            <Head title={title} />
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
                                    className="flex size-14 items-center justify-center rounded-2xl border border-tint/10 bg-tint/5 backdrop-blur"
                                >
                                    <Icon className="size-7 text-text/80" />
                                </span>
                            ))}
                        </div>
                        <h1 className="font-display text-5xl leading-[1.05] font-bold tracking-tight">
                            Every part covered,
                            <br />
                            <span className="bg-gradient-to-r from-primary-2 to-gold bg-clip-text text-transparent">
                                every set.
                            </span>
                        </h1>
                        <p className="mt-5 max-w-md text-lg text-muted">
                            Multitracks for your worship team or band. When the drummer is away, switch the drum track
                            on and play with confidence.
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

            <div className="flex items-center justify-center px-safe-6 pt-safe-6 pb-safe-6">
                <div className="w-full max-w-sm">
                    <div className="mb-8 flex items-center gap-3 lg:hidden">
                        <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-white">
                            <EqualizerMark className="h-4" />
                        </span>
                        <span className="font-display text-lg font-bold">{app.name}</span>
                    </div>
                    {children}
                </div>
            </div>
        </div>
    );
}
