import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Sparkles, Upload } from 'lucide-react';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  calculateEtsyProfitRoas,
  type EtsyProfitRoasInputs,
} from '../utils/etsyProfitRoas';
import type { StudioProject } from '../utils/studioEngine';
import {
  PROJECT_STARTER_TEMPLATES,
  parseImportedProjectJson,
} from '../utils/studioProductivity';
import { StudioModal } from './StudioModal';

interface QuickProjectWizardModalProps {
  open: boolean;
  creating: boolean;
  onClose: () => void;
  onCreateProject: (seed: {
    title: string;
    concept?: string;
    hook?: string;
    visualAnchor?: string;
    targetEngine?: StudioProject['targetEngine'];
    aspectRatio?: StudioProject['aspectRatio'];
    scenes?: StudioProject['scenes'];
    etsySeo?: StudioProject['etsySeo'];
    roasData?: StudioProject['roasData'];
    trendTips?: StudioProject['trendTips'];
    platformBlueprints?: StudioProject['platformBlueprints'];
  }) => Promise<StudioProject | null>;
  onRoasSync?: (inputs: EtsyProfitRoasInputs) => void;
  onToast?: (msg: string) => void;
}

export const QuickProjectWizardModal: React.FC<QuickProjectWizardModalProps> = ({
  open, creating, onClose, onCreateProject, onRoasSync, onToast,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(PROJECT_STARTER_TEMPLATES[0].id);
  const [title, setTitle] = useState<string>(PROJECT_STARTER_TEMPLATES[0].title);
  const [sellingPrice, setSellingPrice] = useState<string>(String(PROJECT_STARTER_TEMPLATES[0].suggestedRoas.salePricePerUnit));
  const [productCost, setProductCost] = useState<string>(String(PROJECT_STARTER_TEMPLATES[0].suggestedRoas.cogsPerUnit));
  const [shippingCost, setShippingCost] = useState<string>(String(PROJECT_STARTER_TEMPLATES[0].suggestedRoas.shippingCostPerUnit));
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTemplate = useMemo(
    () => PROJECT_STARTER_TEMPLATES.find((t) => t.id === selectedTemplateId) ?? null,
    [selectedTemplateId]
  );

  useEffect(() => {
    if (!open) return;
    const first = PROJECT_STARTER_TEMPLATES[0];
    setSelectedTemplateId(first.id);
    setTitle(first.title);
    setSellingPrice(String(first.suggestedRoas.salePricePerUnit));
    setProductCost(String(first.suggestedRoas.cogsPerUnit));
    setShippingCost(String(first.suggestedRoas.shippingCostPerUnit));
    setImportError(null);
  }, [open]);

  const handleSelectTemplate = (id: string) => {
    setSelectedTemplateId(id);
    setImportError(null);
    const tpl = PROJECT_STARTER_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setTitle(tpl.title);
      setSellingPrice(String(tpl.suggestedRoas.salePricePerUnit));
      setProductCost(String(tpl.suggestedRoas.cogsPerUnit));
      setShippingCost(String(tpl.suggestedRoas.shippingCostPerUnit));
    } else {
      setTitle('');
    }
  };

  const roasInputs = useMemo<EtsyProfitRoasInputs>(() => ({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    salePricePerUnit: Math.max(1, Number(sellingPrice) || DEFAULT_ETSY_PROFIT_ROAS_INPUTS.salePricePerUnit),
    cogsPerUnit: Math.max(0, Number(productCost) || 0),
    shippingCostPerUnit: Math.max(0, Number(shippingCost) || 0),
  }), [sellingPrice, productCost, shippingCost]);

  const liveProfit = useMemo(() => calculateEtsyProfitRoas(roasInputs), [roasInputs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setImportError('Lütfen en az 2 karakterli bir ürün veya proje başlığı girin.');
      return;
    }
    setImportError(null);
    const created = await onCreateProject({
      title: cleanTitle.slice(0, 140),
      concept: activeTemplate?.concept,
      hook: activeTemplate?.hook,
      visualAnchor: activeTemplate?.visualAnchor,
      targetEngine: 'wan',
      aspectRatio: '9:16',
      scenes: activeTemplate?.starterScenes,
      etsySeo: activeTemplate
        ? { ...activeTemplate.starterSeo, listingTitle: cleanTitle.slice(0, 140) }
        : null,
      roasData: { inputs: roasInputs, entries: [], activePresetId: null, updatedAt: new Date().toISOString() },
    });
    if (created) {
      onRoasSync?.(roasInputs);
      onToast?.(`“${created.title.slice(0, 42)}” şablonla başlatıldı`);
      onClose();
    }
  };

  const handleImportJsonFile = (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const parsed = parseImportedProjectJson(String(reader.result ?? ''));
      if (!parsed.ok) {
        setImportError(parsed.error);
        return;
      }
      const created = await onCreateProject(parsed.payload);
      if (created) {
        onToast?.(`JSON yedeği içe aktarıldı: ${created.title.slice(0, 38)}`);
        onClose();
      } else {
        setImportError('Proje sunucuya kaydedilemedi.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <StudioModal
      open={open}
      onClose={onClose}
      mode="modal"
      size="lg"
      zIndexClass="z-[100]"
      panelClassName="max-w-2xl max-h-[90vh]"
      ariaLabel="Hızlı Proje Başlatıcı"
      testId="quick-project-wizard-modal"
      closeTestId="quick-wizard-close-btn"
      closeAriaLabel="Hızlı proje başlatıcıyı kapat"
      kicker="5 Saniyede Yayına Hazır"
      icon={<Sparkles className="w-4 h-4 text-[var(--color-accent)]" />}
      title="Hızlı Proje Başlatıcı"
      subtitle="Hazır ürün şablonuyla 13 Etsy etiketi, video sahne promptları ve kâr hedefi dolu olarak başlayın veya boş alan açın."
      bodyClassName="px-5 py-4 space-y-4"
      footerClassName="bg-[#1C1713]"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleImportJsonFile(f);
              }}
              className="hidden"
              data-testid="wizard-import-json-input"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="wizard-import-json-btn"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>JSON Yedeği İçe Aktar</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-full bg-[var(--color-surface)] hover:bg-[#332A21] border border-white/[0.08] text-xs font-semibold text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] transition-colors cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              form="quick-project-wizard-form"
              disabled={creating}
              data-testid="quick-wizard-submit-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{creating ? 'Oluşturuluyor…' : 'Projeyi Başlat'}</span>
            </button>
          </div>
        </div>
      }
    >
      <form id="quick-project-wizard-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">Başlangıç Şablonu</span>
            <button
              type="button"
              data-testid="wizard-template-blank"
              onClick={() => handleSelectTemplate('blank')}
              className={`text-xs font-medium transition-colors cursor-pointer ${
                selectedTemplateId === 'blank' ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'
              }`}
            >
              {selectedTemplateId === 'blank' ? '✓ Boş Proje Seçili' : 'Boş proje ile başla'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PROJECT_STARTER_TEMPLATES.map((tpl) => {
              const active = selectedTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`wizard-template-${tpl.id}`}
                  onClick={() => handleSelectTemplate(tpl.id)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-white/[0.07] border-[var(--color-accent)]/70'
                      : 'bg-white/[0.02] border-white/[0.08] hover:border-white/[0.18]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#F3F1EC]">{tpl.name}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">{tpl.subtitle}</p>
                  <p className="text-[11px] font-mono text-[var(--color-ink-secondary)] tabular-nums mt-1.5 whitespace-nowrap truncate">
                    {tpl.pieceCountLabel} · 13 etiket · ${tpl.suggestedRoas.salePricePerUnit}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="wizard-title-input" className="text-xs font-medium text-[var(--color-ink-secondary)]">
              Etsy Ürün / Proje Başlığı
            </label>
            <span className={`font-mono text-[11px] tabular-nums ${title.length > 140 ? 'text-[#F26D6D]' : 'text-[var(--color-ink-muted)]'}`}>
              {title.length}/140 karakter
            </span>
          </div>
          <input
            id="wizard-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Örn. Botanical Wooden Puzzle 500 Piece | Unique Nature Gift"
            data-testid="wizard-title-input"
            className="w-full h-10 rounded-xl bg-[#120F0C] border border-white/[0.12] focus:border-[var(--color-accent)] px-3 text-sm text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
          />
        </div>

        <div className="pt-2 border-t border-white/[0.07] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--color-ink-secondary)]">Hızlı Kâr &amp; ROAS Ön Hesabı</span>
            <span className="font-mono text-xs tabular-nums text-[var(--color-ink-muted)]">
              Tahm. Net Kâr:{' '}
              <strong className={liveProfit.profitPerUnit >= 0 ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}>
                {liveProfit.profitPerUnit >= 0 ? '+' : ''}${liveProfit.profitPerUnit.toFixed(2)}/adet
              </strong>{' '}
              · Başabaş ROAS: <strong className="text-[#F3F1EC]">{liveProfit.breakEvenRoas !== null ? `${liveProfit.breakEvenRoas.toFixed(2)}x` : '—'}</strong>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'wizard-price', label: 'Satış Fiyatı ($)', val: sellingPrice, set: setSellingPrice },
              { id: 'wizard-cost', label: 'Ürün Maliyeti ($)', val: productCost, set: setProductCost },
              { id: 'wizard-ship', label: 'Kargo ($)', val: shippingCost, set: setShippingCost },
            ].map((field) => (
              <div key={field.id} className="space-y-1">
                <label htmlFor={field.id} className="block text-[11px] text-[var(--color-ink-muted)]">{field.label}</label>
                <input
                  id={field.id}
                  type="number"
                  min="0"
                  step="0.5"
                  value={field.val}
                  onChange={(e) => field.set(e.target.value)}
                  className="w-full h-9 rounded-xl bg-[#120F0C] border border-white/[0.10] focus:border-[var(--color-accent)] px-2.5 font-mono text-xs text-[#F3F1EC] tabular-nums focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>

        {importError && (
          <p role="alert" className="text-xs text-[#FCA5A5]">{importError}</p>
        )}
      </form>
    </StudioModal>
  );
};
