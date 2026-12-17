import { Snackbars } from "@/components/snackbar";
import type { Metadata } from "next";
import "./globals.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: "NextRole | Find your next fit",
  description: "Find jobs that fit your experience, understand gaps, and prioritise applications with clear evidence.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={cn("font-sans", geist.variable)}><body>{children}<Snackbars /></body></html>;
}
