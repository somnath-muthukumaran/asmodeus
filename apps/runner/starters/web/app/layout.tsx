import type { Metadata } from "next";
import type { ReactNode } from "react";
import { product } from "../lib/product.ts";
import "./style.css";

export const metadata: Metadata = { title: product };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
