/*
 * Multipart upload in the format of ESP3D's upload handlers (upload-files.cpp,
 * upload-updatefw.cpp): each file's size goes first, as "<name>S", so the
 * firmware can check the upload is complete.
 */

import { AuthError } from "./espauth";

/** Builds the form: path, then "<dir><name>S" = size and "myfiles" per file. */
export function uploadForm(path: string, dir: string, files: File[]): FormData {
    const form = new FormData();
    form.append("path", path);
    for (const f of files) {
        form.append(`${dir}${f.name}S`, String(f.size));
        form.append("myfiles", f, dir + f.name);
    }
    return form;
}

/** POSTs the form and parses the JSON answer. onProgress gets 0..100. */
export function postForm<T>(url: string, form: FormData, onProgress: (pct: number) => void): Promise<T> {
    // fetch() cannot report upload progress.
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
        xhr.onload = () => {
            if (xhr.status === 401) return reject(new AuthError());
            if (xhr.status !== 200) return reject(new Error(`Upload failed (${xhr.status})`));
            try {
                resolve(JSON.parse(xhr.responseText) as T);
            } catch {
                reject(new Error("Upload failed: bad answer"));
            }
        };
        xhr.onerror = () => reject(new Error("Upload failed: no answer"));
        xhr.send(form);
    });
}
