import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AtSign, Image as ImageIcon, Loader2 } from "lucide-react";
import { api, LibraryAsset } from "@/api";
import { refColorStyle, slugifyRefHandle } from "@/lib/refTags";
import { cn } from "@/lib/utils";

const CAT_SHORT: Record<string, string> = {
  characters: "Karakter",
  environments: "Mekan",
  products: "Ürün",
  props: "Aksesuar",
  visual_styles: "Stil",
  lighting: "Işık",
  camera: "Kamera",
};

let cachedAssets: LibraryAsset[] | null = null;

export type AttachedPromptRef = {
  path: string;
  handle: string;
  legacyTag?: string;
  name: string;
  thumbUrl?: string | null;
  colorIdx: number;
};

type Props = {
  id?: string;
  value: string;
  onChange: (nextPrompt: string) => void;
  placeholder?: string;
  className?: string;
  editorClassName?: string;
  attachedRefs?: AttachedPromptRef[];
  enableHandles?: boolean;
  menuPlacement?: "up" | "down";
  /** Seçilen kütüphane varlığını projeye bağlar; dönen etiket (örn. `@şömine1`) prompt içine yazılır. */
  onSelectAsset?: (asset: LibraryAsset) => Promise<string | null>;
};

const TR_CHAR_CLASS = "0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function trLower(s: string): string {
  return s.replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr-TR");
}

function renderHighlightedSegments(text: string, attachedRefs: AttachedPromptRef[]): ReactNode {
  if (!text) return "\n";
  const tokenToColor = new Map<string, number>();
  const rawTokens: string[] = [];
  for (const r of attachedRefs) {
    if (r.handle) {
      const low = trLower(r.handle);
      if (!tokenToColor.has(low)) {
        tokenToColor.set(low, r.colorIdx);
        rawTokens.push(r.handle);
      }
    }
    if (r.legacyTag) {
      const lowTag = trLower(r.legacyTag);
      if (!tokenToColor.has(lowTag)) {
        tokenToColor.set(lowTag, r.colorIdx);
        rawTokens.push(r.legacyTag);
      }
    }
  }
  if (rawTokens.length === 0) {
    return text.endsWith("\n") ? `${text}\u200b` : text;
  }

  rawTokens.sort((a, b) => b.length - a.length);
  const handleAlts = rawTokens.filter((t) => t.startsWith("@")).map((t) => escapeRegExp(t));
  const tagAlts = rawTokens.filter((t) => !t.startsWith("@")).map((t) => escapeRegExp(t));

  const partsPattern: string[] = [];
  if (handleAlts.length > 0) {
    partsPattern.push(`(?:${handleAlts.join("|")})(?=$|[^${TR_CHAR_CLASS}])`);
  }
  if (tagAlts.length > 0) {
    partsPattern.push(`(?:${tagAlts.join("|")})`);
  }
  const re = new RegExp(`(${partsPattern.join("|")})`, "gi");

  const out: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;
  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const tok = match[0];
    // @ etiketinden hemen önce alfanümerik varsa e-posta vb. say, boyama
    if (tok.startsWith("@") && start > 0 && new RegExp(`[${TR_CHAR_CLASS}]`).test(text[start - 1])) {
      continue;
    }
    if (start > lastIdx) {
      out.push(text.slice(lastIdx, start));
    }
    const colorIdx = tokenToColor.get(trLower(tok));
    if (colorIdx !== undefined) {
      const st = refColorStyle(colorIdx);
      out.push(
        <mark
          key={`tk-${keyIdx++}`}
          style={{
            color: st.fg,
            backgroundColor: st.bg,
            boxShadow: `inset 0 -1.5px 0 ${st.border}`,
          }}
          className="rounded-[3px]"
        >
          {tok}
        </mark>,
      );
    } else {
      out.push(tok);
    }
    lastIdx = start + tok.length;
  }
  if (lastIdx < text.length) {
    out.push(text.slice(lastIdx));
  }
  if (text.endsWith("\n")) {
    out.push("\u200b");
  }
  return out;
}

