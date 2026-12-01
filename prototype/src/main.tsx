// Spectral UI prototype — authored by Claude.
// V6: a small explicit hash router so the single-file build keeps working everywhere (file://,
// static hosting, the Spectral server):  #/ → landing · #/workspace → workspace ·
// #/workspace/sample/<key> → workspace on that sample. Back/forward work (real history entries).
// The workspace keeps its in-memory state across landing visits (see Root).
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Landing } from "./Landing.tsx";
import { parseRoute } from "./route.ts";

function Root() {
  const [hash, setHash] = useState(() => location.hash);
  const [visits, setVisits] = useState(0); // bumps on every hash change, so a repeated sample link is seen
  useEffect(() => {
    const f = () => { setHash(location.hash); setVisits((n) => n + 1); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const route = parseRoute(hash);
  const inWorkspace = route.view === "workspace";
  // V7 (ChatGPT review #5): once opened, the workspace stays mounted (hidden) while the landing is
  // shown, so Back/Home never silently discards edits or an uploaded photo. Memory only: nothing
  // is written to storage, so photos are never persisted and a reload starts clean.
  const [wsMounted, setWsMounted] = useState(inWorkspace);
  useEffect(() => { if (inWorkspace) setWsMounted(true); }, [inWorkspace]);
  const first = useRef(true);
  useEffect(() => {
    document.title = inWorkspace ? "Spectral workspace" : "Spectral: bring your circuits to life";
    if (first.current) { first.current = false; return; } // don't steal focus on first load
    window.scrollTo(0, 0);
    // move focus to the visible view's heading so keyboard and screen-reader users land in the right place
    requestAnimationFrame(() => document.querySelector<HTMLElement>(inWorkspace ? ".app h1[tabindex]" : ".landing h1[tabindex]")?.focus({ preventScroll: true }));
  }, [inWorkspace]);
  return (
    <>
      {!inWorkspace && <Landing />}
      {(wsMounted || inWorkspace) && (
        <div hidden={!inWorkspace}>
          <App initialSample={inWorkspace ? route.sample : undefined} sampleRequest={visits} />
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Root />);
