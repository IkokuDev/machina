import type { Metadata, Viewport } from "next";
import "./globals.css";
import PresentationModeBanner from "@/components/PresentationModeBanner";

export const metadata: Metadata = {
  title: "Groundline — Heavy machinery mobilisation, connected.",
  description:
    "Groundline connects customers, machines, operators, inspection, delivery, and payment in one coordinated mobilisation platform.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f4ec",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PresentationModeBanner />
        {children}
      </body>
    </html>
  );
}
