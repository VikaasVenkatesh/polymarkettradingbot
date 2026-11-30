import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "One-Week Paper Run · Polymarket Copy Trader",
  description: "Watch the copy-trading algorithm trade paper money against live Polymarket prices for one week.",
};

export default function ShowcaseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
