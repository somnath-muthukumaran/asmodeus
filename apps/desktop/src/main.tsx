import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./index.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("The page has no root element.");
}

const render = (page: ReactNode) =>
  createRoot(root).render(<StrictMode>{page}</StrictMode>);

// The page of the shared parts is for development; a release leaves it out.
if (import.meta.env.DEV && location.pathname === "/parts") {
  void import("./parts/gallery/Gallery.tsx").then(({ Gallery }) =>
    render(<Gallery />),
  );
} else {
  render(<App />);
}
