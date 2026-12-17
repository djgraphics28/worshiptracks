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

/** Sends JSON with another method, such as PUT or DELETE, and reads a JSON reply. */
export async function send<T>(method: 'PUT' | 'DELETE', url: string, body?: object): Promise<Reply<T>> {
    try {
        const response = await fetch(url, {
            method,
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        const data: unknown = await response.json().catch(() => null);
        return {
            ok: response.ok,
            status: response.status,
            data: response.ok ? (data as T) : null,
            error: response.ok ? null : explain(response.status, data),
        };
    } catch {
        return { ok: false, status: 0, data: null, error: 'The connection was lost.' };
    }
}

export interface FileReply {
    ok: boolean;
    blob: Blob | null;
    name: string | null;
    error: string | null;
}

/** Posts a form and receives a file back, reporting upload progress (0–100). */
export function postForFile(url: string, body: FormData, onProgress?: (percent: number) => void) {
    return new Promise<FileReply>((resolve) => {
        const request = new XMLHttpRequest();
        request.open('POST', url);
        request.responseType = 'blob';
        request.setRequestHeader('Accept', 'application/json');
        request.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        request.setRequestHeader('X-XSRF-TOKEN', xsrfToken());
        if (onProgress) {
            request.upload.onprogress = (event) => {
                if (event.lengthComputable) onProgress((event.loaded / event.total) * 100);
            };
        }
        request.onload = async () => {
            const blob = request.response as Blob;
            if (request.status >= 200 && request.status < 300) {
                const disposition = request.getResponseHeader('Content-Disposition') ?? '';
                const name =
                    /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1] ??
                    /filename="?([^";]+)"?/i.exec(disposition)?.[1];
                resolve({ ok: true, blob, name: name ? decodeURIComponent(name) : null, error: null });
                return;
            }
            let data: unknown = null;
            try {
                data = JSON.parse(await blob.text());
            } catch {
                // not JSON
            }
            resolve({ ok: false, blob: null, name: null, error: explain(request.status, data) });
        };
        request.onerror = () => resolve({ ok: false, blob: null, name: null, error: 'The connection was lost.' });
        request.send(body);
    });
}

/** Saves a file the app sent back, as if it had been downloaded. */
export function saveFile(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function explain(status: number, data: unknown) {
    const errors = (data as { errors?: Record<string, string | string[]> } | null)?.errors;
    const first = errors ? Object.values(errors)[0] : null;
    if (first) return Array.isArray(first) ? first[0] : first;
    if (status === 413) return 'The file is too big to upload.';
    if (status === 403) return 'You are not allowed to do this. Try reloading the page.';
    return `Something went wrong (error ${status}).`;
}
