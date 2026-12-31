"use client";

/** XHR upload so the browser gets progress events (fetch does not expose them without streams). */
import type { ChatFileRecord } from "@/lib/ai/protocol";

export class UploadError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function uploadChatFile(file: File, conversationId: string | null, onProgress?: (fraction: number) => void): Promise<{ file: ChatFileRecord; conversationId: string | null }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file, file.name);
    if (conversationId) form.append("conversationId", conversationId);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/chat/upload");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.onerror = () => reject(new UploadError("Could not reach the server.", "NETWORK"));
    xhr.onload = () => {
      const body = (xhr.response ?? {}) as { file?: ChatFileRecord; conversationId?: string | null; message?: string; error?: string };
      if (xhr.status >= 200 && xhr.status < 300 && body.file) {
        onProgress?.(1);
        resolve({ file: body.file, conversationId: body.conversationId ?? null });
      } else {
        reject(new UploadError(body.message ?? body.error ?? `Upload failed (${xhr.status})`, body.error, xhr.status));
      }
    };
    xhr.send(form);
  });
}

export function downloadUrl(url: string, filename?: string) {
  const a = document.createElement("a");
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Fetch a binary route and save it with a filename from the Content-Disposition header. */
export async function downloadFromApi(url: string, fallbackName: string) {
  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? "Download failed.");
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const name = disposition.match(/filename="?([^";]+)"?/)?.[1] ?? fallbackName;
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  downloadUrl(objectUrl, name);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
    const err = new Error(body.message ?? body.error ?? `Request failed (${res.status})`) as Error & { code?: string; status?: number; retryAfter?: number };
    err.code = body.error;
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
