import { clsx, type ClassValue } from 'clsx';

export function cn(...classes: ClassValue[]) {
    return clsx(classes);
}

export const SONG_COLORS: Record<string, string> = {
    violet: '#8b5cf6',
    amber: '#f59e0b',
    sky: '#0ea5e9',
    emerald: '#10b981',
    rose: '#f43f5e',
    orange: '#f97316',
    teal: '#14b8a6',
    indigo: '#6366f1',
};

export function songColor(name: string) {
    return SONG_COLORS[name] ?? SONG_COLORS.violet;
}

export function formatTime(seconds: number) {
    const safe = Math.max(0, seconds || 0);
    const minutes = Math.floor(safe / 60);
    const rest = Math.floor(safe % 60);
    return `${minutes}:${rest.toString().padStart(2, '0')}`;
}

export function formatDate(value: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, options).format(new Date(year, month - 1, day));
}

export function formatBytes(bytes: number) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
