import type { CSSProperties } from "react";

// The pictures and the positions in cellar.json are both produced by
// scripts/monitor-room/cellar.py; re-render there rather than editing them.
export const at = ({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }): CSSProperties => ({
  left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%`,
});

export async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/hidden-room/${path}`, {
    method, credentials: "include",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "The line is dead. Try again.");
  return result;
}
