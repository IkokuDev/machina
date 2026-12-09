import type { Metadata, Viewport } from "next";
import "./globals.css";
import PresentationModeBanner from "@/components/PresentationModeBanner";

export const metadata: Metadata = {
  title: "Groundline — Heavy machinery mobilisation, connected.",
  description:
    "Groundline connects customers, machines, operators, inspection, delivery, and payment in one coordinated mobilisation platform — for construction and for mining equipment mobilisation and project operations.",
  openGraph: {
    title: "Groundline — Heavy machinery & mining mobilisation, connected.",
    description:
      "Source verified heavy equipment, capable operators, inspection and lowbed mobilisation for construction, mine and quarry sites.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Groundline — Heavy machinery & mining mobilisation, connected.",
    description:
      "One platform for construction and mining equipment mobilisation: machines, operators, PDI, lowbed delivery, shifts and escrowed settlement.",
  },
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
