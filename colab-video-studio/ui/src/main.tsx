import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/tailwind.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <TooltipProvider delayDuration={300}>
      <App />
    </TooltipProvider>
  </React.StrictMode>,
);
