import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Paycheck Planner",
  description: "Split your bills into pay periods, tick them off, save, and pay off debt faster, with an AI budgeting assistant.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Financial Freedom", statusBarStyle: "black-translucent" },
  icons: { icon: "/ff-icon-192.png", apple: "/ff-apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1240e0" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
