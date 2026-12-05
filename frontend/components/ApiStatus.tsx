"use client";

import { useEffect, useState } from "react";
import { API_BASE, health } from "@/lib/api";
import type { HealthResponse } from "@/lib/types";

type State = { kind: "checking" } | { kind: "ok"; data: HealthResponse } | { kind: "down"; reason: string };

export function ApiStatus() {
  const [s, setS] = useState<State>({ kind: "checking" });

  useEffect(() => {
    let alive = true;
    health()
      .then((data) => alive && setS({ kind: "ok", data }))
      .catch((e) => alive && setS({ kind: "down", reason: e.message }));
    return () => { alive = false; };
  }, []);

  const host = API_BASE.replace(/^https?:\/\//, "");

  if (s.kind === "checking")
    return <span className="chip" title={API_BASE}>checking backend…</span>;

  if (s.kind === "down")
    return (
      <span className="chip chip-rose" title={s.reason + " · " + API_BASE}>
        backend offline · {host}
      </span>
    );

  return (
    <span className="chip chip-mint" title={API_BASE}>
      <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--mint)]" />
      {s.data.mock_mode ? "mock mode" : "live gemini"} · {host}
    </span>
  );
}
