import { Monitor, Moon, Sun } from 'lucide-react';
import { setTheme, useTheme, type ThemeChoice } from '@/lib/theme';
import { cn } from '@/lib/utils';

const CHOICES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'system', label: 'Auto', icon: Monitor },
];

/** Dark, light or the device's own setting, side by side. */
export function ThemeSwitch({ className }: { className?: string }) {
    const { choice } = useTheme();
    return (
        <div className={cn('flex rounded-xl bg-tint/5 p-0.5', className)} role="group" aria-label="Theme">
            {CHOICES.map(({ value, label, icon: Icon }) => (
                <button
                    key={value}
                    type="button"
                    aria-pressed={choice === value}
                    onClick={() => setTheme(value)}
                    title={value === 'system' ? 'Follow this device’s light or dark setting' : `${label} theme`}
                    className={cn(
                        'flex flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 py-1.5 text-xs font-semibold transition',
                        choice === value
                            ? 'bg-panel text-text shadow-sm ring-1 ring-line'
                            : 'text-muted hover:text-text',
                    )}
                >
                    <Icon className="size-3.5" />
                    {label}
                </button>
            ))}
        </div>
    );
}

/** One button that steps through dark, light and auto, for tight spots like the Live page. */
export function ThemeButton({ className }: { className?: string }) {
    const { choice } = useTheme();
    const at = CHOICES.findIndex((option) => option.value === choice);
    const { label, icon: Icon } = CHOICES[at];
    const next = CHOICES[(at + 1) % CHOICES.length];
    return (
        <button
            type="button"
            onClick={() => setTheme(next.value)}
            title={`Theme: ${label}. Tap for ${next.label.toLowerCase()}.`}
            aria-label={`Theme: ${label}. Switch to ${next.label.toLowerCase()}`}
            className={cn('rounded-lg p-2 text-muted transition hover:bg-tint/5 hover:text-text', className)}
        >
            <Icon className="size-4" />
        </button>
    );
}
