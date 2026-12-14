import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { initAuth } from "@/lib/auth";
import "./index.css";

initAuth();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const baseUrl = window.location.origin + import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${baseUrl}sw.js`).catch(() => {});
  });
}
