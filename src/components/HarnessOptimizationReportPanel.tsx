import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { FlaskConical, Loader2, RotateCcw, Scissors, Search, TrendingDown, TrendingUp } from 'lucide-react';
import type { HistoricalPerformanceSummary } from '../utils/etsyProfitRoas';
import {
  buildHarnessOptimizationReport, filterOptimizationRules,
  type RuleImpactTier, type RuleOptimizationRecord,
} from '../utils/harnessOptimizationReport';
import type { SkillHarnessState } from '../utils/skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG, type StudioSubAgentId } from '../utils/studioSubAgents';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { observeElementResize } from '../utils/safeResizeObserver';

interface HarnessOptimizationReportPanelProps {
  harness: SkillHarnessState | null;
  roasSummary: HistoricalPerformanceSummary;
  pruning?: boolean;
  onOpenSandboxRule?: (ruleId: string) => void;
  onPruneRule?: (ruleId: string) => Promise<void>;
  onRestoreRule?: (ruleId: string) => Promise<void>;
}

const CHART_HEIGHT = 216;
const MARGIN = { top: 18, right: 54, bottom: 26, left: 40 };
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const TIER_FILTER_OPTIONS: Array<{ id: 'all' | RuleImpactTier; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'roas_driver', label: 'ROAS Sürücüleri' },
  { id: 'underperforming', label: 'Düşük Performans' },
  { id: 'steady', label: 'Dengeli' },
];
const TIER_TR_LABELS: Record<RuleImpactTier, string> = {
  roas_driver: 'ROAS Sürücüsü', underperforming: 'Düşük Performans', steady: 'Dengeli',
};

