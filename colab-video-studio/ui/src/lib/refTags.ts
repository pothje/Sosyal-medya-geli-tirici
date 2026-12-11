import type { PhotoSpec, Shot } from "@/api";

const PIC_TAG_RE = /^<Picture ([1-9]\d*)>$/;
const PIC_TAG_GLOBAL_RE = /<Picture ([1-9]\d*)>/g;

const PHOTO_TAG_RE = /^<ref_image_(\d+)>$/;
const PHOTO_TAG_GLOBAL_RE = /<ref_image_(\d+)>/g;

export const REF_COLOR_COUNT = 8;

export function refColorStyle(index: number): { fg: string; bg: string; border: string } {
  const idx = ((index % REF_COLOR_COUNT) + REF_COLOR_COUNT) % REF_COLOR_COUNT;
  return {
    fg: `var(--ref-${idx}-fg)`,
    bg: `var(--ref-${idx}-bg)`,
    border: `var(--ref-${idx}-border)`,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function trLower(s: string): string {
  return s.replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr-TR");
}

/** Referans dosya yolu veya kullanıcı adından insansı Türkçe `@etiket` üretir (örn. 'Şömine 1' -> '@şömine1'). */
export function slugifyRefHandle(raw: string, taken?: Set<string>): string {
  let s = String(raw || "").trim().replace(/^@+/, "");
  if (s.includes("/") || s.includes("\\")) {
    const file = s.split(/[/\\]/).pop() ?? s;
    s = file.replace(/\.[^.]+$/, "");
  } else {
    s = s.replace(/\.(png|jpe?g|webp|bmp|tiff|mp4|mov|webm)$/i, "");
  }
  s = trLower(s);
  s = s.replace(/^\d+[_\-\s.]+/, "");
  s = s.replace(/-/g, "_");
  s = s.replace(/[^0-9a-zçğıöşüâîû_]+/g, "").replace(/^_+|_+$/g, "").replace(/_{2,}/g, "_");
  if (!s) s = "gorsel";
  const base = `@${s}`;
  if (!taken || !taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

export function promptMentionsHandle(prompt: string, handle: string): boolean {
  if (!prompt || !handle) return false;
  const clean = handle.startsWith("@") ? handle : `@${handle}`;
  const pat = new RegExp(
    `(?:^|[^0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_])${escapeRegExp(clean)}(?=$|[^0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_])`,
    "i",
  );
  return pat.test(prompt);
}

export function replaceHandleInPrompt(prompt: string, oldHandle: string, newHandle: string): string {
  if (!prompt || !oldHandle || oldHandle === newHandle) return prompt;
  const pat = new RegExp(
    `(^|[^0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_])${escapeRegExp(oldHandle)}(?=$|[^0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_])`,
    "gi",
  );
  return prompt.replace(pat, `$1${newHandle}`);
}

/** Birincil `ref` + ek `refs` listesini sıra koruyarak tekilleştirir (en fazla 9). */
export function allShotRefs(shot: Shot): string[] {
  const out: string[] = [];
  if (shot.ref) out.push(shot.ref);
  for (const r of shot.refs ?? []) {
    if (r && !out.includes(r)) out.push(r);
  }
  return out.slice(0, 9);
}

/**
 * Her bağlı video referansı için yapışkan `<Picture N>` etiket haritasını çözer.
 * Backend `Shot.resolved_ref_tags()` ile birebir aynı kuralı uygular.
 */
export function shotRefTagMap(shot: Shot): Record<string, string> {
  const refs = allShotRefs(shot);
  const explicit = shot.ref_tags ?? {};
  const taken = new Set<string>();
  for (const r of refs) {
    const raw = explicit[r];
    if (typeof raw === "string" && PIC_TAG_RE.test(raw.trim())) {
      taken.add(raw.trim());
    }
  }
  const used = new Set<string>();
  const out: Record<string, string> = {};
  refs.forEach((r, idx) => {
    const raw = explicit[r];
    let tag: string;
    if (typeof raw === "string" && PIC_TAG_RE.test(raw.trim())) {
      tag = raw.trim();
    } else {
      let n = idx + 1;
      while (used.has(`<Picture ${n}>`) || taken.has(`<Picture ${n}>`)) {
        n += 1;
      }
      tag = `<Picture ${n}>`;
    }
    used.add(tag);
    out[r] = tag;
  });
  return out;
}

/** Belirli bir video referansının yapışkan `<Picture N>` etiketini döner. */
export function shotRefTag(shot: Shot, relPath: string): string {
  return shotRefTagMap(shot)[relPath] ?? "<Picture 1>";
}

/** `<Picture 3>` -> `#3` kısa rozet etiketi (MiniMax-H3 dışı modellerde). */
export function shotRefNumber(tag: string): number {
  const m = PIC_TAG_RE.exec(tag.trim());
  return m ? Number(m[1]) : 1;
}

/** Video promptundaki bir `<Picture N>` etiketinin benzersiz @handle haritasını döner. */
export function shotRefHandleMap(shot: Shot): Record<string, string> {
  const refs = allShotRefs(shot);
  const explicit = shot.ref_handles ?? {};
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const r of refs) {
    const raw = explicit[r];
    const h = slugifyRefHandle(typeof raw === "string" && raw.trim() ? raw : r, used);
    used.add(h);
    out[r] = h;
  }
  return out;
}

export function renameShotRefHandle(shot: Shot, relPath: string, nextRaw: string): Shot {
  const curMap = shotRefHandleMap(shot);
  const oldHandle = curMap[relPath];
  const others = new Set<string>(
    Object.entries(curMap)
      .filter(([p]) => p !== relPath)
      .map(([, h]) => h),
  );
  const nextHandle = slugifyRefHandle(nextRaw || relPath, others);
  const nextHandles: Record<string, string> = { ...curMap, [relPath]: nextHandle };
  const nextPrompt = oldHandle ? replaceHandleInPrompt(shot.prompt ?? "", oldHandle, nextHandle) : shot.prompt ?? "";
  return { ...shot, ref_handles: nextHandles, prompt: nextPrompt };
}

/**
 * Video sahnesine yeni bir referans görseli ekler ve görsele kalıcı/yapışkan `<Picture N>` + `@handle` atar.
 */
export function addShotRef(
  shot: Shot,
  relPath: string,
  preferredHandle?: string,
): { next: Shot; tag: string; handle: string; duplicate?: boolean; limitReached?: boolean } {
  const refs = allShotRefs(shot);
  const tags = shotRefTagMap(shot);
  const handles = shotRefHandleMap(shot);
  if (refs.includes(relPath)) {
    return {
      next: shot,
      tag: tags[relPath] ?? "<Picture 1>",
      handle: handles[relPath] ?? slugifyRefHandle(relPath),
      duplicate: true,
    };
  }
  if (refs.length >= 9) {
    return { next: shot, tag: "", handle: "", duplicate: true, limitReached: true };
  }
  const usedNums = new Set<number>();
  for (const t of Object.values(tags)) {
    const m = PIC_TAG_RE.exec(t);
    if (m) usedNums.add(Number(m[1]));
  }
  const promptText = shot.prompt ?? "";
  for (const m of promptText.matchAll(PIC_TAG_GLOBAL_RE)) {
    usedNums.add(Number(m[1]));
  }
  let n = 1;
  while (usedNums.has(n)) n += 1;
  const tag = `<Picture ${n}>`;
  const nextTags: Record<string, string> = { ...tags, [relPath]: tag };
  const usedHandles = new Set<string>(Object.values(handles));
  const handle = slugifyRefHandle(preferredHandle?.trim() || relPath, usedHandles);
  const nextHandles: Record<string, string> = { ...handles, [relPath]: handle };

  if (!shot.ref) {
    return {
      next: { ...shot, ref: relPath, ref_tags: nextTags, ref_handles: nextHandles },
      tag,
      handle,
    };
  }
  return {
    next: { ...shot, refs: [...(shot.refs ?? []), relPath], ref_tags: nextTags, ref_handles: nextHandles },
    tag,
    handle,
  };
}

/**
 * Birincil `ref` yuvasındaki görseli "Değiştir" ile güncellerken etiket kimliğini korur.
 */
export function setPrimaryShotRef(
  shot: Shot,
  relPath: string,
  preferredHandle?: string,
): { next: Shot; tag: string; handle: string } {
  if (!shot.ref) {
    const res = addShotRef(shot, relPath, preferredHandle);
    return { next: res.next, tag: res.tag, handle: res.handle };
  }
  const handles = shotRefHandleMap(shot);
  if (shot.ref === relPath) {
    return { next: shot, tag: shotRefTag(shot, relPath), handle: handles[relPath] ?? slugifyRefHandle(relPath) };
  }
  const tags = shotRefTagMap(shot);
  const oldPrimary = shot.ref;
  const existingExtra = (shot.refs ?? []).includes(relPath);
  if (existingExtra) {
    const keptTag = tags[relPath] ?? "<Picture 1>";
    const keptHandle = handles[relPath] ?? slugifyRefHandle(relPath);
    delete tags[oldPrimary];
    delete handles[oldPrimary];
    return {
      next: {
        ...shot,
        ref: relPath,
        refs: (shot.refs ?? []).filter((r) => r !== relPath),
        ref_tags: tags,
        ref_handles: Object.keys(handles).length > 0 ? handles : undefined,
      },
      tag: keptTag,
      handle: keptHandle,
    };
  }
  const inheritedTag = tags[oldPrimary] ?? "<Picture 1>";
  delete tags[oldPrimary];
  tags[relPath] = inheritedTag;
  delete handles[oldPrimary];
  const usedHandles = new Set<string>(Object.values(handles));
  const nextHandle = slugifyRefHandle(preferredHandle?.trim() || relPath, usedHandles);
  handles[relPath] = nextHandle;
  return {
    next: { ...shot, ref: relPath, ref_tags: tags, ref_handles: handles },
    tag: inheritedTag,
    handle: nextHandle,
  };
}

/**
 * Video referansını (birincil `ref` veya ek `refs` içinden) kaldırır.
 */
export function removeShotRef(shot: Shot, relPath: string): Shot {
  const tags = shotRefTagMap(shot);
  const handles = shotRefHandleMap(shot);
  delete tags[relPath];
  delete handles[relPath];

  let nextRef: string | undefined = shot.ref;
  let nextRefs: string[] = (shot.refs ?? []).filter((r) => r !== relPath);

  if (shot.ref === relPath) {
    if (nextRefs.length > 0) {
      nextRef = nextRefs[0];
      nextRefs = nextRefs.slice(1);
    } else {
      nextRef = undefined;
    }
  }

  return {
    ...shot,
    ref: nextRef,
    refs: nextRefs,
    ref_tags: Object.keys(tags).length > 0 ? tags : undefined,
    ref_handles: Object.keys(handles).length > 0 ? handles : undefined,
  };
}

/** Video promptunda geçip de hiçbir bağlı referansa ait olmayan (silinmiş) `<Picture N>` etiketlerini bulur. */
export function orphanShotPictureTags(shot: Shot): string[] {
  const active = new Set(Object.values(shotRefTagMap(shot)));
  const found = new Map<number, string>();
  for (const m of (shot.prompt ?? "").matchAll(PIC_TAG_GLOBAL_RE)) {
    const tag = m[0];
    if (!active.has(tag)) {
      found.set(Number(m[1]), tag);
    }
  }
  return Array.from(found.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, tag]) => tag);
}

// ---------------------------------------------------------------------------
// Fotoğraf (PhotoSpec) Yapışkan Etiketleri (<ref_image_N>)
// ---------------------------------------------------------------------------

export function allPhotoRefs(spec: PhotoSpec): string[] {
  const out: string[] = [];
  if (spec.layout) out.push(spec.layout);
  for (const r of spec.refs ?? []) {
    if (r) out.push(r);
  }
  return out;
}

/**
 * Her fotoğraf girdisi (`layout` + `refs`) için yapışkan `<ref_image_N>` haritasını çözer.
 * Backend `Photo.resolved_ref_tags()` ile birebir aynı kuralı uygular.
 */
export function photoRefTagMap(spec: PhotoSpec): Record<string, string> {
  const refs = allPhotoRefs(spec);
  const explicit = spec.ref_tags ?? {};
  const taken = new Set<string>();
  for (const r of refs) {
    const raw = explicit[r];
    if (typeof raw === "string" && PHOTO_TAG_RE.test(raw.trim())) {
      taken.add(raw.trim());
    }
  }
  const used = new Set<string>();
  const out: Record<string, string> = {};
  refs.forEach((r, idx) => {
    const raw = explicit[r];
    let tag: string;
    if (typeof raw === "string" && PHOTO_TAG_RE.test(raw.trim())) {
      tag = raw.trim();
    } else {
      let n = idx;
      while (used.has(`<ref_image_${n}>`) || taken.has(`<ref_image_${n}>`)) {
        n += 1;
      }
      tag = `<ref_image_${n}>`;
    }
    used.add(tag);
    out[r] = tag;
  });
  return out;
}

export function photoRefTag(spec: PhotoSpec, relPath: string): string {
  return photoRefTagMap(spec)[relPath] ?? "<ref_image_0>";
}

export function photoRefShortBadge(tag: string): string {
  const m = PHOTO_TAG_RE.exec(tag.trim());
  return m ? `#${m[1]}` : "#0";
}

export function photoRefHandleMap(spec: PhotoSpec): Record<string, string> {
  const refs = allPhotoRefs(spec);
  const explicit = spec.ref_handles ?? {};
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const r of refs) {
    const raw = explicit[r];
    const h = slugifyRefHandle(typeof raw === "string" && raw.trim() ? raw : r, used);
    used.add(h);
    out[r] = h;
  }
  return out;
}

