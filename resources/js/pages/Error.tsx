import { Head, Link } from '@inertiajs/react';
import { EqualizerMark } from '@/components/ui';

interface Props {
    error: { status: number; message: string };
}

export default function Error({ error }: Props) {
    return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-safe-6 pt-safe-6 pb-safe-6 text-center">
            <Head title={`${error.status}`} />
            <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/20 text-primary-2">
                <EqualizerMark className="h-6" playing={false} />
            </span>
            <p className="font-display text-5xl font-bold">{error.status}</p>
            <p className="max-w-sm text-muted">{error.message}</p>
            <Link
                href="/"
                className="rounded-xl bg-tint/5 px-4 py-2 text-sm font-semibold hover:bg-tint/10 pointer-coarse:py-3"
            >
                Back home
            </Link>
        </div>
    );
}
