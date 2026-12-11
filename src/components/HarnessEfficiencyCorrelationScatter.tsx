import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Crosshair, FlaskConical, Loader2, RotateCcw, Scissors } from 'lucide-react';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS, DEFAULT_MONTHLY_AD_HISTORY,
  computeHistoricalPerformanceSeries, normalizeDailyAdEntries,
  type ComputedDailyPerformancePoint, type DailyAdPerformanceEntry,
} from '../utils/etsyProfitRoas';
import {
  buildHarnessCorrelationScatterData, filterCorrelationScatterPoints,
  type CorrelationScatterPoint, type EfficiencyQuadrant,
} from '../utils/harnessCorrelationScatter';
import type { SkillHarnessState } from '../utils/skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG, type StudioSubAgentId } from '../utils/studioSubAgents';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { observeElementResize } from '../utils/safeResizeObserver';

const ROAS_HISTORY_STORAGE_KEY = 'parca_etsy_roas_daily_history_v1';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

interface HarnessEfficiencyCorrelationScatterProps {
  harness: SkillHarnessState | null;
  roasPoints?: ComputedDailyPerformancePoint[];
  blendedRoas?: number | null;
  roasTrendDeltaPct?: number | null;
  pruning?: boolean;
  onOpenSandboxRule?: (ruleId: string) => void;
  onPruneRule?: (ruleId: string) => Promise<void>;
  onRestoreRule?: (ruleId: string) => Promise<void>;
  onSelectRule?: (ruleId: string) => void;
}

const QUADRANT_COLOR: Record<EfficiencyQuadrant, string> = {
  high_impact: '#34D399', hidden_gem: '#38BDF8', resource_drain: '#FB7185', low_priority: '#94A3B8',
};
const QUADRANT_TEXT_CLASS: Record<EfficiencyQuadrant, string> = {
  high_impact: 'text-[#34D399]', hidden_gem: 'text-[#38BDF8]', resource_drain: 'text-[#FB7185]', low_priority: 'text-[#94A3B8]',
};
const QUADRANT_TR_LABEL: Record<EfficiencyQuadrant, string> = {
  high_impact: 'Yüksek Etki', hidden_gem: 'Yüksek Potansiyel', resource_drain: 'Verimsiz Kural', low_priority: 'İzleme Listesi',
};
const QUADRANT_FILTERS: Array<{ id: 'all' | EfficiencyQuadrant; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'high_impact', label: 'Yüksek Etki' },
  { id: 'resource_drain', label: 'Verimsiz Kural' },
  { id: 'hidden_gem', label: 'Yüksek Potansiyel' },
  { id: 'low_priority', label: 'İzleme Listesi' },
];

function loadFallbackRoasHistory(): DailyAdPerformanceEntry[] {
  if (typeof window === 'undefined') return DEFAULT_MONTHLY_AD_HISTORY;
  try {
    const raw = window.localStorage.getItem(ROAS_HISTORY_STORAGE_KEY);
    if (!raw) return DEFAULT_MONTHLY_AD_HISTORY;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_MONTHLY_AD_HISTORY;
    const norm = normalizeDailyAdEntries(parsed);
    return norm.length > 0 ? norm : DEFAULT_MONTHLY_AD_HISTORY;
  } catch {
    return DEFAULT_MONTHLY_AD_HISTORY;
  }
}

