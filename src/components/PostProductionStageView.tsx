import React, { useState } from 'react';
import {
  BookMarked,
  Check,
  Copy,
  Film,
  FlaskConical,
  Rocket,
  Sparkles,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import type { ColabStudioAsset } from '../utils/colabStudio';
import {
  buildEtsyQuickCopyPack,
  copyTextReliably,
  type QuickCopyKind,
} from '../utils/studioProductivity';
import { EtsyProfitRoasCalculator } from './EtsyProfitRoasCalculator';
import { ProjectExportMenu } from './ProjectExportMenu';
import { StudioCard } from './StudioCard';

interface PostProductionStageViewProps {
  project: StudioProject;
  colabAssets: ColabStudioAsset[];
  blendedRoas: number | null;
  onSaveProjectAsPlaybook: (customName?: string) => void;
  onOpenLabPlaybooks: () => void;
  onGoToColab: () => void;
}

const COPY_PACKS: Array<{ kind: QuickCopyKind; label: string; detail: string }> = [
  { kind: 'etsy_listing', label: 'Etsy Başlık + Etiketler', detail: 'Satıcı paneline yapıştır' },
  { kind: 'tags_csv', label: '13 Etiket (Virgüllü)', detail: 'Tek satır CSV' },
  { kind: 'video_prompts', label: 'Sahne Video Promptları', detail: 'T2I + I2V + Ses' },
  { kind: 'full_pack', label: 'Tam Yayın Paketi', detail: 'Tüm proje özeti' },
];

export const PostProductionStageView: React.FC<PostProductionStageViewProps> = ({
  project,
  colabAssets,
  blendedRoas,
  onSaveProjectAsPlaybook,
  onOpenLabPlaybooks,
  onGoToColab,
}) => {
  const [copiedKind, setCopiedKind] = useState<QuickCopyKind | null>(null);
  const [playbookName, setPlaybookName] = useState(() => {
    const clean = project.title.trim();
    const short = clean.length <= 56 ? clean : clean.slice(0, 56).replace(/\s+\S*$/, '');
    return `${short} · Reçete`;
  });
  const [savedFeedback, setSavedFeedback] = useState(false);

  const handleCopy = async (kind: QuickCopyKind) => {
    const text = buildEtsyQuickCopyPack(project, kind);
    await copyTextReliably(text);
    setCopiedKind(kind);
    window.setTimeout(() => setCopiedKind((c) => (c === kind ? null : c)), 1800);
  };

  const handleSavePlaybook = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProjectAsPlaybook(playbookName.trim() || undefined);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2600);
  };

  const imageCount = colabAssets.filter((a) => a.mediaType === 'image').length;
  const videoCount = colabAssets.filter((a) => a.mediaType === 'video').length;

  return (
    <section
      aria-label="Post-prodüksiyon, teslimat ve ROAS takibi"
      data-testid="post-production-stage"
      className="space-y-5 pb-4"
    >
      {/* Delivery & Quick-Copy Operations Deck */}
      <StudioCard variant="elevated" padding="md" className="space-y-4">
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Rocket className="w-4 h-4 text-[var(--color-accent)]" />
            <h2 className="font-display text-[17px] sm:text-[18px] font-semibold text-[#F3F1EC] tracking-tight">
              05 · Post-Prodüksiyon & Teslimat
            </h2>
          </div>

          <div className="shrink-0">
            <ProjectExportMenu project={project} />
          </div>
        </div>

        {/* Quick Copy Grid */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {COPY_PACKS.map((pack) => {
            const isCopied = copiedKind === pack.kind;
            return (
              <button
                key={pack.kind}
                type="button"
                data-testid={`post-copy-${pack.kind}`}
                onClick={() => void handleCopy(pack.kind)}
                className="btn-tactile btn-tactile-secondary text-left rounded-[10px] border border-[#F2E8D5]/[0.11] hover:border-[var(--color-accent)]/60 bg-[#130F0C] hover:bg-[#1C1712] px-3.5 py-2.5 cursor-pointer space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F3F1EC]">{pack.label}</span>
                  {isCopied ? (
                    <Check className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-[var(--color-ink-muted)]">
                  {isCopied ? 'Panoya kopyalandı' : pack.detail}
                </p>
              </button>
            );
          })}
        </div>

        {/* Colab Media Delivery Summary Strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.08] text-xs">
          <div className="flex items-center gap-2 text-[var(--color-ink-secondary)]">
            <Film className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>
              Colab Studio Medyaları:{' '}
              <strong className="font-mono text-[#F3F1EC] tabular-nums">
                {imageCount} görsel · {videoCount} video
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToColab}
            className="text-[11.5px] font-medium text-[var(--color-accent)] hover:text-[#F3F1EC] cursor-pointer"
          >
            {colabAssets.length > 0 ? 'Colab Galerisini Aç' : 'Colab Studio’da Medya Üret →'}
          </button>
        </div>
      </StudioCard>

      {/* Promote Current Project into a Proven Playbook */}
      <StudioCard variant="surface" padding="md" className="space-y-3">
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookMarked className="w-4 h-4 text-[var(--color-ready)]" />
            <h3 className="font-display text-[15px] font-semibold text-[#F3F1EC]">
              Kanıtlanmış Reçete Olarak Kaydet
            </h3>
            {blendedRoas !== null && (
              <span className="font-mono text-[11px] text-[var(--color-ready)] tabular-nums">
                · ROAS {blendedRoas.toFixed(1)}x
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenLabPlaybooks}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-accent)] hover:text-[#F3F1EC] cursor-pointer shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Reçete Kütüphanesini Gör</span>
          </button>
        </div>

        <form
          onSubmit={handleSavePlaybook}
          className="relative z-10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            data-testid="post-playbook-name-input"
            value={playbookName}
            onChange={(e) => setPlaybookName(e.target.value)}
            placeholder="Reçete adı (ör. Botanik Ahşap 500 Parça Kazanan Akış)"
            className="flex-1 h-9 rounded-xl bg-[#120F0C] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 text-xs text-[#F3F1EC] focus:outline-none"
          />
          <button
            type="submit"
            data-testid="post-save-playbook-btn"
            className="btn-tactile btn-tactile-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {savedFeedback ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Reçete Kaydedildi</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Kanıtlanmış Reçete Yap</span>
              </>
            )}
          </button>
        </form>
      </StudioCard>

      {/* Live Profit & ROAS Calculator */}
      <EtsyProfitRoasCalculator />
    </section>
  );
};
