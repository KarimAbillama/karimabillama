/**
 * Files kept on EDGE's own server: drawings (PDF), site photos and documents. The bytes live on disk
 * under FILES_DIR (default ./data/files), named by their SHA-256 so the same file is stored once. The
 * database keeps who uploaded what and where it belongs. Only listed file types are accepted, the type
 * comes from the file name (never from the browser), and the first bytes must match it (A-54).
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

const TYPES: Record<string, { mime: string; magic?: number[] }> = {
  pdf: { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  jpg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  jpeg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  png: { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  webp: { mime: "image/webp" },
  heic: { mime: "image/heic" },
  dwg: { mime: "application/acad" },
  dxf: { mime: "application/dxf" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [0x50, 0x4b] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b] },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: [0x50, 0x4b] },
};
export const ALLOWED_EXTENSIONS = Object.keys(TYPES);
/** Types a browser may show inline; everything else downloads. */
export const INLINE_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export const filesDir = () => path.resolve(process.env.FILES_DIR || path.join("data", "files"));

export function cleanName(name: string) {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f<>:"|?*]/g, "_").trim();
  return base.slice(-200) || "file";
}

/** Checks the type and content; returns the problem or the detected type. */
export function inspect(name: string, data: Buffer): { ok: true; mime: string } | { ok: false; message: string } {
  const ext = path.extname(name).slice(1).toLowerCase();
  const t = TYPES[ext];
  if (!t) return { ok: false, message: `Files of type .${ext || "?"} are not accepted. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}.` };
  if (!data.length) return { ok: false, message: "The file is empty." };
  if (data.length > MAX_FILE_BYTES) return { ok: false, message: "The file is larger than 50 MB." };
  if (t.magic && !t.magic.every((b, i) => data[i] === b)) return { ok: false, message: `The file content is not a valid .${ext} file.` };
  return { ok: true, mime: t.mime };
}

export function store(data: Buffer) {
  const sha256 = createHash("sha256").update(data).digest("hex");
  const storageKey = `${sha256.slice(0, 2)}/${sha256}`;
  const full = path.join(filesDir(), storageKey);
  if (!existsSync(full)) {
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, data, { flag: "wx" });
  }
  return { sha256, storageKey };
}

export function open(storageKey: string) {
  if (!/^[0-9a-f]{2}\/[0-9a-f]{64}$/.test(storageKey)) throw new Error("Bad storage key");
  const full = path.join(filesDir(), storageKey);
  return existsSync(full) ? createReadStream(full) : null;
}
