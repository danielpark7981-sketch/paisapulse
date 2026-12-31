import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "PaisaPulse — Built for a Smarter, Leak-Free UPI Life",
  description:
    "Privacy-first Indian cashflow, DuckDB Daily Safe-to-Spend, AutoPay price-creep detector, and NPCI Circular 241 UPI dispute copilot.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${plusJakarta.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-white text-[#44475B] antialiased transition-colors duration-200 dark:bg-[#121212] dark:text-[#F1F2F6]">
        {children}
      </body>
    </html>
  );
}
