/**
 * Dark, light, or whatever the device is set to. Saved per device rather than per account: a phone
 * on a dark stage and the office computer can each have their own.
 *
 * resources/views/app.html applies the saved choice before the page paints; keep the two in step.
 */
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'dark' | 'light' | 'system';

const KEY = 'worshiptracks.theme';
const STAGE = { dark: '#07080c', light: '#f3f4f8' };
const listeners = new Set<() => void>();

function systemIsLight() {
    return window.matchMedia('(prefers-color-scheme: light)').matches;
}

export function themeChoice(): ThemeChoice {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return saved === 'light' || saved === 'system' ? saved : 'dark';
}

/** Whether the app shows light right now, once "system" is worked out. */
export function isLight(choice: ThemeChoice = themeChoice()) {
    return choice === 'light' || (choice === 'system' && systemIsLight());
}

function apply() {
    const light = isLight();
    const root = document.documentElement;
    // Every colour changes at once, instead of each element fading at its own speed.
    root.classList.add('theme-switching');
    root.classList.toggle('light', light);
    root.classList.toggle('dark', !light);
    void getComputedStyle(root).color;
    setTimeout(() => root.classList.remove('theme-switching'), 1);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? STAGE.light : STAGE.dark);
    for (const listener of listeners) listener();
}

export function setTheme(choice: ThemeChoice) {
    localStorage.setItem(KEY, choice);
    apply();
}

if (typeof window !== 'undefined') {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', apply);
    window.addEventListener('storage', (event) => {
        if (event.key === KEY) apply();
    });
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The saved choice, and whether it means light right now. */
export function useTheme() {
    const choice = useSyncExternalStore(subscribe, themeChoice, (): ThemeChoice => 'dark');
    const light = useSyncExternalStore(
        subscribe,
        () => isLight(),
        () => false,
    );
    return { choice, light };
}

/**
 * For marks drawn on a canvas, which can't use the `.ink` class: on light, pale colours are
 * darkened the way `.ink` darkens text.
 */
export function inkFor(hex: string, light: boolean) {
    if (!light) return hex;
    const value = Number.parseInt(hex.slice(1, 7), 16);
    const channel = (shift: number) =>
        Math.round(((value >> shift) & 255) * 0.62)
            .toString(16)
            .padStart(2, '0');
    return `#${channel(16)}${channel(8)}${channel(0)}`;
}
