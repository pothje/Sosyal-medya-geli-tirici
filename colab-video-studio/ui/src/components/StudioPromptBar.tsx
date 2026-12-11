import { useState } from "react";
import { Loader2, Maximize2, Plus, Save, Sparkles, Wand2 } from "lucide-react";
import { api, LibraryAsset, ProjectDetail } from "@/api";
import { AttachedPromptRef, PromptHandleTextarea } from "@/components/PromptHandleTextarea";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useStudio } from "@/context/StudioContext";
import { promptMentionsHandle, refColorStyle } from "@/lib/refTags";
import { cn } from "@/lib/utils";
import { PHOTO_TEMPLATES, PromptHint } from "@/utils/promptLint";

type Props = {
  kind: "photo" | "shot";
  /** Çoklu @handle referans etiketlerini destekliyorsa true (fotoğraf veya ref/control video). */
  supportsRefs?: boolean;
  itemId: string;
  itemName: string;
  detail: ProjectDetail;
  prompt: string;
  attachedRefs: AttachedPromptRef[];
  hints: PromptHint[];
  dirty: boolean;
  saving: boolean;
  onChangePrompt: (next: string) => void;
  onApplyPatch: (patch: Record<string, unknown>) => void;
  onSave: () => Promise<void>;
  onSelectLibraryAsset: (asset: LibraryAsset) => Promise<string | null>;
  onRequestAddRef?: () => void;
};

