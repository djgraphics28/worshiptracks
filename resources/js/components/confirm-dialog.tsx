/**
 * The app's own "are you sure?" dialog, in place of the browser's plain `confirm()`.
 *
 * It mounts itself the first time it is needed, so any page or component can ask, whichever
 * layout it uses.
 */
import { router } from '@inertiajs/react';
import { LoaderCircle, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { cn } from '@/lib/utils';

export interface ConfirmOptions {
    title: string;
    message?: ReactNode;
    /** The button that goes ahead, like "Delete song". */
    confirmLabel?: string;
    /** What that button says while `action` runs, like "Deleting…". */
    busyLabel?: string;
    cancelLabel?: string;
    /** `danger` for deleting and removing, `warning` for stopping something. */
    tone?: 'danger' | 'warning';
    /** Runs once confirmed. The dialog stays open, showing it is busy, until this finishes. */
    action?: () => Promise<unknown>;
}

interface Question extends ConfirmOptions {
    id: number;
    returnFocus: HTMLElement | null;
    answer: (confirmed: boolean) => void;
}

let asking: Question | null = null;
let asked = 0;
let host: HTMLElement | null = null;
const listeners = new Set<() => void>();

function show(question: Question | null) {
    asking = question;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function settle(question: Question, confirmed: boolean) {
    if (asking !== question) return;
    show(null);
    question.answer(confirmed);
}

/**
 * Asks before something that can't be undone. Resolves `true` once confirmed (after `action`
 * finishes, when there is one) and `false` when cancelled.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
    if (!host) {
        host = document.createElement('div');
        document.body.appendChild(host);
        createRoot(host).render(<ConfirmHost />);
    }
    asking?.answer(false);
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise((resolve) => show({ ...options, id: ++asked, returnFocus, answer: resolve }));
}

type DeleteOptions = NonNullable<Parameters<typeof router.delete>[1]>;

/** An Inertia delete that settles when the visit finishes, for a dialog's `action`. */
export function deleteVisit(url: string, options: DeleteOptions = {}) {
    return new Promise<void>((resolve) => {
        router.delete(url, {
            preserveScroll: true,
            ...options,
            onFinish: (visit) => {
                options.onFinish?.(visit);
                resolve();
            },
        });
    });
}

function ConfirmHost() {
    const question = useSyncExternalStore(
        subscribe,
        () => asking,
        () => null,
    );
    return question ? <ConfirmPanel key={question.id} question={question} /> : null;
}

function ConfirmPanel({ question }: { question: Question }) {
    const [busy, setBusy] = useState(false);
    const titleId = useId();
    const messageId = useId();
    const danger = (question.tone ?? 'danger') === 'danger';
    const Icon = danger ? Trash2 : TriangleAlert;

    // The page behind can't be scrolled, clicked or tabbed into while the dialog is open.
    useEffect(() => {
        const page = [...document.body.children].filter(
            (element): element is HTMLElement => element instanceof HTMLElement && element !== host && !element.inert,
        );
        const { overflow, paddingRight } = document.body.style;
        const scrollbar = window.innerWidth - document.documentElement.clientWidth;
        for (const element of page) element.inert = true;
        document.body.style.overflow = 'hidden';
        if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
        return () => {
            for (const element of page) element.inert = false;
            document.body.style.overflow = overflow;
            document.body.style.paddingRight = paddingRight;
            if (!asking) question.returnFocus?.focus();
        };
    }, [question]);

    const cancel = () => {
        if (!busy) settle(question, false);
    };
    const confirm = async () => {
        if (busy) return;
        if (!question.action) {
            settle(question, true);
            return;
        }
        setBusy(true);
        let done = false;
        try {
            await question.action();
            done = true;
        } finally {
            settle(question, done);
        }
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        // The player's shortcuts listen on the whole window: Space would start the song under the dialog.
        event.stopPropagation();
        if (event.key === 'Escape') cancel();
        if (event.key === 'Tab') {
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll('button')];
            const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = event.shiftKey ? buttons.length - 1 : 1;
            buttons.at(at === -1 ? (event.shiftKey ? -1 : 0) : (at + step) % buttons.length)?.focus();
        }
    };

    return (
        <div
            className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-4 light:bg-black/40 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm motion-safe:animate-fade-in sm:items-center"
            onKeyDown={onKeyDown}
            // Menus underneath close on any click outside them; a click in here isn't one.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) cancel();
            }}
        >
            <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={question.message ? messageId : undefined}
                tabIndex={-1}
                className="relative w-full max-w-md overflow-hidden rounded-3xl border border-line bg-panel shadow-2xl shadow-black/60 outline-none light:shadow-black/15 motion-safe:animate-dialog-in"
            >
                <div
                    className={cn(
                        'pointer-events-none absolute -top-28 left-1/2 size-56 -translate-x-1/2 rounded-full blur-3xl',
                        danger ? 'bg-danger/20' : 'bg-gold/15',
                    )}
                />
                <div className="relative px-6 pt-7 pb-6 text-center sm:flex sm:gap-4 sm:text-left">
                    <span
                        className={cn(
                            'mx-auto flex size-14 shrink-0 items-center justify-center rounded-2xl ring-1 sm:mx-0',
                            danger ? 'bg-danger/15 text-danger ring-danger/30' : 'bg-gold/15 text-gold ring-gold/30',
                        )}
                    >
                        <Icon className="size-6" />
                    </span>
                    <div className="mt-4 min-w-0 sm:mt-1">
                        <h2 id={titleId} className="font-display text-xl font-bold tracking-tight text-balance">
                            {question.title}
                        </h2>
                        {question.message ? (
                            <div id={messageId} className="mt-1.5 text-sm leading-relaxed text-muted">
                                {question.message}
                            </div>
                        ) : null}
                    </div>
                </div>
                <div className="relative flex flex-col-reverse gap-2 border-t border-line bg-black/20 px-6 py-4 light:bg-stage/60 sm:flex-row sm:justify-end">
                    <button
                        type="button"
                        autoFocus
                        aria-disabled={busy || undefined}
                        onClick={cancel}
                        className="h-11 rounded-xl border border-line bg-panel-2 px-5 text-sm font-semibold text-text transition hover:border-tint/20 hover:bg-panel-3 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:h-10"
                    >
                        {question.cancelLabel ?? 'Cancel'}
                    </button>
                    <button
                        type="button"
                        aria-disabled={busy || undefined}
                        onClick={() => void confirm()}
                        className={cn(
                            'inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-lg transition aria-disabled:cursor-wait sm:h-10',
                            danger
                                ? 'bg-danger text-white shadow-danger/25 hover:brightness-110'
                                : 'bg-gold text-on-accent shadow-gold/20 hover:brightness-110',
                        )}
                    >
                        {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                        {busy ? (question.busyLabel ?? 'One moment…') : (question.confirmLabel ?? 'Delete')}
                    </button>
                </div>
            </div>
        </div>
    );
}
