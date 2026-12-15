import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShifaCare Family Clinic — Booking Assistant",
  description:
    "AI Clinic Booking Assistant for ShifaCare Family Clinic, Islamabad",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900 font-sans">
        {children}
      </body>
    </html>
  );
}
