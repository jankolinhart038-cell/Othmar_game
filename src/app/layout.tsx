import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Othmar",
  description: "A dark fantasy browser RPG",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
