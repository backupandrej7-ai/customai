"use client";

import { useEffect } from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";

export function NavigationWarmup({ hrefs }: { hrefs: string[] }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const pendingHrefs = hrefs.filter((href) => href !== pathname);
    if (pendingHrefs.length === 0) {
      return;
    }

    const warmRoutes = () => {
      for (const href of pendingHrefs) {
        router.prefetch(href as Route);
      }
    };

    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(() => {
        warmRoutes();
      });

      return () => {
        window.cancelIdleCallback(idleId);
      };
    }

    const timeoutId = globalThis.setTimeout(() => {
      warmRoutes();
    }, 250);

    return () => {
      globalThis.clearTimeout(timeoutId);
    };
  }, [hrefs, pathname, router]);

  return null;
}
