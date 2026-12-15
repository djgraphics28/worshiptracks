export interface Reply<T> {
    ok: boolean;
    status: number;
    data: T | null;
    /** The first validation message, or a plain explanation of what went wrong. */
    error: string | null;
}

function xsrfToken() {
    const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));
    return cookie ? decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)) : '';
}

/** Posts JSON or a form to the app and reads a JSON reply, reporting upload progress (0–100). */
export function post<T>(url: string, body: FormData | object, onProgress?: (percent: number) => void) {
    return new Promise<Reply<T>>((resolve) => {
        const request = new XMLHttpRequest();
        request.open('POST', url);
        request.setRequestHeader('Accept', 'application/json');
        request.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        request.setRequestHeader('X-XSRF-TOKEN', xsrfToken());
        if (onProgress) {
            request.upload.onprogress = (event) => {
                if (event.lengthComputable) onProgress((event.loaded / event.total) * 100);
            };
        }
        request.onload = () => {
            let data: unknown = null;
            try {
                data = JSON.parse(request.responseText);
            } catch {
                // A redirect after a form post lands on an HTML page: that's a success too.
            }
            const ok = request.status >= 200 && request.status < 300;
            resolve({
                ok,
                status: request.status,
                data: ok ? (data as T) : null,
                error: ok ? null : explain(request.status, data),
            });
        };
        request.onerror = () => resolve({ ok: false, status: 0, data: null, error: 'The connection was lost.' });
        if (body instanceof FormData) {
            request.send(body);
        } else {
            request.setRequestHeader('Content-Type', 'application/json');
            request.send(JSON.stringify(body));
        }
    });
}

function explain(status: number, data: unknown) {
    const errors = (data as { errors?: Record<string, string | string[]> } | null)?.errors;
    const first = errors ? Object.values(errors)[0] : null;
    if (first) return Array.isArray(first) ? first[0] : first;
    if (status === 413) return 'The file is too big to upload.';
    if (status === 403) return 'You are not allowed to do this. Try reloading the page.';
    return `Something went wrong (error ${status}).`;
}
