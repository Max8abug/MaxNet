import { useEffect, useState } from "react";

export type GifResult = { id: string; title: string; previewUrl: string | null; mediaUrl: string | null };

/** Searches KLIPY while someone types. */
export function useGifSearch(open: boolean, wanted: string) {
  const [results, setResults] = useState<GifResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appKey, setAppKey] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setChecking(true);
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    fetch(`${base}/api/desktop/gif-config`, { credentials: "include", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not check GIF search setup.");
        return response.json() as Promise<{ appKey?: string | null }>;
      })
      .then(config => setAppKey(typeof config.appKey === "string" ? config.appKey : null))
      .catch(() => { if (!controller.signal.aborted) setAppKey(null); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const query = wanted.trim();
    if (!open || !appKey || !query) {
      setResults([]);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const debounce = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: "1", per_page: "24", q: query, content_filter: "medium", format_filter: "gif",
        });
        const response = await fetch(
          `https://api.klipy.com/api/v1/${encodeURIComponent(appKey)}/gifs/search?${params}`,
          { headers: { Accept: "application/json" }, signal: controller.signal },
        );
        if (!response.ok) throw new Error(`KLIPY search failed (${response.status}).`);
        const payload = await response.json() as {
          result?: boolean;
          data?: { data?: Array<{ id?: string | number; slug?: string; title?: string; file?: { md?: { gif?: { url?: string } }; sm?: { gif?: { url?: string } } } }> };
        };
        if (payload.result === false) throw new Error("KLIPY could not complete that search.");
        setResults((payload.data?.data ?? []).map((item, index) => ({
          id: String(item.id ?? item.slug ?? index),
          title: item.title || "GIF",
          previewUrl: item.file?.sm?.gif?.url || item.file?.md?.gif?.url || null,
          mediaUrl: item.file?.md?.gif?.url || item.file?.sm?.gif?.url || null,
        })));
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setResults([]);
          setError(requestError instanceof Error ? requestError.message : "KLIPY search is unavailable.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [appKey, open, wanted]);

  return { results, loading, error, ready: !!appKey, checking };
}