export function renamePhotoRefHandle(spec: PhotoSpec, relPath: string, nextRaw: string): PhotoSpec {
  const curMap = photoRefHandleMap(spec);
  const oldHandle = curMap[relPath];
  const others = new Set<string>(
    Object.entries(curMap)
      .filter(([p]) => p !== relPath)
      .map(([, h]) => h),
  );
  const nextHandle = slugifyRefHandle(nextRaw || relPath, others);
  const nextHandles: Record<string, string> = { ...curMap, [relPath]: nextHandle };
  const nextPrompt = oldHandle ? replaceHandleInPrompt(spec.prompt ?? "", oldHandle, nextHandle) : spec.prompt ?? "";
  return { ...spec, ref_handles: nextHandles, prompt: nextPrompt };
}

export function addPhotoRef(
  spec: PhotoSpec,
  relPath: string,
  preferredHandle?: string,
): { next: PhotoSpec; tag: string; handle: string; duplicate?: boolean } {
  const tags = photoRefTagMap(spec);
  const handles = photoRefHandleMap(spec);
  const cur = spec.refs ?? [];
  if (spec.layout === relPath || cur.includes(relPath)) {
    return {
      next: spec,
      tag: tags[relPath] ?? "<ref_image_0>",
      handle: handles[relPath] ?? slugifyRefHandle(relPath),
      duplicate: true,
    };
  }
  const usedNums = new Set<number>();
  for (const t of Object.values(tags)) {
    const m = PHOTO_TAG_RE.exec(t);
    if (m) usedNums.add(Number(m[1]));
  }
  for (const m of (spec.prompt ?? "").matchAll(PHOTO_TAG_GLOBAL_RE)) {
    usedNums.add(Number(m[1]));
  }
  let n = 0;
  while (usedNums.has(n)) n += 1;
  const tag = `<ref_image_${n}>`;
  const usedHandles = new Set<string>(Object.values(handles));
  const handle = slugifyRefHandle(preferredHandle?.trim() || relPath, usedHandles);
  return {
    next: {
      ...spec,
      refs: [...cur, relPath],
      ref_tags: { ...tags, [relPath]: tag },
      ref_handles: { ...handles, [relPath]: handle },
    },
    tag,
    handle,
  };
}