export const HarnessEfficiencyCorrelationScatter: React.FC<HarnessEfficiencyCorrelationScatterProps> = ({
  harness, roasPoints, blendedRoas, roasTrendDeltaPct = null, pruning = false,
  onOpenSandboxRule, onPruneRule, onRestoreRule, onSelectRule,
}) => {
  const [quadrantFilter, setQuadrantFilter] = useState<'all' | EfficiencyQuadrant>('all');
  const [skillFilter, setSkillFilter] = useState<'all' | StudioSubAgentId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pruned'>('all');
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [hoveredRuleId, setHoveredRuleId] = useState<string | null>(null);
  const [mutatingRuleId, setMutatingRuleId] = useState<string | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(664);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const fallbackRoasSummary = useMemo(() => {
    if (roasPoints && roasPoints.length > 0 && typeof blendedRoas === 'number') return null;
    return computeHistoricalPerformanceSeries(loadFallbackRoasHistory(), DEFAULT_ETSY_PROFIT_ROAS_INPUTS);
  }, [roasPoints, blendedRoas]);

  const effectiveRoasPoints = roasPoints && roasPoints.length > 0 ? roasPoints : fallbackRoasSummary?.points ?? [];
  const effectiveBlendedRoas = typeof blendedRoas === 'number' && blendedRoas > 0 ? blendedRoas : fallbackRoasSummary?.blendedRoas ?? 5.12;
  const effectiveTrendDelta = roasTrendDeltaPct ?? fallbackRoasSummary?.trendDeltaPercent ?? null;

  const scatterData = useMemo(
    () => buildHarnessCorrelationScatterData({ harness, roasPoints: effectiveRoasPoints, blendedRoas: effectiveBlendedRoas, roasTrendDeltaPct: effectiveTrendDelta }),
    [harness, effectiveRoasPoints, effectiveBlendedRoas, effectiveTrendDelta]
  );
  const filteredPoints = useMemo(
    () => filterCorrelationScatterPoints(scatterData.points, { quadrant: quadrantFilter, skillId: skillFilter, status: statusFilter }),
    [scatterData.points, quadrantFilter, skillFilter, statusFilter]
  );
  const filteredIdSet = useMemo(() => new Set(filteredPoints.map((p) => p.ruleId)), [filteredPoints]);

  const inspectedPoint: CorrelationScatterPoint | null = useMemo(() => {
    const activeId = hoveredRuleId ?? selectedRuleId;
    if (activeId) {
      const found = scatterData.points.find((p) => p.ruleId === activeId);
      if (found) return found;
    }
    if (filteredPoints.length > 0) {
      return filteredPoints.find((p) => p.quadrant === 'resource_drain' && p.status === 'active')
        ?? filteredPoints.find((p) => p.quadrant === 'resource_drain')
        ?? [...filteredPoints].sort((a, b) => b.roasOutcome - a.roasOutcome)[0]
        ?? filteredPoints[0];
    }
    return scatterData.points[0] ?? null;
  }, [hoveredRuleId, selectedRuleId, filteredPoints, scatterData.points]);

  useEffect(() => {
    const el = chartHostRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w >= 280) setChartWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    return observeElementResize(el, measure);
  }, []);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || scatterData.points.length === 0) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = Math.max(300, chartWidth), height = 264;
    const margin = { top: 20, right: 20, bottom: 38, left: 54 };
    const innerW = Math.max(140, width - margin.left - margin.right);
    const innerH = Math.max(120, height - margin.top - margin.bottom);

    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const xVals = scatterData.points.map((p) => p.usageFrequency);
    const yVals = scatterData.points.map((p) => p.roasOutcome);
    const minX = Math.max(0, Math.floor((Math.min(...xVals) - 2.5) / 2) * 2);
    const maxX = Math.ceil((Math.max(...xVals) + 3) / 2) * 2;
    const minY = Math.max(0, Math.floor((Math.min(...yVals) - 0.8) * 2) / 2);
    const maxY = Math.ceil((Math.max(...yVals) + 0.9) * 2) / 2;

    const xScale = d3.scaleLinear().domain([minX, maxX]).range([0, innerW]);
    const yScale = d3.scaleLinear().domain([minY, maxY]).range([innerH, 0]);
    const charMin = Math.min(...scatterData.points.map((p) => p.tokenChars));
    const charMax = Math.max(...scatterData.points.map((p) => p.tokenChars));
    const radiusScale = d3.scaleSqrt().domain([charMin, Math.max(charMin + 20, charMax)]).range([5.5, 9.2]);

    const tx = Math.max(0, Math.min(innerW, xScale(scatterData.usageThreshold)));
    const ty = Math.max(0, Math.min(innerH, yScale(scatterData.roasThreshold)));

    g.append('rect').attr('x', tx).attr('y', 0).attr('width', Math.max(0, innerW - tx)).attr('height', Math.max(0, ty)).attr('fill', '#34D399').attr('fill-opacity', 0.045);
    g.append('rect').attr('x', tx).attr('y', ty).attr('width', Math.max(0, innerW - tx)).attr('height', Math.max(0, innerH - ty)).attr('fill', '#FB7185').attr('fill-opacity', 0.05);

    const yTicks = yScale.ticks(5), xTicks = xScale.ticks(6);
    g.append('g').selectAll('line').data(yTicks).join('line').attr('x1', 0).attr('x2', innerW).attr('y1', (d) => yScale(d)).attr('y2', (d) => yScale(d)).attr('stroke', 'rgba(255,255,255,0.055)');
    g.append('g').selectAll('line').data(xTicks).join('line').attr('x1', (d) => xScale(d)).attr('x2', (d) => xScale(d)).attr('y1', 0).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.04)');

    g.append('line').attr('data-testid', 'correlation-roas-threshold').attr('x1', 0).attr('x2', innerW).attr('y1', ty).attr('y2', ty).attr('stroke', 'rgba(252,224,155,0.34)').attr('stroke-dasharray', '4 3');
    g.append('line').attr('data-testid', 'correlation-usage-threshold').attr('x1', tx).attr('x2', tx).attr('y1', 0).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.22)').attr('stroke-dasharray', '4 3');

    g.append('text').attr('x', 6).attr('y', Math.max(24, ty - 5)).attr('fill', 'rgba(252,224,155,0.68)').attr('font-size', '8.5px').attr('font-family', MONO).text(`Hedef ${scatterData.roasThreshold.toFixed(1)}x`);
    g.append('text').attr('x', Math.min(innerW - 78, tx + 5)).attr('y', 12).attr('fill', 'rgba(148,163,184,0.72)').attr('font-size', '8.5px').attr('font-family', MONO).text(`medyan ${scatterData.usageThreshold.toFixed(0)}/30g`);

    [
      [innerW - 6, 12, 'end', 'Yüksek Etki', '#34D399'],
      [innerW - 6, innerH - 7, 'end', 'Verimsiz Kurallar', '#FB7185'],
      [6, 12, 'start', 'Yüksek Potansiyel', '#38BDF8'],
      [6, innerH - 7, 'start', 'İzleme Listesi', '#94A3B8'],
    ].forEach(([x, y, anchor, text, fill]) => {
      g.append('text').attr('x', x as number).attr('y', y as number).attr('text-anchor', anchor as string)
        .attr('fill', fill as string).attr('fill-opacity', 0.78).attr('font-size', '9.5px').attr('font-weight', '600').attr('font-family', MONO).text(text as string);
    });

    if (scatterData.trendLine) {
      const tl = scatterData.trendLine;
      g.append('line').attr('data-testid', 'correlation-trendline')
        .attr('x1', xScale(tl.x1)).attr('y1', yScale(Math.max(minY, Math.min(maxY, tl.y1))))
        .attr('x2', xScale(tl.x2)).attr('y2', yScale(Math.max(minY, Math.min(maxY, tl.y2))))
        .attr('stroke', '#FCE09B').attr('stroke-opacity', 0.48).attr('stroke-width', 1.5).attr('stroke-dasharray', '6 4');
    }

    g.append('g').call(d3.axisLeft(yScale).tickValues(yTicks).tickSize(0).tickPadding(7).tickFormat((d) => `${Number(d).toFixed(1)}x`))
      .call((a) => a.select('.domain').remove()).selectAll('text').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO);
    g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', innerH).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.12)');
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(xScale).tickValues(xTicks).tickSize(0).tickPadding(8).tickFormat((d) => `${Number(d)}`))
      .call((a) => a.select('.domain').remove()).selectAll('text').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO);

    g.append('text').attr('x', innerW / 2).attr('y', innerH + 31).attr('text-anchor', 'middle').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO).text('Kural Kullanım Sıklığı (30g)');
    g.append('text').attr('transform', 'rotate(-90)').attr('x', -innerH / 2).attr('y', -42).attr('text-anchor', 'middle').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO).text('Atfedilen ROAS');

    if (inspectedPoint) {
      const ix = xScale(inspectedPoint.usageFrequency), iy = yScale(inspectedPoint.roasOutcome);
      const drawDrop = (testId: string, x1: number, x2: number, y1: number, y2: number) =>
        g.append('line').attr('data-testid', testId).attr('x1', x1).attr('x2', x2).attr('y1', y1).attr('y2', y2)
          .attr('stroke', '#FCE09B').attr('stroke-opacity', 0.34).attr('stroke-dasharray', '3 3').style('pointer-events', 'none');
      drawDrop('correlation-crosshair-x', ix, ix, iy, innerH);
      drawDrop('correlation-crosshair-y', 0, ix, iy, iy);

      const drawPill = (x: number, y: number, w: number, text: string) => {
        g.append('rect').attr('x', x).attr('y', y).attr('width', w).attr('height', 14).attr('rx', 3)
          .attr('fill', '#2E261E').attr('stroke', 'rgba(252,224,155,0.45)').attr('stroke-width', 0.8).style('pointer-events', 'none');
        g.append('text').attr('x', x + w / 2).attr('y', y + 10).attr('text-anchor', 'middle').attr('fill', '#FCE09B')
          .attr('font-size', '8.5px').attr('font-weight', '600').attr('font-family', MONO).style('pointer-events', 'none').text(text);
      };
      drawPill(Math.max(0, Math.min(innerW - 44, ix - 22)), innerH + 2, 44, inspectedPoint.usageFrequency.toFixed(1));
      drawPill(-40, Math.max(0, Math.min(innerH - 14, iy - 7)), 36, `${inspectedPoint.roasOutcome.toFixed(1)}x`);
    }

    const activeInspectId = inspectedPoint?.ruleId ?? null;
    const sorted = [...scatterData.points].sort((a, b) =>
      a.ruleId === activeInspectId ? 1 : b.ruleId === activeInspectId ? -1 : (filteredIdSet.has(a.ruleId) ? 1 : 0) - (filteredIdSet.has(b.ruleId) ? 1 : 0)
    );
    const dotsGroup = g.append('g');
    sorted.forEach((pt) => {
      const cx = xScale(pt.usageFrequency), cy = yScale(pt.roasOutcome), r = radiusScale(pt.tokenChars);
      const inFilter = filteredIdSet.has(pt.ruleId), isInspected = pt.ruleId === activeInspectId;
      if (isInspected) {
        dotsGroup.append('circle').attr('cx', cx).attr('cy', cy).attr('r', r + 4.5).attr('fill', 'none')
          .attr('stroke', '#FCE09B').attr('stroke-width', 1.6).attr('stroke-opacity', 0.85).style('pointer-events', 'none');
      }
      dotsGroup.append('circle')
        .attr('data-testid', `scatter-point-${pt.ruleId}`).attr('data-quadrant', pt.quadrant)
        .attr('tabindex', inFilter ? 0 : -1).attr('role', 'button')
        .attr('aria-label', `${pt.skillLabel}, ${pt.quadrantLabel}, ${pt.usageFrequency.toFixed(1)} executions per 30 days, ${pt.roasOutcome.toFixed(2)}x ROAS`)
        .attr('cx', cx).attr('cy', cy).attr('r', isInspected ? r + 1.2 : r)
        .attr('fill', QUADRANT_COLOR[pt.quadrant]).attr('fill-opacity', inFilter ? (isInspected ? 1 : 0.84) : 0.16)
        .attr('stroke', isInspected ? '#FCE09B' : pt.status === 'pruned' ? '#F3F1EC' : '#120F0C')
        .attr('stroke-opacity', inFilter ? (isInspected ? 1 : 0.88) : 0.16).attr('stroke-width', isInspected ? 1.8 : 1.3)
        .attr('stroke-dasharray', pt.status === 'pruned' && !isInspected ? '2 1.5' : null)
        .style('cursor', 'pointer').style('outline', 'none')
        .on('pointerenter', () => setHoveredRuleId(pt.ruleId))
        .on('pointerleave', () => setHoveredRuleId(null))
        .on('focus', () => setSelectedRuleId(pt.ruleId))
        .on('keydown', (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedRuleId(pt.ruleId); onSelectRule?.(pt.ruleId); } })
        .on('click', () => { setSelectedRuleId(pt.ruleId); onSelectRule?.(pt.ruleId); });
    });
  }, [scatterData, filteredIdSet, inspectedPoint, chartWidth, onSelectRule]);

  const handlePruneOrRestore = async (pt: CorrelationScatterPoint) => {
    if (mutatingRuleId || pruning) return;
    setMutatingRuleId(pt.ruleId);
    try {
      if (pt.status === 'pruned' && onRestoreRule) await onRestoreRule(pt.ruleId);
      else if (pt.status === 'active' && onPruneRule) await onPruneRule(pt.ruleId);
    } finally { setMutatingRuleId(null); }
  };

  if (scatterData.points.length === 0) {
    return (
      <StudioCard variant="surface" impasto={false} testId="correlation-scatter-empty" className="border-dashed border-white/[0.12] p-6 text-center space-y-1.5">
        <p className="font-display text-xs font-semibold text-[#F3F1EC]">Verimlilik Korelasyonu (Kullanım vs. ROAS)</p>
        <p className="text-[11px] text-[var(--color-ink-muted)]">Kural kullanım sıklığını ROAS getirisiyle eşleştirmek için en az bir kural ekleyin veya değerlendirin.</p>
      </StudioCard>
    );
  }

  return (
    <section aria-label="Harness Efficiency Correlation" data-testid="harness-correlation-scatter" data-quadrant-filter={quadrantFilter} data-skill-filter={skillFilter} data-inspected-rule-id={inspectedPoint?.ruleId ?? ''} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#FCE09B] shrink-0" />
            <h3 className="font-display text-[14px] font-semibold text-[#F3F1EC] tracking-tight">Kural Verimlilik Korelasyonu (Kullanım × ROAS)</h3>
          </div>
          <p className="text-[11.5px] text-[var(--color-ink-muted)] mt-0.5">Kural çalışma sıklığını canlı ROAS getirisiyle haritalayarak Yüksek Etki ve Verimsiz Kuralları ayrıştırır</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <select aria-label="Kural durumuna göre filtrele" data-testid="scatter-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'pruned')} className="h-8 rounded-full bg-[var(--color-surface)] border border-white/[0.08] px-3 text-[11px] text-[#E6E3DC] focus:outline-none focus:border-[var(--color-accent)] shrink-0 cursor-pointer">
            <option value="all">Tüm Durumlar</option><option value="active">Yalnızca Aktif</option><option value="pruned">Yalnızca Budanan</option>
          </select>
          <select aria-label="Departmana göre filtrele" data-testid="scatter-skill-filter" value={skillFilter} onChange={(e) => setSkillFilter(e.target.value as 'all' | StudioSubAgentId)} className="h-8 rounded-full bg-[var(--color-surface)] border border-white/[0.08] px-3 text-[11px] text-[#E6E3DC] focus:outline-none focus:border-[var(--color-accent)] shrink-0 cursor-pointer">
            <option value="all">Tüm Departmanlar (6)</option>
            {STUDIO_SUBAGENT_CATALOG.map((meta) => <option key={meta.id} value={meta.id}>{meta.shortName}</option>)}
          </select>
        </div>
      </div>

      <StudioCard variant="surface" testId="scatter-kpi-strip" className="grid grid-cols-3 divide-x divide-white/[0.08]">
        <button type="button" data-testid="scatter-kpi-high-impact" aria-pressed={quadrantFilter === 'high_impact'} onClick={() => setQuadrantFilter((p) => (p === 'high_impact' ? 'all' : 'high_impact'))} className={`px-3.5 py-3 space-y-0.5 min-w-0 text-left transition-colors cursor-pointer ${quadrantFilter === 'high_impact' ? 'bg-[#18241A]' : 'hover:bg-white/[0.025]'}`}>
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Yüksek Etkili Kurallar</p>
          <p data-testid="scatter-high-impact-count" className="font-mono text-lg font-bold text-[#34D399] tabular-nums leading-tight">{scatterData.highImpactCount}</p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">Ort. {scatterData.highImpactAvgRoas.toFixed(2)}x ROAS</p>
        </button>
        <button type="button" data-testid="scatter-kpi-resource-drain" aria-pressed={quadrantFilter === 'resource_drain'} onClick={() => setQuadrantFilter((p) => (p === 'resource_drain' ? 'all' : 'resource_drain'))} className={`px-3.5 py-3 space-y-0.5 min-w-0 text-left transition-colors cursor-pointer ${quadrantFilter === 'resource_drain' ? 'bg-[#29151B]' : 'hover:bg-white/[0.025]'}`}>
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Verimsiz Kurallar</p>
          <p data-testid="scatter-resource-drain-count" className="font-mono text-lg font-bold text-[#FB7185] tabular-nums leading-tight">{scatterData.resourceDrainCount}</p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">{scatterData.resourceDrainAvgRoas.toFixed(2)}x · {scatterData.drainTokenChars} krk</p>
        </button>
        <div className="px-3.5 py-3 space-y-0.5 min-w-0">
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Etki – Verimsizlik Farkı</p>
          <p data-testid="scatter-efficiency-spread" className="font-mono text-lg font-bold text-[#FCE09B] tabular-nums leading-tight">{scatterData.efficiencySpreadRoas >= 0 ? '+' : ''}{scatterData.efficiencySpreadRoas.toFixed(2)}x</p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">Kullanım–ROAS r={scatterData.usageRoasCorrelation >= 0 ? '+' : ''}{scatterData.usageRoasCorrelation.toFixed(2)}</p>
        </div>
      </StudioCard>

      <StudioCard variant="surface" padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
          <StudioTabBar ariaLabel="Korelasyon bölgesi filtreleri" className="gap-0.5 p-1 rounded-full bg-[#120F0C] border border-white/[0.07]">
            {QUADRANT_FILTERS.map((opt, idx) => (
              <StudioTabButton key={opt.id} idKey={`scatter-quad-${opt.id}`} index={idx} size="xs" shape="pill" selected={quadrantFilter === opt.id} testId={`scatter-quadrant-filter-${opt.id}`} onClick={() => setQuadrantFilter(opt.id)}>{opt.label}</StudioTabButton>
            ))}
          </StudioTabBar>
          <span data-testid="scatter-visible-count" className="text-[10.5px] font-mono tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap">
            {filteredPoints.length}/{scatterData.points.length} kural · Hedef {scatterData.roasThreshold.toFixed(2)}x
          </span>
        </div>

        <StudioCard variant="inset" className="px-2 pt-2 pb-1">
          <div ref={chartHostRef} className="w-full min-w-0">
            <svg ref={svgRef} role="img" aria-label="Kural kullanım sıklığını ROAS getirisi ile eşleştiren D3 korelasyon saçılım grafiği" data-testid="correlation-scatter-d3-svg" className="block w-full select-none overflow-visible" />
          </div>
        </StudioCard>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06] text-[10.5px] font-mono text-[var(--color-ink-muted)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {(['high_impact', 'resource_drain', 'hidden_gem', 'low_priority'] as EfficiencyQuadrant[]).map((q) => (
              <span key={q} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: QUADRANT_COLOR[q] }} /><span>{QUADRANT_TR_LABEL[q]}</span>
              </span>
            ))}
          </div>
          <span className="whitespace-nowrap">Nokta boyutu = kural yükü · Kesikli çizgi = regresyon</span>
        </div>

        {inspectedPoint && (
          <div data-testid="scatter-rule-inspector" className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] font-mono tabular-nums">
                <span className={`font-semibold ${QUADRANT_TEXT_CLASS[inspectedPoint.quadrant]}`}>{QUADRANT_TR_LABEL[inspectedPoint.quadrant]}</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-[#E6E3DC] font-semibold">{inspectedPoint.skillLabel}</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-[var(--color-ink-secondary)]">Kullanım {inspectedPoint.usageFrequency.toFixed(1)}/30g</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className={inspectedPoint.roasOutcome >= scatterData.roasThreshold ? 'text-[#34D399] font-semibold' : 'text-[#FB7185] font-semibold'}>{inspectedPoint.roasOutcome.toFixed(2)}x ROAS</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="text-[var(--color-ink-muted)]">{inspectedPoint.tokenChars} krk</span>
              </div>
              <p data-testid="scatter-inspector-rule-text" className="text-xs text-[#F3F1EC] leading-snug line-clamp-2">{inspectedPoint.text}</p>
              <p className="text-[11px] text-[var(--color-ink-muted)]">{inspectedPoint.actionHint}</p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
              {onOpenSandboxRule && (
                <button type="button" data-testid="scatter-inspector-sandbox-btn" onClick={() => onOpenSandboxRule(inspectedPoint.ruleId)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#191511] hover:bg-[#332A21] border border-white/[0.10] text-[11px] font-semibold text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                  <FlaskConical className="w-3 h-3 text-[var(--color-accent)]" /><span>Sandbox</span>
                </button>
              )}
              {inspectedPoint.status === 'active' && onPruneRule && (
                <button type="button" disabled={pruning || mutatingRuleId === inspectedPoint.ruleId} data-testid="scatter-inspector-prune-btn" onClick={() => void handlePruneOrRestore(inspectedPoint)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#2A161B] hover:bg-[#3A1E25] border border-[#FB7185]/35 text-[11px] font-semibold text-[#FECDD3] hover:text-[#F3F1EC] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer">
                  {mutatingRuleId === inspectedPoint.ruleId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Scissors className="w-3 h-3 text-[#FB7185]" />}<span>Buda</span>
                </button>
              )}
              {inspectedPoint.status === 'pruned' && onRestoreRule && (
                <button type="button" disabled={pruning || mutatingRuleId === inspectedPoint.ruleId} data-testid="scatter-inspector-restore-btn" onClick={() => void handlePruneOrRestore(inspectedPoint)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#251E17] hover:bg-[#30261D] border border-[#38BDF8]/35 text-[11px] font-semibold text-[#BAE6FD] hover:text-[#F3F1EC] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer">
                  {mutatingRuleId === inspectedPoint.ruleId ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3 text-[#38BDF8]" />}<span>Geri Al</span>
                </button>
              )}
            </div>
          </div>
        )}
      </StudioCard>
    </section>
  );
};
