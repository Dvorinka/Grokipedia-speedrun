import type { Metadata } from "next";

import ToastProvider from "@/components/toast-provider";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grokipedia Speedrun",
  description: "Wikipedia-style speedrun on top of Grokipedia"
};

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen overflow-x-hidden bg-background text-foreground grok-bg">
        <div className="flex min-h-screen flex-col">
          <SiteHeader />
          <main className="flex w-full flex-1 px-8 pb-10 pt-24">
            <ToastProvider>{props.children}</ToastProvider>
          </main>
        </div>
      </body>
    </html>
  );
}
