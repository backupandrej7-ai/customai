import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Supreme AI",
    template: "%s | Supreme AI"
  },
  description: "Enterprise email automation with AI rule orchestration."
};

export default function RootLayout({
  children
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var stripInjectedHydrationAttrs = function(root) {
                    if (!root || root.nodeType !== 1) {
                      return;
                    }

                    if (root.hasAttribute("bis_skin_checked")) {
                      root.removeAttribute("bis_skin_checked");
                    }

                    var nested = root.querySelectorAll ? root.querySelectorAll("[bis_skin_checked]") : [];
                    for (var index = 0; index < nested.length; index += 1) {
                      nested[index].removeAttribute("bis_skin_checked");
                    }
                  };

                  stripInjectedHydrationAttrs(document.documentElement);

                  var observer = new MutationObserver(function(mutations) {
                    for (var mutationIndex = 0; mutationIndex < mutations.length; mutationIndex += 1) {
                      var mutation = mutations[mutationIndex];

                      if (mutation.type === "attributes" && mutation.target) {
                        stripInjectedHydrationAttrs(mutation.target);
                      }

                      if (mutation.addedNodes) {
                        for (var nodeIndex = 0; nodeIndex < mutation.addedNodes.length; nodeIndex += 1) {
                          stripInjectedHydrationAttrs(mutation.addedNodes[nodeIndex]);
                        }
                      }
                    }
                  });

                  observer.observe(document.documentElement, {
                    subtree: true,
                    childList: true,
                    attributes: true,
                    attributeFilter: ["bis_skin_checked"]
                  });

                  var stored = localStorage.getItem("supreme-ai-theme") || "system";
                  var resolved = stored === "system"
                    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
                    : stored;
                  if (resolved === "dark") {
                    document.documentElement.classList.add("dark");
                  } else {
                    document.documentElement.classList.remove("dark");
                  }
                  document.documentElement.style.colorScheme = resolved;
                } catch (error) {}
              })();
            `
          }}
        />
      </head>
      <body suppressHydrationWarning className="antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
