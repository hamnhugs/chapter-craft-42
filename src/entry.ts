// What index.html runs. A stranger gets the front page, which is already on
// screen, and nothing else is downloaded; everyone else goes straight into the
// app (main.tsx). The choice is made before the first paint by the gate that
// scripts/frontDoor.ts writes into the page: `front` on <html> means a stranger.
import { startDemo, stopDemo } from "@/front/front";

declare global { interface Window { __ccFonts?: () => Promise<unknown>; __ccWarm?: () => void } }

const root = document.documentElement;
let opening = false;

function openApp() {
  if (opening) return;
  opening = true;
  stopDemo();
  document.querySelectorAll("#front .fd-cta").forEach((a) => a.setAttribute("aria-busy", "true"));
  void window.__ccFonts?.();
  import("./main").then(
    () => { document.getElementById("front")?.remove(); root.classList.remove("front"); window.scrollTo(0, 0); },
    () => { window.location.reload(); }, // the address already says where to go
  );
}

if (!root.classList.contains("front")) openApp();
else {
  startDemo();
  window.addEventListener("hashchange", () => { if (window.location.hash.startsWith("#/")) openApp(); });
  // Fetched as a finger comes near the button, not before.
  for (const a of document.querySelectorAll('#front a[href^="#/auth"]')) {
    for (const near of ["pointerenter", "touchstart", "focus"]) a.addEventListener(near, () => window.__ccWarm?.(), { once: true, passive: true });
  }
}
