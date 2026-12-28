export type Video = { id: number; name: string; createdAt: string };
export type Shelf = { canManage: boolean; videos: Video[] };

class RequestFailed extends Error {
  constructor(message: string, readonly retry: boolean) { super(message); }
}

async function call<T>(path: string, method = "GET", body?: object | Blob, signal?: AbortSignal): Promise<T> {
  const piece = body instanceof Blob;
  let response: Response;
  try {
    response = await fetch(`/api/videos${path}`, {
      method, credentials: "include", signal,
      ...(body ? { headers: { "Content-Type": piece ? "application/octet-stream" : "application/json" }, body: piece ? body : JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestFailed("The connection dropped. Try again.", true);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new RequestFailed(result?.error || "Something went wrong. Try again.", response.status >= 500 || response.status === 423);
  return result;
}

export const videoFile = (id: number) => `/api/videos/${id}/file`;
export const listVideos = () => call<Shelf>("");
export const renameVideo = (id: number, name: string) => call<Video>(`/${id}`, "PATCH", { name });
export const deleteVideo = (id: number) => call(`/${id}`, "DELETE");

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(signal.reason); }, { once: true });
});

/** Sends a video piece by piece, riding out short connection drops. */
export async function uploadVideo(file: File, name: string, onProgress: (part: number) => void, signal: AbortSignal): Promise<Video> {
  const { id, pieceBytes } = await call<{ id: string; pieceBytes: number }>("/uploads", "POST", { name, size: file.size }, signal);
  try {
    let sent = 0;
    let failures = 0;
    while (sent < file.size) {
      try {
        const piece = file.slice(sent, sent + pieceBytes);
        sent = (await call<{ received: number }>(`/uploads/${id}?offset=${sent}`, "PUT", piece, signal)).received;
        failures = 0;
        onProgress(sent / file.size);
      } catch (error) {
        if (!(error instanceof RequestFailed) || !error.retry || ++failures > 6) throw error;
        await wait(Math.min(15_000, 1000 * 2 ** (failures - 1)), signal);
      }
    }
    return await call<Video>(`/uploads/${id}/finish`, "POST", undefined, signal);
  } catch (error) {
    void call(`/uploads/${id}`, "DELETE").catch(() => {}); // free the space at once
    throw error;
  }
}

/** Whether this browser can show the file, checked before spending time uploading it. */
export function canPlay(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (ok: boolean) => { window.clearTimeout(timer); video.onerror = null; video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); resolve(ok); };
    const timer = window.setTimeout(() => done(true), 10_000); // unsure: let it through
    video.onloadedmetadata = () => done(video.videoWidth > 0);
    video.onerror = () => done(false);
    video.muted = true;
    video.preload = "metadata";
    video.src = url;
  });
}
