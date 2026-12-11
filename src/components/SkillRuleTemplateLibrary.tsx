import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Plus,
  Replace,
  Search,
} from 'lucide-react';
import type { SkillHarnessState } from '../utils/skillHarnessEngine';
import {
  ETSY_NICHE_SCENARIOS,
  EtsyNicheScenarioId,
  SKILL_RULE_TEMPLATE_LIBRARY,
  SkillRuleTemplate,
  detectTemplateOverlapWithHarness,
  filterSkillRuleTemplates,
  getScenarioMeta,
} from '../utils/skillRuleTemplates';
import { StudioSubAgentId, getSubAgentMeta } from '../utils/studioSubAgents';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

interface SkillRuleTemplateLibraryProps {
  harness: SkillHarnessState | null;
  skillFilter: StudioSubAgentId | 'all';
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  onLoadAsNewRule: (template: SkillRuleTemplate) => void;
  onLoadIntoExistingRule: (template: SkillRuleTemplate) => void;
}

export const SkillRuleTemplateLibrary: React.FC<SkillRuleTemplateLibraryProps> = ({
  harness,
  skillFilter,
  open,
  onToggleOpen,
  onLoadAsNewRule,
  onLoadIntoExistingRule,
}) => {
  const [selectedScenario, setSelectedScenario] = useState<
    EtsyNicheScenarioId | 'all'
  >('high_competition');
  const [searchQuery, setSearchQuery] = useState('');

  const visibleTemplates = useMemo(
    () =>
      filterSkillRuleTemplates(SKILL_RULE_TEMPLATE_LIBRARY, {
        scenarioId: selectedScenario,
        skillId: skillFilter,
        query: searchQuery,
      }),
    [selectedScenario, skillFilter, searchQuery]
  );

  const activeScenarioMeta =
    selectedScenario === 'all' ? null : getScenarioMeta(selectedScenario);

  const handleSelectScenario = (scenarioId: EtsyNicheScenarioId | 'all') => {
    setSelectedScenario(scenarioId);
    if (!open) onToggleOpen(true);
  };

  return (
    <div
      data-testid="sandbox-template-library-bar"
      className="border-b border-white/[0.07] bg-[#120F0C]"
    >
      {/* Always-visible compact Template Library Scenario Quick-Bar */}
      <div className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onToggleOpen(!open)}
            className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#F3F1EC] hover:text-[var(--color-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
            <span>Şablon Kütüphanesi</span>
            <span className="font-mono tabular-nums text-[10.5px] text-[var(--color-ink-muted)] font-normal">
              ({SKILL_RULE_TEMPLATE_LIBRARY.length})
            </span>
          </button>

          <span aria-hidden="true" className="text-white/15 hidden sm:inline">
            |
          </span>

          <StudioTabBar ariaLabel="Etsy niş senaryo şablonları">
            {ETSY_NICHE_SCENARIOS.map((scenario, idx) => {
              const isSelected = open && selectedScenario === scenario.id;
              return (
                <StudioTabButton
                  key={scenario.id}
                  idKey={`tpl-scen-${scenario.id}`}
                  index={idx}
                  size="xs"
                  selected={isSelected}
                  testId={`template-scenario-${scenario.id}`}
                  onClick={() => handleSelectScenario(scenario.id)}
                >
                  {scenario.label}
                </StudioTabButton>
              );
            })}
            <StudioTabButton
              idKey="tpl-scen-all"
              index={ETSY_NICHE_SCENARIOS.length}
              size="xs"
              selected={open && selectedScenario === 'all'}
              testId="template-scenario-all"
              onClick={() => handleSelectScenario('all')}
            >
              Tümü
            </StudioTabButton>
          </StudioTabBar>
        </div>

        <button
          type="button"
          aria-expanded={open}
          data-testid="sandbox-toggle-templates-btn"
          onClick={() => onToggleOpen(!open)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#211B16] hover:bg-[#332A21] border border-white/[0.08] text-[11px] font-medium text-[#E6E3DC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>{open ? 'Kütüphaneyi Gizle' : 'Şablonları Gör'}</span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
          )}
        </button>
      </div>

      {/* Expandable Best-Practice Template Library Shelf */}
      {open && (
        <div
          data-testid="sandbox-template-library"
          className="px-5 pb-4 pt-2 border-t border-white/[0.05] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              {activeScenarioMeta ? (
                <p className="text-[11.5px] text-[var(--color-ink-secondary)] leading-snug">
                  <span className="font-mono text-[10.5px] text-[var(--color-accent)] font-semibold mr-1.5">
                    {activeScenarioMeta.englishTag}
                  </span>
                  {activeScenarioMeta.description}
                </p>
              ) : (
                <p className="text-[11.5px] text-[var(--color-ink-secondary)] leading-snug">
                  Tüm Etsy niş senaryoları için doğrulanmış en iyi uygulama (Best Practice) skill kuralları.
                </p>
              )}
            </div>

            <div className="relative w-full sm:w-56 shrink-0">
              <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="template-search-input"
                aria-label="Şablon ara"
                placeholder="Şablon veya kural ara..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#090C11] border border-white/[0.10] text-[11px] text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>
          </div>

          {visibleTemplates.length === 0 ? (
            <StudioCard
              variant="inset"
              padding="sm"
              testId="template-library-empty"
              className="py-5 text-center space-y-1.5"
            >
              <p className="text-[11.5px] text-[var(--color-ink-secondary)]">
                Seçili departman ve senaryo filtresi için eşleşen şablon bulunamadı.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedScenario('all');
                  setSearchQuery('');
                }}
                className="text-[11px] font-semibold text-[var(--color-accent)] hover:underline cursor-pointer"
              >
                Tüm senaryoları göster
              </button>
            </StudioCard>
          ) : (
            <div
              data-testid="template-library-grid"
              className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[268px] overflow-y-auto pr-1"
            >
              {visibleTemplates.map((tpl) => {
                const skillMeta = getSubAgentMeta(tpl.skillId);
                const scenarioMeta = getScenarioMeta(tpl.scenarioId);
                const overlap = detectTemplateOverlapWithHarness(tpl, harness);

                return (
                  <StudioCard
                    as="article"
                    key={tpl.id}
                    variant="interactive"
                    padding="xs"
                    testId={`template-card-${tpl.id}`}
                    className="flex flex-col justify-between gap-2.5"
                  >
                    <div className="relative z-10 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                        <span className="text-[var(--color-ink-muted)] truncate">
                          <span className="text-[#5CC8FF] font-semibold">
                            {skillMeta.shortName}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{scenarioMeta.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[var(--color-accent)]">
                            %{Math.round(tpl.recommendedWeight * 100)}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 ${
                            overlap.alreadyCovered
                              ? 'text-[var(--color-accent)]'
                              : 'text-[var(--color-ready)]'
                          }`}
                        >
                          {overlap.alreadyCovered
                            ? `%${overlap.maxSimilarityPct} Benzer`
                            : tpl.impactLabel}
                        </span>
                      </div>

                      <h3 className="text-[12.5px] font-semibold text-[#F3F1EC] leading-snug">
                        {tpl.title}
                      </h3>

                      <p className="text-[11px] text-[var(--color-ink-secondary)] leading-snug">
                        {tpl.rationale}
                      </p>

                      <p className="rounded-lg bg-[#090C11] border border-white/[0.05] px-2.5 py-1.5 font-mono text-[10.5px] text-[#D6D3CB] leading-relaxed">
                        {tpl.ruleText}
                      </p>
                    </div>

                    <div className="relative z-10 flex items-center gap-1.5 pt-1 border-t border-white/[0.05]">
                      <button
                        type="button"
                        onClick={() => onLoadAsNewRule(tpl)}
                        data-testid={`template-load-new-${tpl.id}`}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-3 h-3 shrink-0" />
                        <span>Yeni Kural Olarak Yükle</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onLoadIntoExistingRule(tpl)}
                        data-testid={`template-load-edit-${tpl.id}`}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#29221B] hover:bg-[#3A3025] border border-white/[0.08] text-[#E6E3DC] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Replace className="w-3 h-3 shrink-0 text-[#5CC8FF]" />
                        <span>Mevcuta Uygula</span>
                      </button>
                    </div>
                  </StudioCard>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
