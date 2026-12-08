import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SNS Publisher",
  description: "Personal publishing desk for NOTE and X",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
