import localFont from "next/font/local";
import "@/app/globals.css";

const display = localFont({ src: "../../src/app/fonts/DeliusSwashCaps-Regular.ttf", variable: "--font-display" });
const body = localFont({ src: "../../src/app/fonts/Geist-Variable.woff2", variable: "--font-body" });
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${display.variable} ${body.variable}`}><body>{children}</body></html>;
}
