import { useState } from "react";
import { Loader2, Send, Settings, Sparkles, Trash2 } from "lucide-react";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  meta?: string;
};

const QUICK_PROMPTS = [
  "Aktif projedeki prompt ve referans tutarlılığını değerlendir.",
  "FLUX 3 Base için doğal gün ışığı fotoğraf promptu taslağı yaz.",
  "LTX-2.5 için 5 saniyelik akıcı kamera hareketi öner.",
];

export function AISheet() {
  const { aiOpen, setAiOpen, aiStatus, activeProject, openSettings, notify } = useStudio();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;
    const nextHistory: ChatMessage[] = [...messages, { role: "user", content: clean }];
    setMessages(nextHistory);
    setDraft("");
    setSending(true);
    try {
      const res = await api.aiChat({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        project: activeProject || undefined,
      });
      setMessages((cur) => [
        ...cur,
        {
          role: "assistant",
          content: res.reply,
          meta: `${res.provider} / ${res.model} · ${res.latency_ms} ms`,
        },
      ]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "AI yanıt veremedi.";
      notify(msg, "error");
      setMessages((cur) => [
        ...cur,
        { role: "assistant", content: `Hata: ${msg}` },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={aiOpen} onOpenChange={setAiOpen}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-5 py-4">
          <div className="flex items-center justify-between pr-8">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="size-4" aria-hidden="true" />
              <span>AI Yönetmen</span>
            </SheetTitle>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Sohbeti temizle"
                  onClick={() => setMessages([])}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Yapay zeka ayarları"
                onClick={() => {
                  setAiOpen(false);
                  openSettings("ai");
                }}
              >
                <Settings className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <SheetDescription>
            {aiStatus?.ready
              ? `${aiStatus.config.provider} · ${aiStatus.config.model}${activeProject ? ` · Proje: ${activeProject}` : ""}`
              : "Henüz bir AI sağlayıcısı bağlanmadı."}
          </SheetDescription>
        </SheetHeader>

        {!aiStatus?.ready ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="max-w-xs text-sm text-muted-foreground">
              Prompt iyileştirme, sahne önerisi ve görsel kalite kontrolü için Gemini, Claude,
              OpenAI veya yerel Ollama bağlayın.
            </p>
            <Button
              type="button"
              onClick={() => {
                setAiOpen(false);
                openSettings("ai");
              }}
            >
              AI Sağlayıcısı Bağla
            </Button>
          </div>
        ) : (
          <>
            <ScrollArea className="min-h-0 flex-1 p-5">
              {messages.length === 0 ? (
                <div className="flex flex-col gap-3">
                  <p className="text-xs text-muted-foreground">
                    Aktif proje ve @handle varlık kütüphanesi bağlamı otomatik eklenir.
                  </p>
                  <div className="flex flex-col gap-2">
                    {QUICK_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendMessage(q)}
                        className="rounded-lg border border-border bg-card px-3 py-2.5 text-left text-xs text-foreground transition-colors hover:bg-accent"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={
                        m.role === "user"
                          ? "ml-6 rounded-lg bg-secondary px-3.5 py-2.5 text-sm text-foreground"
                          : "mr-4 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm text-foreground"
                      }
                    >
                      <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                      {m.meta && (
                        <div className="mt-2 font-mono text-[10px] tabular-nums text-muted-foreground">
                          {m.meta}
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      <span>Yanıt hazırlanıyor…</span>
                    </div>
                  )}
                </div>
              )}
            </ScrollArea>

            <form
              className="border-t border-border bg-card p-3"
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(draft);
              }}
            >
              <label htmlFor="ai-chat-input" className="sr-only">
                AI Yönetmene mesaj yazın
              </label>
              <div className="flex items-end gap-2">
                <Textarea
                  id="ai-chat-input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage(draft);
                    }
                  }}
                  placeholder="Prompt, kamera açısı veya sahne hakkında sorun…"
                  className="min-h-10 max-h-32 resize-y text-sm"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!draft.trim() || sending}
                  aria-label="Mesaj gönder"
                >
                  <Send className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </form>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