const RuleSparkline: React.FC<{ scores: number[]; tier: RuleImpactTier; selected?: boolean }> = ({ scores, tier, selected = false }) => {
  if (scores.length < 2) return null;
  const w = 52, h = 18;
  const min = Math.min(40, ...scores), span = Math.max(1, Math.max(100, ...scores) - min);
  const pts = scores.map((v, i) => `${((i / (scores.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(' ');
  const stroke = selected ? '#FCE09B' : tier === 'roas_driver' ? '#3CD09E' : tier === 'underperforming' ? '#F26D6D' : '#8A94A6';
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0 overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth={selected ? 1.8 : 1.4} strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
};

export const HarnessOptimizationReportPanel: React.FC<HarnessOptimizationReportPanelProps> = ({
  harness, roasSummary, pruning = false, onOpenSandboxRule, onPruneRule, onRestoreRule,
}) => {
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartWidth, setChartWidth] = useState(640);
  const [tierFilter, setTierFilter] = useState<'all' | RuleImpactTier>('all');
  const [skillFilter, setSkillFilter] = useState<'all' | StudioSubAgentId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [mutatingRuleId, setMutatingRuleId] = useState<string | null>(null);

  const report = useMemo(
    () => buildHarnessOptimizationReport({ harness, roasPoints: roasSummary.points, blendedRoas: roasSummary.blendedRoas, roasTrendDeltaPct: roasSummary.trendDeltaPercent }),
    [harness, roasSummary]
  );
  const filteredRules = useMemo(
    () => filterOptimizationRules(report.rules, { tier: tierFilter, skillId: skillFilter, query: searchQuery }),
    [report.rules, tierFilter, skillFilter, searchQuery]
  );

  useEffect(() => {
    if (selectedRuleId && !report.rules.some((r) => r.ruleId === selectedRuleId)) setSelectedRuleId(null);
  }, [report.rules, selectedRuleId]);

  const selectedRule: RuleOptimizationRecord | null = useMemo(
    () => (selectedRuleId ? report.rules.find((r) => r.ruleId === selectedRuleId) ?? null : null),
    [report.rules, selectedRuleId]
  );

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return undefined;
    const updateWidth = () => {
      const next = Math.max(300, Math.floor(el.getBoundingClientRect().width));
      setChartWidth((prev) => (prev === next ? prev : next));
    };
    updateWidth();
    const raf = window.requestAnimationFrame(updateWidth);
    const stopObserving = observeElementResize(el, updateWidth);
    return () => { window.cancelAnimationFrame(raf); stopObserving(); };
  }, []);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    const timeline = report.timeline;
    if (timeline.length === 0) return;

    const innerW = Math.max(180, chartWidth - MARGIN.left - MARGIN.right);
    const innerH = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;
    const grad = svg.append('defs').append('linearGradient').attr('id', 'harness-report-roas-area').attr('x1', '0%').attr('y1', '0%').attr('x2', '0%').attr('y2', '100%');
    grad.append('stop').attr('offset', '0%').attr('stop-color', '#5CC8FF').attr('stop-opacity', 0.16);
    grad.append('stop').attr('offset', '100%').attr('stop-color', '#5CC8FF').attr('stop-opacity', 0.01);

    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);
    const xScale = d3.scalePoint<string>().domain(timeline.map((d) => d.date)).range([0, innerW]).padding(0.18);

    const scoreValues = timeline.flatMap((d) => [d.driverAvgScore, d.lowPerformerAvgScore]);
    if (selectedRule) selectedRule.timeline.forEach((pt) => scoreValues.push(pt.ruleScore));
    const minScore = Math.max(25, Math.floor(((d3.min(scoreValues) ?? 50) - 8) / 10) * 10);
    const yScoreScale = d3.scaleLinear().domain([minScore, 104]).range([innerH, 0]);
    const yRoasScale = d3.scaleLinear().domain([0, Math.max(4, (d3.max(timeline, (d) => d.roas) ?? 6) * 1.18)]).nice(4).range([innerH, 0]);
    const yTicks = yScoreScale.ticks(5).filter((v) => v <= 100);

    g.append('g').selectAll('line').data(yTicks).join('line')
      .attr('x1', 0).attr('x2', innerW).attr('y1', (d) => yScoreScale(d)).attr('y2', (d) => yScoreScale(d))
      .attr('stroke', 'rgba(255,255,255,0.06)').attr('stroke-width', 1);

    g.append('g').call(d3.axisLeft(yScoreScale).tickValues(yTicks).tickSize(0).tickPadding(7).tickFormat((d) => `${Number(d)}`))
      .call((a) => a.select('.domain').remove()).selectAll('text').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO);

    g.append('g').attr('transform', `translate(${innerW},0)`)
      .call(d3.axisRight(yRoasScale).ticks(4).tickSize(0).tickPadding(7).tickFormat((d) => `${Number(d).toFixed(1)}x`))
      .call((a) => a.select('.domain').remove()).selectAll('text').attr('fill', '#5CC8FF').attr('fill-opacity', 0.85).attr('font-size', '9.5px').attr('font-family', MONO);

    g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', innerH).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.10)').attr('stroke-width', 1);

    const keptDates: string[] = [];
    if (timeline.length === 1) keptDates.push(timeline[0].date);
    else {
      const lastX = xScale(timeline[timeline.length - 1].date) ?? innerW;
      let prevX = xScale(timeline[0].date) ?? 0;
      keptDates.push(timeline[0].date);
      for (let i = 1; i < timeline.length - 1; i++) {
        const cx = xScale(timeline[i].date) ?? 0;
        if (cx - prevX >= 54 && lastX - cx >= 54) { keptDates.push(timeline[i].date); prevX = cx; }
      }
      if (lastX - prevX >= 32.4) keptDates.push(timeline[timeline.length - 1].date);
    }

    const labelMap = new Map(timeline.map((t) => [t.date, t.shortLabel]));
    const xAxisG = g.append('g').attr('transform', `translate(0,${innerH})`);
    keptDates.forEach((isoDate) => {
      const xp = xScale(isoDate);
      if (xp !== undefined) {
        xAxisG.append('text').attr('x', xp).attr('y', 16).attr('text-anchor', 'middle')
          .attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO).text(labelMap.get(isoDate) ?? isoDate);
      }
    });

    type Pt = (typeof timeline)[number];
    const mkLine = (yFn: (d: Pt) => number) => d3.line<Pt>().x((d) => xScale(d.date) ?? 0).y(yFn).curve(d3.curveMonotoneX);

    g.append('path').datum(timeline).attr('fill', 'url(#harness-report-roas-area)')
      .attr('d', d3.area<Pt>().x((d) => xScale(d.date) ?? 0).y0(innerH).y1((d) => yRoasScale(d.roas)).curve(d3.curveMonotoneX));
    g.append('path').datum(timeline).attr('data-testid', 'harness-report-roas-line').attr('fill', 'none')
      .attr('stroke', '#5CC8FF').attr('stroke-width', 1.8).attr('stroke-dasharray', '4 3').attr('d', mkLine((d) => yRoasScale(d.roas)));
    g.append('path').datum(timeline).attr('data-testid', 'harness-report-drivers-line').attr('fill', 'none')
      .attr('stroke', '#3CD09E').attr('stroke-width', selectedRule ? 1.7 : 2.2).attr('stroke-opacity', selectedRule ? 0.65 : 1).attr('d', mkLine((d) => yScoreScale(d.driverAvgScore)));
    g.append('path').datum(timeline).attr('data-testid', 'harness-report-lowperformers-line').attr('fill', 'none')
      .attr('stroke', '#F26D6D').attr('stroke-width', selectedRule ? 1.7 : 2.1).attr('stroke-opacity', selectedRule ? 0.65 : 0.95).attr('d', mkLine((d) => yScoreScale(d.lowPerformerAvgScore)));

    if (selectedRule && selectedRule.timeline.length > 0) {
      g.append('path').datum(selectedRule.timeline).attr('data-testid', 'harness-report-selected-rule-line').attr('fill', 'none')
        .attr('stroke', '#FCE09B').attr('stroke-width', 2.5).attr('stroke-linecap', 'round')
        .attr('d', d3.line<(typeof selectedRule.timeline)[number]>().x((d) => xScale(d.date) ?? 0).y((d) => yScoreScale(d.ruleScore)).curve(d3.curveMonotoneX));
      g.append('g').selectAll('circle').data(selectedRule.timeline).join('circle')
        .attr('cx', (d) => xScale(d.date) ?? 0).attr('cy', (d) => yScoreScale(d.ruleScore)).attr('r', 3.4)
        .attr('fill', '#FCE09B').attr('stroke', '#15110D').attr('stroke-width', 1.5);
    }

    if (hoverIndex !== null && timeline[hoverIndex]) {
      const pt = timeline[hoverIndex];
      const hx = xScale(pt.date) ?? 0;
      g.append('line').attr('x1', hx).attr('x2', hx).attr('y1', 0).attr('y2', innerH)
        .attr('stroke', 'rgba(243,241,236,0.24)').attr('stroke-dasharray', '2 2').attr('stroke-width', 1);
      const dots = [
        { y: yRoasScale(pt.roas), color: '#5CC8FF' },
        { y: yScoreScale(pt.driverAvgScore), color: '#3CD09E' },
        { y: yScoreScale(pt.lowPerformerAvgScore), color: '#F26D6D' },
        ...(selectedRule?.timeline[hoverIndex] ? [{ y: yScoreScale(selectedRule.timeline[hoverIndex].ruleScore), color: '#FCE09B' }] : []),
      ];
      dots.forEach(({ y, color }) =>
        g.append('circle').attr('cx', hx).attr('cy', y).attr('r', 4.2).attr('fill', color).attr('stroke', '#15110D').attr('stroke-width', 1.6)
      );
    }

    const colW = Math.max(16, innerW / Math.max(timeline.length, 1));
    g.append('g').selectAll('rect').data(timeline).join('rect')
      .attr('x', (d) => Math.max(0, (xScale(d.date) ?? 0) - colW / 2)).attr('y', 0).attr('width', colW).attr('height', innerH)
      .attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('mouseenter', (_, d) => { const idx = timeline.findIndex((t) => t.date === d.date); if (idx >= 0) setHoverIndex(idx); })
      .on('mouseleave', () => setHoverIndex(null));
  }, [chartWidth, report.timeline, selectedRule, hoverIndex]);

  const activePoint = hoverIndex !== null && report.timeline[hoverIndex] ? report.timeline[hoverIndex] : report.timeline[report.timeline.length - 1] ?? null;
  const activeSelectedRulePoint = selectedRule && activePoint
    ? selectedRule.timeline.find((p) => p.date === activePoint.date) ?? selectedRule.timeline[selectedRule.timeline.length - 1] ?? null
    : null;

  const mutateRule = async (ruleId: string, fn?: (id: string) => Promise<void>) => {
    if (!fn || mutatingRuleId) return;
    setMutatingRuleId(ruleId);
    try { await fn(ruleId); } finally { setMutatingRuleId(null); }
  };

  if (report.totalRulesAnalyzed === 0) {
    return (
      <StudioCard variant="surface" impasto={false} testId="harness-report-empty" className="border-dashed border-white/[0.12] p-8 text-center space-y-2">
        <p className="font-display text-sm font-semibold text-[#F3F1EC]">Henüz analiz edilecek kural bulunmuyor</p>
        <p className="text-xs text-[var(--color-ink-muted)] max-w-md mx-auto">ROAS korelasyon eğrilerini oluşturmak için en az bir uzman hattı çalıştırın veya Sandbox üzerinden kural ekleyin.</p>
      </StudioCard>
    );
  }

  const toggleRule = (id: string) => setSelectedRuleId((prev) => (prev === id ? null : id));

  return (
    <div data-testid="harness-optimization-report-panel" className="space-y-5">
      <StudioCard variant="inset" testId="harness-report-kpi-strip" className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:gap-y-0 sm:divide-x sm:divide-white/[0.08] py-3.5 px-1">
        {[
          { label: 'ROAS Sürücüleri', testId: 'harness-report-drivers-count', value: String(report.roasDriversCount), color: 'text-[#3CD09E]', sub: `Ort. ${report.avgDriverScore}/100 · ${report.avgDriverRoas.toFixed(2)}x` },
          { label: 'Düşük Performans', testId: 'harness-report-low-count', value: String(report.underperformersCount), color: 'text-[#F26D6D]', sub: `Ort. ${report.avgLowPerformerScore}/100 · ${report.avgLowPerformerRoas.toFixed(2)}x` },
          { label: 'Sürücü – Zayıf Farkı', testId: 'harness-report-roas-spread', value: `${report.roasSpreadDelta >= 0 ? '+' : ''}${report.roasSpreadDelta.toFixed(2)}x`, color: 'text-[#F8CA6D]', sub: 'Atfedilen ROAS farkı' },
          { label: 'Canlı Kampanya ROAS', value: `${report.blendedRoas.toFixed(2)}x`, color: 'text-[#5CC8FF]', sub: `${report.timeline.length} dönem senkronize` },
        ].map((kpi) => (
          <div key={kpi.label} className="px-3.5 space-y-0.5">
            <p className="text-[11px] text-[var(--color-ink-muted)]">{kpi.label}</p>
            <p data-testid={kpi.testId} className={`font-mono text-xl font-bold ${kpi.color} tabular-nums`}>{kpi.value}</p>
            <p className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </StudioCard>

      <StudioCard as="section" variant="surface" padding="sm" aria-label="Zaman içinde kural kalitesi ve kampanya ROAS ilişkisi" testId="harness-report-d3-chart" data-selected-rule-id={selectedRule?.ruleId ?? ''} className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-[14px] font-semibold text-[#F3F1EC]">Zaman İçinde Kural Kalitesi ve Canlı ROAS İlişkisi</h3>
            <p className="text-[11.5px] text-[var(--color-ink-muted)]">Aşağıdaki listeden herhangi bir kurala tıklayarak bireysel eğrisini ROAS grafiği üzerine bindirin.</p>
          </div>
          {selectedRule && (
            <button type="button" data-testid="harness-report-clear-overlay-btn" onClick={() => setSelectedRuleId(null)} className="text-[11px] font-medium text-[#FCE09B] hover:text-[#F3F1EC] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
              Kural eğrisini temizle
            </button>
          )}
        </div>

        {activePoint && (
          <StudioCard variant="inset" testId="harness-report-chart-readout" className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-[10.5px] tabular-nums">
            <span className="text-[#F3F1EC] font-semibold">{activePoint.shortLabel} ({activePoint.date})</span>
            <div className="flex flex-wrap items-center gap-3 text-[var(--color-ink-muted)]">
              <span>ROAS: <strong className="text-[#5CC8FF] font-semibold">{activePoint.roas.toFixed(2)}x</strong></span>
              <span>Sürücüler: <strong className="text-[#3CD09E] font-semibold">{activePoint.driverAvgScore.toFixed(0)}/100</strong></span>
              <span>Düşük Perf.: <strong className="text-[#F26D6D] font-semibold">{activePoint.lowPerformerAvgScore.toFixed(0)}/100</strong></span>
              {selectedRule && activeSelectedRulePoint && <span>Seçili ({selectedRule.skillLabel}): <strong className="text-[#FCE09B] font-semibold">{activeSelectedRulePoint.ruleScore}/100</strong></span>}
            </div>
          </StudioCard>
        )}

        <StudioCard variant="inset" className="px-2 pt-2 pb-1.5">
          <div ref={chartContainerRef} className="w-full">
            <svg ref={svgRef} data-testid="harness-report-d3-svg" width={chartWidth} height={CHART_HEIGHT} role="img" aria-label="Stüdyo kural puanlarını kampanya ROAS trendi ile karşılaştıran çift eksenli D3 grafiği" className="block w-full h-auto select-none" />
          </div>
        </StudioCard>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10.5px] font-mono text-[var(--color-ink-muted)]">
          <span className="inline-flex items-center gap-1.5 text-[#3CD09E]"><span className="inline-block w-3 h-[2px] rounded-full bg-[#3CD09E]" />ROAS Sürücüleri Ort.</span>
          <span className="inline-flex items-center gap-1.5 text-[#F26D6D]"><span className="inline-block w-3 h-[2px] rounded-full bg-[#F26D6D]" />Düşük Performans Ort.</span>
          <span className="inline-flex items-center gap-1.5 text-[#5CC8FF]"><span className="inline-block w-3.5 border-t-2 border-dashed border-[#5CC8FF]" />Kampanya ROAS (Sağ Eksen)</span>
          {selectedRule && <span className="inline-flex items-center gap-1.5 text-[#FCE09B]"><span className="inline-block w-3 h-[2.5px] rounded-full bg-[#FCE09B]" />Seçili: {selectedRule.skillLabel}</span>}
        </div>
      </StudioCard>

      <section aria-label="En yüksek ROAS katkısı sağlayanlar ve düşük performanslı kurallar" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { kind: 'driver' as const, title: 'En Güçlü ROAS Sürücüleri', testId: 'harness-report-top-drivers', avg: report.avgDriverRoas, items: report.topRoasDrivers.slice(0, 3), color: 'text-[#3CD09E]', Icon: TrendingUp },
          { kind: 'low' as const, title: 'Düşük Performanslı Kurallar', testId: 'harness-report-low-performers', avg: report.avgLowPerformerRoas, items: report.lowPerformers.slice(0, 3), color: 'text-[#F26D6D]', Icon: TrendingDown },
        ].map(({ kind, title, testId, avg, items, color, Icon }) => (
          <StudioCard key={kind} variant="inset" padding="sm" testId={testId} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5"><Icon className={`w-3.5 h-3.5 ${color} shrink-0`} /><h3 className="font-display text-[13.5px] font-semibold text-[#F3F1EC]">{title}</h3></div>
              <span className={`font-mono text-[10.5px] ${color} tabular-nums`}>Ort. {avg.toFixed(2)}x</span>
            </div>
            <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
              {items.map((item) => {
                const isSelected = selectedRuleId === item.ruleId;
                const busy = mutatingRuleId === item.ruleId || pruning;
                return (
                  <div key={item.ruleId} data-testid={`report-${kind}-item-${item.ruleId}`} className={`py-2.5 px-2 -mx-2 rounded-xl transition-colors ${isSelected ? 'bg-[#FCE09B]/[0.08]' : 'hover:bg-white/[0.025]'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" onClick={() => toggleRule(item.ruleId)} className="text-left min-w-0 flex-1 space-y-1 cursor-pointer">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-[var(--color-ink-muted)] tabular-nums">
                          <span className={`${color} font-semibold`}>{item.skillLabel}</span><span aria-hidden="true">·</span>
                          <span>{item.roasLiftDelta >= 0 ? '+' : ''}{item.roasLiftDelta.toFixed(2)}x {kind === 'driver' ? 'etki' : 'ROAS'}</span><span aria-hidden="true">·</span>
                          <span>{kind === 'driver' ? `r=${item.roasCorrelation.toFixed(2)}` : `${item.avgScore}/100`}</span>
                        </div>
                        <p className="text-xs text-[#E6E3DC] leading-snug line-clamp-2">{item.text}</p>
                      </button>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <RuleSparkline scores={item.timeline.map((t) => t.ruleScore)} tier={item.tier} selected={isSelected} />
                        <div className="flex items-center gap-2">
                          {onOpenSandboxRule && (
                            <button type="button" onClick={() => onOpenSandboxRule(item.ruleId)} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--color-ink-muted)] hover:text-[#FCE09B] transition-colors whitespace-nowrap cursor-pointer">
                              <FlaskConical className="w-3 h-3" /><span>{kind === 'driver' ? 'Sandbox' : 'Ayarla'}</span>
                            </button>
                          )}
                          {kind === 'low' && item.status === 'active' && onPruneRule && (
                            <button type="button" disabled={busy} data-testid={`report-prune-rule-${item.ruleId}`} onClick={() => void mutateRule(item.ruleId, onPruneRule)} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#F26D6D] hover:text-[#FCA5A5] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer">
                              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Scissors className="w-3 h-3" />}<span>Buda</span>
                            </button>
                          )}
                          {kind === 'low' && item.status === 'pruned' && onRestoreRule && (
                            <button type="button" disabled={busy} data-testid={`report-restore-rule-${item.ruleId}`} onClick={() => void mutateRule(item.ruleId, onRestoreRule)} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#5CC8FF] hover:text-[#93DCFF] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer">
                              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}<span>Geri Al</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </StudioCard>
        ))}
      </section>

      <StudioCard as="section" variant="inset" padding="sm" aria-label="Tüm kuralların performans tablosu" testId="harness-report-rules-table" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-[14px] font-semibold text-[#F3F1EC]">Bireysel Kural Performans Defteri</h3>
          <span data-testid="harness-report-filtered-count" className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">{filteredRules.length} / {report.totalRulesAnalyzed} kural</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StudioTabBar ariaLabel="Kural performans katmanı filtresi" className="gap-1 p-1 rounded-full bg-[#120F0C] border border-white/[0.08]">
            {TIER_FILTER_OPTIONS.map((opt, idx) => (
              <StudioTabButton key={opt.id} idKey={`report-tier-${opt.id}`} index={idx} size="xs" shape="pill" selected={tierFilter === opt.id} testId={`report-tier-filter-${opt.id}`} onClick={() => setTierFilter(opt.id)}>{opt.label}</StudioTabButton>
            ))}
          </StudioTabBar>
          <select aria-label="Departmana göre filtrele" data-testid="report-skill-filter" value={skillFilter} onChange={(e) => setSkillFilter(e.target.value as 'all' | StudioSubAgentId)} className="h-8 rounded-full bg-[#120F0C] border border-white/[0.08] px-3 text-[11.5px] text-[#E6E3DC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer">
            <option value="all">Tüm Departmanlar (6)</option>
            {STUDIO_SUBAGENT_CATALOG.map((meta) => <option key={meta.id} value={meta.id}>{meta.shortName}</option>)}
          </select>
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input type="text" value={searchQuery} data-testid="report-search-input" onChange={(e) => setSearchQuery(e.target.value)} placeholder="Kural metninde ara..." aria-label="Kural metninde ara" className="w-full h-8 pl-8 pr-3 rounded-full bg-[#120F0C] border border-white/[0.08] text-[11.5px] text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]" />
          </div>
        </div>

        {filteredRules.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--color-ink-muted)] border-t border-white/[0.06]">Seçili filtrelere uygun kural bulunamadı.</div>
        ) : (
          <div className="overflow-x-auto border-t border-white/[0.07]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10.5px] font-mono text-[var(--color-ink-muted)]">
                  <th className="py-2 pr-2 font-medium">Departman &amp; Kural</th>
                  <th className="py-2 px-2 font-medium">Eğilim</th>
                  <th className="py-2 px-2 font-medium text-right">Skor</th>
                  <th className="py-2 px-2 font-medium text-right">ROAS Etkisi</th>
                  <th className="py-2 pl-2 font-medium text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredRules.map((item) => {
                  const isSelected = selectedRuleId === item.ruleId;
                  const busy = mutatingRuleId === item.ruleId || pruning;
                  const tierColor = item.tier === 'roas_driver' ? 'text-[#3CD09E]' : item.tier === 'underperforming' ? 'text-[#F26D6D]' : 'text-[var(--color-ink-muted)]';
                  return (
                    <tr key={item.ruleId} data-testid={`report-table-row-${item.ruleId}`} onClick={() => toggleRule(item.ruleId)} className={`transition-colors cursor-pointer ${isSelected ? 'bg-[#FCE09B]/[0.07]' : 'hover:bg-white/[0.025]'}`}>
                      <td className="py-2.5 pr-2 max-w-[300px]">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums">
                          <span className="text-[#F3F1EC] font-semibold">{item.skillLabel}</span><span aria-hidden="true" className="text-white/25">·</span>
                          <span className={tierColor}>{TIER_TR_LABELS[item.tier]}</span>
                          {item.status === 'pruned' && <><span aria-hidden="true" className="text-white/25">·</span><span className="text-[#5CC8FF]">Budandı</span></>}
                        </div>
                        <p className="text-xs text-[#E6E3DC] line-clamp-2 mt-0.5 leading-snug">{item.text}</p>
                      </td>
                      <td className="py-2.5 px-2"><RuleSparkline scores={item.timeline.map((t) => t.ruleScore)} tier={item.tier} selected={isSelected} /></td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className="text-[#F3F1EC] font-semibold">%{item.avgScore}</span>
                        <span className="block text-[10px] text-[var(--color-ink-muted)]">{item.uses} kul.</span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className={`font-semibold ${item.roasLiftDelta >= 0 ? 'text-[#3CD09E]' : 'text-[#F26D6D]'}`}>{item.roasLiftDelta >= 0 ? '+' : ''}{item.roasLiftDelta.toFixed(2)}x</span>
                        <span className="block text-[10px] text-[var(--color-ink-muted)]">{item.estimatedAttributedRoas.toFixed(2)}x · r={item.roasCorrelation.toFixed(2)}</span>
                      </td>
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-2">
                          {onOpenSandboxRule && <button type="button" onClick={() => onOpenSandboxRule(item.ruleId)} className="text-[11px] font-medium text-[var(--color-accent)] hover:text-[#FCE09B] transition-colors cursor-pointer">Sandbox</button>}
                          {item.status === 'active' && onPruneRule && <button type="button" disabled={busy} onClick={() => void mutateRule(item.ruleId, onPruneRule)} className="text-[11px] font-medium text-[#F26D6D] hover:text-[#FCA5A5] disabled:opacity-50 transition-colors cursor-pointer">Buda</button>}
                          {item.status === 'pruned' && onRestoreRule && <button type="button" disabled={busy} onClick={() => void mutateRule(item.ruleId, onRestoreRule)} className="text-[11px] font-medium text-[#5CC8FF] hover:text-[#93DCFF] disabled:opacity-50 transition-colors cursor-pointer">Geri Al</button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </StudioCard>
    </div>
  );
};
