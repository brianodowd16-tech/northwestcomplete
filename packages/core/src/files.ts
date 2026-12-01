/**
 * Employee files and function sheets: the documents HR keeps for each person (with sign-off), and the
 * briefs for weddings and corporate events, shared with the staff rostered on them.
 */
export class FilesError extends Error {}

export const DOC_CATEGORIES = {
  contract: { name: "Contract or letter", staffMayUpload: false },
  policy: { name: "Policy or handbook", staffMayUpload: false },
  certificate: { name: "Training certificate", staffMayUpload: true },
  medical: { name: "Medical or sick certificate", staffMayUpload: true },
  review: { name: "Review or meeting notes", staffMayUpload: false },
  other: { name: "Other", staffMayUpload: true },
} as const;
export type DocCategory = keyof typeof DOC_CATEGORIES;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "application/pdf": { ext: "pdf", magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  "image/png": { ext: "png", magic: (b) => b.subarray(1, 4).toString("latin1") === "PNG" },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(8, 12).toString("latin1") === "WEBP" },
};

/**
 * Accepts a PDF or photo sent as a data URL: checks the type against the file's own first bytes (so a
 * renamed file can't slip through) and the size. Office documents aren't accepted: save them as PDF.
 */
export function parseUpload(dataUrl: string | null | undefined, fileName: string) {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!m) throw new FilesError("Choose a PDF or a photo");
  const t = TYPES[m[1]];
  if (!t) throw new FilesError("Upload a PDF or a photo (save Word documents as PDF first)");
  const data = Buffer.from(m[2], "base64");
  if (data.length > MAX_FILE_BYTES) throw new FilesError("That file is over 5 MB");
  if (!t.magic(data)) throw new FilesError("That file isn't what its name says");
  const base = fileName.replace(/\.[^.]*$/, "").replace(/[^\w .()-]+/g, "").trim().slice(0, 80) || "document";
  return { mime: m[1], data, fileName: `${base}.${t.ext}`, size: data.length };
}

/** Never ID cards, passports, permits or PPS numbers: right to work is recorded as type and expiry only. */
export function checkDocTitle(title: string) {
  const t = title.trim();
  if (!t) throw new FilesError("Give the document a title");
  if (/\b(passport|pps|public services card|driving licen[cs]e|id card|gnib|irp card|residence permit)\b/i.test(t)) throw new FilesError("Don't upload ID or permit copies or PPS numbers: record right to work as its type and expiry in HR instead");
  return t.slice(0, 120);
}

export type SignoffKind = "sop" | "course" | "document";

// ---------------------------------------------------------------- function sheets

export const FUNCTION_KINDS = { wedding: "Wedding", corporate: "Corporate event", private: "Private party", other: "Other function" } as const;
export type FunctionKind = keyof typeof FUNCTION_KINDS;

export function checkFunction(f: { title: string; kind: string; startsAt: Date; endsAt: Date; guests: number }) {
  if (!f.title.trim()) throw new FilesError("Name the function, e.g. Murphy–Kelly wedding");
  if (!(f.kind in FUNCTION_KINDS)) throw new FilesError("Choose the kind of function");
  if (!(f.endsAt > f.startsAt)) throw new FilesError("It has to finish after it starts");
  if (f.endsAt.getTime() - f.startsAt.getTime() > 3 * 86_400_000) throw new FilesError("Split functions longer than three days");
  if (!Number.isInteger(f.guests) || f.guests < 0 || f.guests > 5000) throw new FilesError("Check the number of guests");
}

/**
 * Who a function sheet is shared with: managers, anyone added by hand, and everyone with a published
 * shift that overlaps the function (set-up and clear-down included by the shift times themselves).
 */
export function sharedWith(fn: { startsAt: Date; endsAt: Date; extraStaff: string[] }, shifts: { staffId: string; startsAt: Date; endsAt: Date; published: boolean }[]) {
  const ids = new Set(fn.extraStaff);
  for (const s of shifts) if (s.published && s.startsAt < fn.endsAt && s.endsAt > fn.startsAt) ids.add(s.staffId);
  return [...ids];
}
