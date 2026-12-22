import "@shared/memory-bar.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./lib/theme";
import "./styles.css";

// Electron hides the native title bar: leave room for the window controls
// (right on Windows and Linux, traffic lights on the left on macOS).
if (window.mito) {
  const mac = /Mac/i.test(navigator.userAgent);
  const root = document.documentElement;
  root.dataset.platform = mac ? "mac" : "other";
  root.style.setProperty(mac ? "--mac-inset" : "--win-controls", mac ? "78px" : "148px");
  // The window buttons sit over the rail's top on macOS: start it below them.
  if (mac) root.style.setProperty("--mac-rail", "24px");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
