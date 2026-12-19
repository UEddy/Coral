import { type AnchorHTMLAttributes, useEffect, useState } from "react";

// Two pages and no router: the landing page at / and the app at /app. Links
// between them change the path in place; Vercel and `vite preview` serve
// index.html for /app, so a reload or a shared link lands on the same page.

export type Page = "landing" | "app";

const pageOf = (path: string): Page => (/^\/app\/?$/.test(path) ? "app" : "landing");

export function usePage(): Page {
  const [page, setPage] = useState<Page>(() => pageOf(window.location.pathname));
  useEffect(() => {
    const onPop = () => setPage(pageOf(window.location.pathname));
    window.addEventListener("popstate", onPop);
    window.addEventListener("coral:navigate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("coral:navigate", onPop);
    };
  }, []);
  return page;
}

/** Go to a path ("/app", "/app#guard", "/#rules") without reloading. */
export function navigate(to: string) {
  const url = new URL(to, window.location.href);
  const samePage = pageOf(url.pathname) === pageOf(window.location.pathname);
  window.history.pushState(null, "", url.pathname + url.hash);
  window.dispatchEvent(new Event("coral:navigate"));
  // Let the new page render, then go to its anchor or the top.
  requestAnimationFrame(() => {
    const target = url.hash ? document.getElementById(url.hash.slice(1)) : null;
    if (target) target.scrollIntoView({ behavior: samePage ? "smooth" : "auto" });
    else window.scrollTo({ top: 0 });
  });
}

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    />
  );
}