export function PromptHandleTextarea({
  id,
  value,
  onChange,
  placeholder,
  className,
  editorClassName,
  attachedRefs = [],
  enableHandles = true,
  menuPlacement = "down",
  onSelectAsset,
}: Props) {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const [assets, setAssets] = useState<LibraryAsset[]>(cachedAssets ?? []);
  const [loading, setLoading] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mentionRange, setMentionRange] = useState<{ start: number; end: number; query: string } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const ensureLoaded = useCallback(async () => {
    if (cachedAssets && cachedAssets.length > 0) {
      setAssets(cachedAssets);
      return;
    }
    setLoading(true);
    try {
      const res = await api.library({});
      cachedAssets = res.assets ?? [];
      setAssets(cachedAssets);
    } catch {
      /* optional */
    } finally {
      setLoading(false);
    }
  }, []);

  const syncScroll = () => {
    if (taRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = taRef.current.scrollTop;
      backdropRef.current.scrollLeft = taRef.current.scrollLeft;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const detectMention = (text: string, cursor: number) => {
    if (!enableHandles) {
      setMenuOpen(false);
      setMentionRange(null);
      return;
    }
    const before = text.slice(0, cursor);
    const match = /(?:^|\s)@([0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_\-]*)$/.exec(before);
    if (!match) {
      setMenuOpen(false);
      setMentionRange(null);
      return;
    }
    const query = match[1] ?? "";
    const atPos = before.lastIndexOf("@");
    setMentionRange({ start: atPos, end: cursor, query });
    setActiveIndex(0);
    setMenuOpen(true);
    ensureLoaded();
  };

  const sceneMatches = useMemo(() => {
    const q = trLower((mentionRange?.query ?? "").trim());
    if (!q) return attachedRefs;
    return attachedRefs.filter(
      (r) => trLower(`${r.handle} ${r.name}`).includes(q),
    );
  }, [attachedRefs, mentionRange?.query]);

  const libraryMatches = useMemo(() => {
    const q = trLower((mentionRange?.query ?? "").trim());
    if (!q) return assets.slice(0, 12);
    return assets
      .filter((a) => {
        const handle = String((a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ?? "");
        const slug = slugifyRefHandle(a.name);
        return trLower(`${a.name} ${a.id} ${handle} ${slug} ${(a.tags ?? []).join(" ")}`).includes(q);
      })
      .slice(0, 12);
  }, [assets, mentionRange?.query]);

  const totalOptions = sceneMatches.length + libraryMatches.length;

  useEffect(() => {
    if (activeIndex >= totalOptions) setActiveIndex(0);
  }, [totalOptions, activeIndex]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onWinKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
      }
    };
    const onWinClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onWinKey);
    window.addEventListener("mousedown", onWinClick);
    return () => {
      window.removeEventListener("keydown", onWinKey);
      window.removeEventListener("mousedown", onWinClick);
    };
  }, [menuOpen]);

  const insertTextAtMention = (inserted: string) => {
    const start = mentionRange ? mentionRange.start : (taRef.current?.selectionStart ?? value.length);
    const end = mentionRange ? mentionRange.end : (taRef.current?.selectionEnd ?? value.length);
    const prefix = value.slice(0, start);
    const suffix = value.slice(end);
    const needsLeadSpace = prefix.length > 0 && !/\s$/.test(prefix);
    const leadStr = needsLeadSpace ? " " : "";
    const trailStr = suffix.startsWith(" ") || !suffix ? (suffix ? "" : " ") : " ";
    const next = `${prefix}${leadStr}${inserted}${trailStr}${suffix}`;
    const caret = prefix.length + leadStr.length + inserted.length + (trailStr === " " ? 1 : 0);
    onChange(next);
    setMentionRange(null);
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.focus();
        taRef.current.setSelectionRange(caret, caret);
      }
    });
  };

  const applySceneSelection = (refItem: AttachedPromptRef) => {
    setMenuOpen(false);
    insertTextAtMention(refItem.handle);
  };

  const applyLibrarySelection = async (asset: LibraryAsset) => {
    setMenuOpen(false);
    setAttaching(true);
    try {
      let refHandle: string | null = null;
      if (onSelectAsset) {
        refHandle = await onSelectAsset(asset);
      }
      const fallback = slugifyRefHandle(asset.name);
      const inserted = refHandle || fallback;
      insertTextAtMention(inserted);
    } finally {
      setAttaching(false);
    }
  };

  const triggerManualMenu = () => {
    const el = taRef.current;
    const pos = el?.selectionStart ?? value.length;
    const prefix = value.slice(0, pos);
    const suffix = value.slice(pos);
    const lead = prefix.length > 0 && !/\s$/.test(prefix) ? " @" : "@";
    const next = `${prefix}${lead}${suffix}`;
    const nextCursor = prefix.length + lead.length;
    onChange(next);
    ensureLoaded();
    setMentionRange({ start: nextCursor - 1, end: nextCursor, query: "" });
    setActiveIndex(0);
    setMenuOpen(true);
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.focus();
        taRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const highlighted = useMemo(
    () => renderHighlightedSegments(value, attachedRefs),
    [value, attachedRefs],
  );

  return (
    <div ref={rootRef} className={cn("relative flex flex-col", className)}>
      <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-xl border border-input bg-card focus-within:ring-2 focus-within:ring-ring/60">
        {/* Eş Zamanlı Renkli Etiket Önizleme Katmanı (0px farkla metnin altında) */}
        <div
          ref={backdropRef}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden px-3.5 py-2.5 pb-8 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground",
            editorClassName,
          )}
        >
          {highlighted}
        </div>

        <textarea
          ref={taRef}
          id={id}
          value={value}
          placeholder={placeholder}
          onScroll={syncScroll}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            detectMention(nextVal, e.target.selectionStart ?? nextVal.length);
          }}
          onClick={(e) => {
            const el = e.currentTarget;
            detectMention(el.value, el.selectionStart ?? el.value.length);
          }}
          onKeyDown={(e) => {
            if (!menuOpen || totalOptions === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % totalOptions);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + totalOptions) % totalOptions);
            } else if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              if (activeIndex < sceneMatches.length) {
                applySceneSelection(sceneMatches[activeIndex]);
              } else {
                const picked = libraryMatches[activeIndex - sceneMatches.length];
                if (picked) void applyLibrarySelection(picked);
              }
            } else if (e.key === "Escape") {
              e.preventDefault();
              setMenuOpen(false);
            }
          }}
          className={cn(
            "relative z-10 w-full resize-y bg-transparent px-3.5 py-2.5 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-transparent caret-foreground outline-none selection:bg-primary/25 placeholder:text-muted-foreground",
            enableHandles && "pb-8",
            editorClassName,
          )}
        />

        {/* Kutu İçi @ Varlık Ekle Butonu — yalnızca @handle destekleyen modlarda */}
        {enableHandles && (
          <button
            type="button"
            disabled={attaching}
            onClick={triggerManualMenu}
            title="Bu sahnedeki görseli veya kütüphaneden varlığı @ ile çağır"
            className="absolute right-2.5 bottom-2 z-20 inline-flex items-center gap-1 rounded-lg border border-border bg-background/90 px-2 py-1 text-xs font-medium text-muted-foreground backdrop-blur-sm transition-colors hover:border-input hover:text-foreground"
          >
            {attaching ? <Loader2 className="size-3 animate-spin" /> : <AtSign className="size-3 text-primary" />}
            <span>Varlık (@)</span>
          </button>
        )}
      </div>

      {/* Yüzen @handle Seçici (Sahne Varlıkları + Kütüphane) */}
      {menuOpen && (
        <div
          role="listbox"
          aria-label="Varlık seçin"
          className={cn(
            "studio-pop-enter absolute right-0 left-0 z-50 flex max-h-72 flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-2xl",
            menuPlacement === "up" ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>Etiketlemek istediğiniz varlığı seçin</span>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="rounded px-1.5 py-0.5 text-xs hover:bg-muted hover:text-foreground"
            >
              Kapat
            </button>
          </div>

          <div className="overflow-y-auto p-1.5">
            {sceneMatches.length > 0 && (
              <div className="mb-1.5">
                <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                  Bu sahnedeki görseller
                </div>
                {sceneMatches.map((r, sIdx) => {
                  const active = sIdx === activeIndex;
                  const st = refColorStyle(r.colorIdx);
                  return (
                    <button
                      key={`sc-${r.path}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(sIdx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySceneSelection(r);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                        active ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-muted/60",
                      )}
                    >
                      <div
                        style={{ borderColor: st.border }}
                        className="size-8 shrink-0 overflow-hidden rounded-md border-2 bg-black"
                      >
                        {r.thumbUrl ? (
                          <img src={r.thumbUrl} alt="" className="size-full object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <ImageIcon className="size-3.5" />
                          </div>
                        )}
                      </div>
                      <span
                        style={{ color: st.fg, backgroundColor: st.bg, borderColor: st.border }}
                        className="shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold"
                      >
                        {r.handle}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                        {r.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                Kütüphaneden ekle
              </div>
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Kütüphane yükleniyor…</span>
                </div>
              ) : libraryMatches.length === 0 ? (
                <div className="py-3 text-center text-xs text-muted-foreground">
                  Eşleşen varlık bulunamadı.
                </div>
              ) : (
                libraryMatches.map((a, idx) => {
                  const optIdx = sceneMatches.length + idx;
                  const active = optIdx === activeIndex;
                  const cleanHandle = slugifyRefHandle(a.name);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(optIdx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void applyLibrarySelection(a);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                        active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted/60",
                      )}
                    >
                      <div className="size-8 shrink-0 overflow-hidden rounded-md border border-border bg-black">
                        {a.thumb_url ? (
                          <img src={a.thumb_url} alt="" className="size-full object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <ImageIcon className="size-3.5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-foreground">{a.name}</div>
                        <div className="truncate text-xs text-muted-foreground">{cleanHandle}</div>
                      </div>
                      <span className="shrink-0 rounded-md bg-background px-2 py-0.5 text-xs text-muted-foreground">
                        {CAT_SHORT[a.category] ?? a.category}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
