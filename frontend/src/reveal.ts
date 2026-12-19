import { useEffect } from "react";

// One scroll reveal for the whole site: anything marked data-reveal rises into
// place the first time it comes into view. Without IntersectionObserver, or
// with reduced motion asked for, everything simply shows.
export function useReveal(key: unknown) {
  useEffect(() => {
    const root = document.documentElement;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || typeof IntersectionObserver === "undefined") {
      root.classList.remove("motion");
      return;
    }
    root.classList.add("motion");
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          seen.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    document.querySelectorAll("[data-reveal]:not(.in)").forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [key]);
}
