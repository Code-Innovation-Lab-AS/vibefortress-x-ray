import { createRoot } from "react-dom/client";
import XRayApp from "../site/src/xray/ui/XRayApp";
import "./tokens.css";

createRoot(document.getElementById("root")!).render(
  <div className="mx-auto max-w-6xl p-4 sm:p-8">
    <h1 className="font-display mb-6 text-[2rem]">X-ray: see what the AI sees</h1>
    <XRayApp />
  </div>,
);
