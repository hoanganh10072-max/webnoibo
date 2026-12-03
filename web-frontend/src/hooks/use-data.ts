"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "@/lib/api";
export function useData<T = any>(url: string | null) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState({ background: false });
  const lastUrl = useRef<string | null>(null);
  const reload = useCallback(
    () => setRevision({ background: false }),
    [],
  );
  const refresh = useCallback(
    () => setRevision({ background: true }),
    [],
  );
  useEffect(() => {
    let active = true;
    const sameUrl = lastUrl.current === url;
    lastUrl.current = url;
    if (!url) {
      setLoading(false);
      return;
    }
    if (!revision.background || !sameUrl) setLoading(true);
    setError("");
    api<T>(url)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [url, revision]);
  return { data, error, loading, reload, refresh };
}
export function useDebounce(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), 300);
    return () => clearTimeout(t);
  }, [value]);
  return debounced;
}
