import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Kentälle | Vapaat tenniskentät Uudellamaalla",
  description: "Löydä vapaa tenniskenttä. Vertaa Uudenmaan hallien vapaita aikoja ja hintoja yhdessä paikassa ja varaa suoraan hallilta.",
  applicationName: "Kentälle",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f6f5f0" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="fi"><body>{children}</body></html>;
}
