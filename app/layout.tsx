import type { ReactNode } from "react";
import "allo-font/allo.css";
import "../client/src/styles.css";

export const metadata = {
  title: "Suits",
  description: "Private Texas Hold'em for friends. Host a table, share the invite, and play.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="theme-color" content="#05070b" />
        <meta property="og:title" content="Suits" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>{children}</body>
    </html>
  );
}
