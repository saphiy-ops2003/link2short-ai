import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { GlobalRenderStatus } from "@/components/GlobalRenderStatus";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Link2Short AI",
  description: "Biến bài báo thành video ngắn dọc 9:16 với kịch bản, hình ảnh và giọng đọc.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-950 text-zinc-100">
        {children}
        <GlobalRenderStatus />
      </body>
    </html>
  );
}
