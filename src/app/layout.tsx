import {TooltipProvider} from "@/components/ui/tooltip";
import {Suspense} from "react";
import {NavigationProgress} from "@/components/navigation-progress";
import { Snackbars } from "@/components/snackbar";
import { StoreProvider } from "@/store/provider";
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
  return <html lang="en" className={cn("font-sans", geist.variable)}><body><StoreProvider><TooltipProvider><Suspense fallback={null}><NavigationProgress/></Suspense>{children}<Snackbars /></TooltipProvider></StoreProvider></body></html>;
}
