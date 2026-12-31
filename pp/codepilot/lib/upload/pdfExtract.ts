/**
 * PDF text extraction (server-side, Node runtime). `pdf-parse` reads the buffer in
 * memory; nothing is written to disk. The result is capped so a 500-page PDF does
 * not flood the database or the prompt.
 *
 * The library is loaded through `createRequire` so the bundler never touches
 * pdfjs-dist (bundled copies lose their worker/cmap resolution and fail on valid files).
 */
import { createRequire } from "node:module";
import { PDF_MAX_PROMPT_CHARS } from "@/lib/ai/attachmentText";

export { PDF_MAX_PROMPT_CHARS };
export const PDF_MAX_STORED_CHARS = 100 * 1024;

export interface PdfExtract {
  text: string;
  pages: number;
  truncated: boolean;
}

type PdfParseFn = (data: Buffer, options?: { max?: number }) => Promise<{ numpages: number; text: string }>;

let loader: Promise<PdfParseFn> | null = null;

function getPdfParse(): Promise<PdfParseFn> {
  if (!loader) {
    loader = new Promise<PdfParseFn>((resolve, reject) => {
      try {
        // Resolve from the project root so the call works regardless of the output chunk's location.
        const require = createRequire(`${process.cwd()}/`);
        const mod = require("pdf-parse/lib/pdf-parse.js") as PdfParseFn | { default: PdfParseFn };
        resolve((typeof mod === "function" ? mod : mod.default) as PdfParseFn);
      } catch (err) {
        loader = null;
        reject(err);
      }
    });
  }
  return loader;
}

export async function extractPdfText(buffer: Buffer): Promise<PdfExtract> {
  const parse = await getPdfParse();
  let result: Awaited<ReturnType<PdfParseFn>>;
  try {
    // Pass a plain Uint8Array: the server runtime exposes a Buffer polyfill whose
    // toString() differs from Node's, and pdfjs-dist 1.10 mis-parses the xref table with it.
    result = await parse(new Uint8Array(buffer) as Buffer, { max: 200 });
  } catch (err) {
    throw new Error(err instanceof Error ? `Could not read the PDF: ${err.message}` : "Could not read the PDF.");
  }
  const raw = (result.text ?? "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const truncated = raw.length > PDF_MAX_STORED_CHARS;
  return { text: truncated ? raw.slice(0, PDF_MAX_STORED_CHARS) : raw, pages: result.numpages ?? 0, truncated };
}