export function StudioPromptBar({
  kind,
  supportsRefs = true,
  itemName,
  detail,
  prompt,
  attachedRefs,
  hints,
  dirty,
  saving,
  onChangePrompt,
  onApplyPatch,
  onSave,
  onSelectLibraryAsset,
  onRequestAddRef,
}: Props) {
  const { notify, aiStatus, openSettings } = useStudio();
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineNote, setRefineNote] = useState("");
  const [refining, setRefining] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);

  const insertToken = (token: string) => {
    const cur = (prompt ?? "").trimEnd();
    if (promptMentionsHandle(cur, token) || cur.includes(token)) return;
    onChangePrompt(cur ? `${cur} ${token} ` : `${token} `);
  };

  const handleRefine = async () => {
    if (!aiStatus?.ready) {
      openSettings("ai");
      return;
    }
    setRefining(true);
    try {
      const res = await api.aiRefinePrompt({
        prompt: prompt || "",
        instruction:
          refineNote.trim() ||
          (kind === "photo"
            ? "Doğal stüdyo ışığı, gerçekçi malzeme ve sade ürün sunumu için fotoğraf promptunu iyileştir; @etiketleri koru."
            : "Akıcı kamera hareketi, doğal fiziksel hareket ve net ışık sürekliliği için video promptunu iyileştir; @etiketleri ve konuşma etiketlerini koru."),
        project: detail.name,
        target_model:
          kind === "photo"
            ? detail.photo_model?.id || "flux3_klein"
            : detail.model?.id || detail.project?.model || "minimax_h3",
        media_type: kind === "photo" ? "photo" : "video",
      });
      onChangePrompt(res.refined_prompt);
      setRefineNote("");
      setRefineOpen(false);
      notify("Prompt AI ile güncellendi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Prompt iyileştirilemedi.", "error");
    } finally {
      setRefining(false);
    }
  };

  const warnHints = hints.filter((h) => h.level === "warn");

  return (
    <div
      aria-label="Sahne istem alanı"
      className="flex shrink-0 flex-col gap-2 border-t border-border bg-sidebar/90 px-4 py-3"
    >
      {/* Üst Çubuk: Renkli Referans Çipleri + Hızlı Araçlar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Sahne İstem Metni</span>
          {supportsRefs && attachedRefs.map((r) => {
            const st = refColorStyle(r.colorIdx);
            const used =
              promptMentionsHandle(prompt, r.handle) ||
              (r.legacyTag ? prompt.includes(r.legacyTag) : false);
            return (
              <button
                key={r.path}
                type="button"
                onClick={() => insertToken(r.handle)}
                title={`${r.name} — prompta ${r.handle} ekle`}
                style={{
                  borderColor: st.border,
                  backgroundColor: used ? st.bg : "transparent",
                  color: st.fg,
                }}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors hover:bg-accent",
                  !used && "opacity-80 hover:opacity-100",
                )}
              >
                {r.thumbUrl && (
                  <img
                    src={r.thumbUrl}
                    alt=""
                    className="size-4 shrink-0 rounded-sm object-cover"
                  />
                )}
                <span>{r.handle}</span>
              </button>
            );
          })}
          {supportsRefs && onRequestAddRef && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={onRequestAddRef}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>Görsel Ekle</span>
            </Button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {kind === "photo" && (
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="xs" className="h-7 gap-1 px-2.5 text-xs">
                  <Wand2 className="size-3 text-primary" aria-hidden="true" />
                  <span>Şablon</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-1.5">
                <div className="flex flex-col gap-0.5">
                  {PHOTO_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onChangePrompt(t.prompt)}
                      className="rounded-md px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}

          <Button
            type="button"
            variant={refineOpen ? "secondary" : "outline"}
            size="xs"
            onClick={() => setRefineOpen((v) => !v)}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <Sparkles className="size-3 text-primary" aria-hidden="true" />
            <span>AI Düzenle</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setExpandOpen(true)}
            title="Geniş editörde aç"
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Maximize2 className="size-3" aria-hidden="true" />
            <span>Büyüt</span>
          </Button>

          {dirty && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={saving}
              onClick={() => void onSave()}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              {saving ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-3" aria-hidden="true" />
              )}
              <span>Kaydet</span>
            </Button>
          )}
        </div>
      </div>

      {/* Satır İçi AI İyileştirme Notu */}
      {refineOpen && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-2">
          <Input
            value={refineNote}
            onChange={(e) => setRefineNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleRefine();
              }
            }}
            placeholder={
              kind === "photo"
                ? "AI yönergesi (ör. gün batımı ışığı ekle, arka planı sadeleştir)…"
                : "AI yönergesi (ör. yavaş kamera yaklaşması, masadan ayrılmayan puzzle)…"
            }
            className="h-8 flex-1 border-0 bg-transparent text-xs shadow-none focus-visible:ring-0"
          />
          <Button
            type="button"
            size="xs"
            disabled={refining}
            onClick={() => void handleRefine()}
            className="h-7 px-3 text-xs"
          >
            {refining && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
            <span>Uygula</span>
          </Button>
        </div>
      )}

      {/* Tam Genişlik Rahat Okunur İstem Editörü */}
      <PromptHandleTextarea
        id={`studio-prompt-${kind}`}
        value={prompt}
        onChange={onChangePrompt}
        enableHandles={supportsRefs}
        attachedRefs={supportsRefs ? attachedRefs : []}
        menuPlacement="up"
        onSelectAsset={supportsRefs ? onSelectLibraryAsset : undefined}
        placeholder={
          kind === "photo"
            ? "Fotoğraf sahnesini tarif edin… Sağdaki görselleri @ ile anabilirsiniz (ör. @şömine1 içinde @aliku)."
            : supportsRefs
              ? "Video sahnesini, hareketi ve ışığı yazın… @ ile görselleri doğrudan etiketleyebilirsiniz."
              : "Video sahnesini, kamera hareketini, ışığı ve doğal aksiyonu yazın…"
        }
        editorClassName="min-h-[96px] max-h-[200px]"
      />

      {/* Uyarılar (varsa) */}
      {warnHints.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {warnHints.map((h, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 rounded-lg border border-status-working/35 bg-status-working/10 px-3 py-1.5 text-xs text-status-working"
            >
              <span>{h.text}</span>
              {h.action && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => onApplyPatch(h.action!.patch)}
                  className="shrink-0"
                >
                  {h.action.label}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tam Ekran / Geniş Prompt Diyaloğu */}
      <Dialog open={expandOpen} onOpenChange={setExpandOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{itemName}: Geniş İstem Editörü</DialogTitle>
            <DialogDescription>
              Uzun sahne tariflerini, zaman damgalarını ve @etiket bağlantılarını rahatça düzenleyin.
            </DialogDescription>
          </DialogHeader>

          {attachedRefs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {supportsRefs && attachedRefs.map((r) => {
                const st = refColorStyle(r.colorIdx);
                return (
                  <button
                    key={`dlg-${r.path}`}
                    type="button"
                    onClick={() => insertToken(r.handle)}
                    style={{ borderColor: st.border, backgroundColor: st.bg, color: st.fg }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium"
                  >
                    {r.thumbUrl && (
                      <img src={r.thumbUrl} alt="" className="size-4 rounded-sm object-cover" />
                    )}
                    <span>{r.handle}</span>
                  </button>
                );
              })}
            </div>
          )}

          <PromptHandleTextarea
            value={prompt}
            onChange={onChangePrompt}
            enableHandles={supportsRefs}
            attachedRefs={supportsRefs ? attachedRefs : []}
            menuPlacement="down"
            onSelectAsset={supportsRefs ? onSelectLibraryAsset : undefined}
            editorClassName="min-h-[280px] max-h-[420px]"
          />

          <div className="flex justify-end gap-2">
            {dirty && (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void onSave()}>
                Kaydet
              </Button>
            )}
            <Button type="button" onClick={() => setExpandOpen(false)}>
              Tamam
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
