import { X } from 'lucide-react';
import {
    useEffect,
    type ButtonHTMLAttributes,
    type InputHTMLAttributes,
    type ReactNode,
    type SelectHTMLAttributes,
    type TextareaHTMLAttributes,
} from 'react';
import { cn } from '@/lib/utils';

type Tone = 'primary' | 'ghost' | 'outline' | 'danger' | 'live';

export function Button({
    tone = 'primary',
    size = 'md',
    className,
    ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
    return (
        <button
            type="button"
            {...props}
            className={cn(
                'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition select-none disabled:cursor-not-allowed disabled:opacity-50',
                size === 'sm' && 'h-8 px-3 text-xs',
                size === 'md' && 'h-10 px-4 text-sm',
                size === 'lg' && 'h-12 px-5 text-base',
                tone === 'primary' && 'bg-primary text-white shadow-lg shadow-primary/25 hover:bg-primary-2',
                tone === 'ghost' && 'text-muted hover:bg-white/5 hover:text-text',
                tone === 'outline' && 'border border-line bg-panel-2 text-text hover:border-white/20 hover:bg-panel-3',
                tone === 'danger' && 'bg-danger/15 text-danger hover:bg-danger/25',
                tone === 'live' && 'bg-live text-black hover:bg-green-400',
                className,
            )}
        />
    );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
    return <div className={cn('rounded-2xl border border-line bg-panel/80 backdrop-blur', className)}>{children}</div>;
}

export function Field({
    label,
    error,
    hint,
    children,
}: {
    label: ReactNode;
    error?: string;
    hint?: ReactNode;
    children: ReactNode;
}) {
    return (
        <label className="block space-y-1.5">
            <span className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</span>
            {children}
            {error ? (
                <span className="block text-xs font-medium text-danger">{error}</span>
            ) : hint ? (
                <span className="block text-xs text-dim">{hint}</span>
            ) : null}
        </label>
    );
}

const inputClass =
    'w-full rounded-xl border border-line bg-stage/60 px-3.5 py-2.5 text-sm text-text placeholder:text-dim outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...props} className={cn(inputClass, className)} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea {...props} className={cn(inputClass, 'min-h-24', className)} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
    return <select {...props} className={cn(inputClass, 'appearance-none pr-8', className)} />;
}

export function Badge({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                className,
            )}
            style={color ? { background: `${color}22`, color } : undefined}
        >
            {children}
        </span>
    );
}

export function Modal({
    open,
    onClose,
    title,
    children,
    wide,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: ReactNode;
    wide?: boolean;
}) {
    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;
    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-[10vh] backdrop-blur-sm"
            onMouseDown={onClose}
        >
            <div
                className={cn(
                    'w-full rounded-2xl border border-line bg-panel p-6 shadow-2xl',
                    wide ? 'max-w-2xl' : 'max-w-md',
                )}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <div className="mb-5 flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold">{title}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-text"
                        aria-label="Close"
                    >
                        <X className="size-4" />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
    return (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
            <div className="mb-3 text-dim">{icon}</div>
            <p className="font-display font-semibold">{title}</p>
            {children ? <div className="mt-2 max-w-sm text-sm text-muted">{children}</div> : null}
        </div>
    );
}

/** A little animated equaliser, used as the brand mark. */
export function EqualizerMark({ className, playing = true }: { className?: string; playing?: boolean }) {
    return (
        <span className={cn('inline-flex items-end gap-[3px]', className)} aria-hidden>
            {[0.9, 0.5, 1, 0.7].map((height, index) => (
                <span
                    key={index}
                    className={cn('w-[4px] rounded-full bg-current', playing && 'eq-bar')}
                    style={{ height: `${height * 100}%`, animationDelay: `${index * 0.15}s` }}
                />
            ))}
        </span>
    );
}