export function setPhotoLayout(
  spec: PhotoSpec,
  relPath: string,
  preferredHandle?: string,
): { next: PhotoSpec; tag: string; handle: string } {
  const tags = photoRefTagMap(spec);
  const handles = photoRefHandleMap(spec);
  if (spec.layout === relPath) {
    return {
      next: spec,
      tag: tags[relPath] ?? "<ref_image_0>",
      handle: handles[relPath] ?? slugifyRefHandle(relPath),
    };
  }
  const curRefs = spec.refs ?? [];
  if (curRefs.includes(relPath)) {
    const keptTag = tags[relPath] ?? "<ref_image_0>";
    const keptHandle = handles[relPath] ?? slugifyRefHandle(relPath);
    if (spec.layout) {
      delete tags[spec.layout];
      delete handles[spec.layout];
    }
    return {
      next: {
        ...spec,
        layout: relPath,
        refs: curRefs.filter((r) => r !== relPath),
        ref_tags: tags,
        ref_handles: Object.keys(handles).length > 0 ? handles : undefined,
      },
      tag: keptTag,
      handle: keptHandle,
    };
  }
  if (spec.layout) {
    const inheritedTag = tags[spec.layout] ?? "<ref_image_0>";
    delete tags[spec.layout];
    tags[relPath] = inheritedTag;
    delete handles[spec.layout];
    const usedHandles = new Set<string>(Object.values(handles));
    const nextHandle = slugifyRefHandle(preferredHandle?.trim() || relPath, usedHandles);
    handles[relPath] = nextHandle;
    return { next: { ...spec, layout: relPath, ref_tags: tags, ref_handles: handles }, tag: inheritedTag, handle: nextHandle };
  }
  const usedNums = new Set<number>();
  for (const t of Object.values(tags)) {
    const m = PHOTO_TAG_RE.exec(t);
    if (m) usedNums.add(Number(m[1]));
  }
  for (const m of (spec.prompt ?? "").matchAll(PHOTO_TAG_GLOBAL_RE)) {
    usedNums.add(Number(m[1]));
  }
  let n = 0;
  while (usedNums.has(n)) n += 1;
  const tag = `<ref_image_${n}>`;
  tags[relPath] = tag;
  const usedHandles = new Set<string>(Object.values(handles));
  const nextHandle = slugifyRefHandle(preferredHandle?.trim() || relPath, usedHandles);
  handles[relPath] = nextHandle;
  return { next: { ...spec, layout: relPath, ref_tags: tags, ref_handles: handles }, tag, handle: nextHandle };
}

