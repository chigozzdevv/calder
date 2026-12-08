import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import { Footer } from "@/components/footer";
import { Navbar } from "@/components/navbar";
import { RouteShell } from "@/components/route-shell";
import { WalletProvider } from "@/components/wallet-provider";

const inter = localFont({
  src: "./fonts/InterVariable.woff2",
  variable: "--font-inter",
  display: "swap",
  weight: "100 900",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-space",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Calder — Shared Liquidity Vault for Solana Markets",
  description:
    "Instant counterparty liquidity for Solana perps and prediction markets. Deposit USDC once to back every listed market.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.className} ${inter.variable} ${spaceGrotesk.variable} dark`}>
      <body className="min-h-screen bg-[#0f0f1b] text-[#F3F4F8] antialiased selection:bg-[#EA6A32]/30 selection:text-white">
        <WalletProvider>
          <RouteShell>
            <Navbar />
            <main className="flex-1">{children}</main>
            <Footer />
          </RouteShell>
        </WalletProvider>
      </body>
    </html>
  );
}
