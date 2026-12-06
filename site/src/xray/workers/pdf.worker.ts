/* pdf.js's own worker, with X-ray's network relay in front of it so the counter sees the engine files it fetches. */
import "./net-relay";
import "pdfjs-dist/build/pdf.worker.mjs";