export function removePhotoLayout(spec: PhotoSpec): PhotoSpec {
  const tags = photoRefTagMap(spec);
  const handles = photoRefHandleMap(spec);
  if (spec.layout) {
    delete tags[spec.layout];
    delete handles[spec.layout];
  }
  return {
    ...spec,
    layout: null,
    ref_tags: Object.keys(tags).length > 0 ? tags : undefined,
    ref_handles: Object.keys(handles).length > 0 ? handles : undefined,
  };
}

export function removePhotoRef(spec: PhotoSpec, relPath: string): PhotoSpec {
  const tags = photoRefTagMap(spec);
  const handles = photoRefHandleMap(spec);
  delete tags[relPath];
  delete handles[relPath];
  return {
    ...spec,
    refs: (spec.refs ?? []).filter((r) => r !== relPath),
    ref_tags: Object.keys(tags).length > 0 ? tags : undefined,
    ref_handles: Object.keys(handles).length > 0 ? handles : undefined,
  };
}

export function orphanPhotoRefTags(spec: PhotoSpec): string[] {
  const active = new Set(Object.values(photoRefTagMap(spec)));
  const found = new Map<number, string>();
  for (const m of (spec.prompt ?? "").matchAll(PHOTO_TAG_GLOBAL_RE)) {
    const tag = m[0];
    if (!active.has(tag)) {
      found.set(Number(m[1]), tag);
    }
  }
  return Array.from(found.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, tag]) => tag);
}

/** Verilen yetim etiketleri prompttan temizler, artan boşluk ve virgülleri toparlar. */
export function stripTagsFromPrompt(prompt: string, tags: string[]): string {
  if (!tags.length) return prompt;
  let out = prompt;
  for (const tag of tags) {
    const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?:,\\s*)?${esc}(?:\\s*,)?`, "g"), " ");
  }
  return out
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/^[\s,—–-]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
