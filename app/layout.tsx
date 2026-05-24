import type { Metadata, Viewport } from "next";
import "./globals.css";
import { TopNav } from "@/components/top-nav";
import { SwRegister } from "@/components/sw-register";

export const metadata: Metadata = {
  title: "Plate IQ — Meal Scanner",
  description:
    "Snap a photo, get the most accurate nutrition breakdown on the planet. Macros, micros, hidden extras, daily progress.",
  manifest: "/manifest.webmanifest",
  applicationName: "Plate IQ",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Plate IQ" },
  openGraph: {
    title: "Plate IQ — Meal Scanner",
    description: "Snap a photo. Know exactly what's on your plate.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0d10",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <SwRegister />
        <TopNav />
        <main className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 pb-24">{children}</main>
      </body>
    </html>
  );
}
