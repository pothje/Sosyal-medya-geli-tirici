import { useEffect, useState } from "react";
import { CheckSquare, LayoutGrid, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStudio } from "@/context/StudioContext";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
};

export function BoardDialog({ open, onOpenChange }: Props) {
  const { projects, selectProject, requestRun, refreshProjects } = useStudio();
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<"pipeline" | "photo" | "generate" | "render">("pipeline");

  useEffect(() => {
    if (!open) return;
    refreshProjects();
    setSelected(
      projects
        .filter((p) => (p.pending_renders ?? 0) + (p.pending_photos ?? 0) + (p.pending_shots ?? 0) > 0)
        .map((p) => p.name),
    );
  }, [open]);

  const toggle = (name: string) => {
    setSelected((cur) => (cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]));
  };

  const handleRunBatch = () => {
    if (selected.length === 0) return;
    onOpenChange(false);
    requestRun({
      title: `Toplu Çalıştırma (${selected.length} proje)`,
      kind,
      projects: selected,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayoutGrid className="size-4" aria-hidden="true" />
            <span>Çoklu Proje Panosu (Board)</span>
          </DialogTitle>
          <DialogDescription>
            Aynı modeli kullanan projeler tek Colab oturumunda sırayla işlenir; kurulum ve model indirme tekrarlanmaz.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="board-kind" className="text-xs text-muted-foreground">Aşama</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
              <SelectTrigger id="board-kind" className="h-8 w-44 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pipeline">Tam Akış (Render → Foto → Video)</SelectItem>
                <SelectItem value="photo">Sadece Fotoğraflar</SelectItem>
                <SelectItem value="generate">Sadece Videolar</SelectItem>
                <SelectItem value="render">Sadece 3D Render</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="ghost" onClick={() => setSelected(projects.map((p) => p.name))}>
              Tümünü Seç
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={() => setSelected([])}>
              Temizle
            </Button>
          </div>
        </div>

        <ScrollArea className="max-h-72 rounded-lg border border-border">
          <div className="divide-y divide-border">
            {projects.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">Çalışma alanında proje yok.</p>
            ) : (
              projects.map((p) => {
                const checked = selected.includes(p.name);
                const pendR = p.pending_renders ?? 0;
                const pendP = p.pending_photos ?? 0;
                const pendS = p.pending_shots ?? 0;
                const totalPending = pendR + pendP + pendS;
                return (
                  <div
                    key={p.name}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-muted/40"
                  >
                    <button
                      type="button"
                      onClick={() => toggle(p.name)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      {checked ? (
                        <CheckSquare className="size-4 shrink-0 text-foreground" aria-hidden="true" />
                      ) : (
                        <Square className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{p.name}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {p.model || "-"} · {p.width}×{p.height}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                      {totalPending === 0 ? (
                        <span className="text-status-ready">Güncel</span>
                      ) : (
                        <span className="text-status-working">
                          {[
                            pendR > 0 ? `${pendR} render` : "",
                            pendP > 0 ? `${pendP} foto` : "",
                            pendS > 0 ? `${pendS} video` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          selectProject(p.name);
                          onOpenChange(false);
                        }}
                      >
                        Aç
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Kapat
          </Button>
          <Button type="button" disabled={selected.length === 0} onClick={handleRunBatch}>
            <Play className="size-3.5" aria-hidden="true" />
            <span>Seçilenleri Planla ve Başlat ({selected.length})</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
