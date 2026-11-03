import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Homebound — Go home. Miss less.",
  description: "Find a better time to travel home around your academic schedule.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
