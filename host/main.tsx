import { createRoot } from "react-dom/client";
import XRayApp from "../site/src/xray/ui/XRayApp";
import "./tokens.css";

// The tool's dark tokens hang on [data-theme="dark"], as on the site; here they follow the system setting.
const dark = matchMedia("(prefers-color-scheme: dark)");
const theme = () => { document.documentElement.dataset.theme = dark.matches ? "dark" : "light"; };
theme();
dark.addEventListener("change", theme);

createRoot(document.getElementById("root")!).render(
  // The tool's tokens and grey canvas hang on .xr (D-762), as on the site's page.
  <div className="xr" style={{ background: "var(--xr-canvas)", minHeight: "100vh", padding: "clamp(10px, 1.6vw, 20px)" }}>
    <div style={{ maxWidth: 1440, margin: "0 auto", display: "flex", flexDirection: "column", gap: "clamp(10px, 1.6vw, 20px)" }}>
      <XRayApp hero={<h1 style={{ margin: 0, fontSize: "clamp(40px, 5.4vw, 72px)", fontWeight: 500, letterSpacing: "-0.035em", lineHeight: 1 }}>See what the AI reads</h1>} />
    </div>
  </div>,
);
