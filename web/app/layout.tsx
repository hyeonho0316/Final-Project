import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Walk or Bus? KENTECH Commute",
  description: "2D commute simulator from Bitgaram-dong to KENTECH using public bus stop data",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}</body>
    </html>
  );
}
