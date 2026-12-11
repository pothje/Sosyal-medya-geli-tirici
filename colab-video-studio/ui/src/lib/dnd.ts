// Birlesik Stüdyo Surukle-Birak (Drag & Drop) Protokolu
// Hem uygulama ici (Kutuphane <-> Proje <-> Sahne <-> Karsilastir) hem de masaustu dosya birakmayi destekler.

export const CVS_MEDIA_MIME = "application/x-cvs-media";

export type DragMediaPayload =
  | {
      source: "library";
      assetId: string;
      refId: string;
      label: string;
      url: string;
      handle?: string;
      mediaKind: "image" | "video";
    }
  | {
      source: "project";
      project: string;
      relPath: string;
      label: string;
      url: string;
      mediaKind: "image" | "video";
      itemId?: string;
      itemKind?: "photo" | "shot";
    };

export function setDragMedia(e: React.DragEvent, payload: DragMediaPayload): void {
  try {
    e.dataTransfer.setData(CVS_MEDIA_MIME, JSON.stringify(payload));
    e.dataTransfer.setData("text/plain", payload.label);
    e.dataTransfer.effectAllowed = "copy";
  } catch {
    /* WebView fallback */
  }
}

export function getDragMedia(e: React.DragEvent): DragMediaPayload | null {
  try {
    const raw = e.dataTransfer.getData(CVS_MEDIA_MIME);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DragMediaPayload;
    if (parsed && (parsed.source === "library" || parsed.source === "project")) {
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function isMediaDragEvent(e: React.DragEvent): boolean {
  const types = Array.from(e.dataTransfer?.types ?? []);
  return types.includes(CVS_MEDIA_MIME) || types.includes("Files");
}

/** `/files/<project>/<rel>?v=...` bicimindeki URL'den proje-ici goreli yolu cikarir. */
export function extractRelPathFromUrl(url: string | null | undefined, project: string): string | null {
  if (!url) return null;
  const clean = url.split("?")[0];
  const prefix = `/files/${project}/`;
  const idx = clean.indexOf(prefix);
  if (idx >= 0) {
    return decodeURIComponent(clean.slice(idx + prefix.length));
  }
  const encodedPrefix = `/files/${encodeURIComponent(project)}/`;
  const eIdx = clean.indexOf(encodedPrefix);
  if (eIdx >= 0) {
    return decodeURIComponent(clean.slice(eIdx + encodedPrefix.length));
  }
  return null;
}

export function inferAssetKindFromFile(fileName: string): "references" | "control" | "audio" | "scenes" {
  const lower = fileName.toLowerCase();
  if (/\.(mp4|mov|webm)$/.test(lower)) return "control";
  if (/\.(mp3|wav|m4a|flac|ogg)$/.test(lower)) return "audio";
  if (/\.blend$/.test(lower)) return "scenes";
  return "references";
}

export function isVideoFileName(fileName: string): boolean {
  return /\.(mp4|mov|webm)(\?.*)?$/i.test(fileName);
}
