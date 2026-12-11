import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, ArrowUpRight, Scissors, TrendingDown, TrendingUp } from 'lucide-react';
import type { SkillHarnessState } from '../utils/skillHarnessEngine';
import type { StudioSubAgentId } from '../utils/studioSubAgents';
import { AgentEfficiencySeries, EfficiencyWindowDays, buildHarnessEfficiencyDashboardData } from '../utils/harnessEfficiencyAnalytics';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { observeElementResize } from '../utils/safeResizeObserver';

type ChartMetricMode = 'ratio' | 'success_rate';

interface HarnessEfficiencyDashboardProps {
  harness: SkillHarnessState | null;
  compact?: boolean;
  onSelectAgentDesk?: (agentId: StudioSubAgentId) => void;
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const WINDOW_OPTIONS: Array<{ value: EfficiencyWindowDays; label: string }> = [
  { value: 30, label: '30g' }, { value: 14, label: '14g' }, { value: 7, label: '7g' },
];
const METRIC_OPTIONS: Array<{ value: ChartMetricMode; label: string }> = [
  { value: 'ratio', label: 'Oran (B:P)' }, { value: 'success_rate', label: 'Başarı %' },
];
const TIER_TEXT_CLASS: Record<AgentEfficiencySeries['tier'], string> = {
  peak: 'text-[#34D399]', balanced: 'text-[#5CC8FF]', needs_prune: 'text-[#FB7185]',
};

const InlineAgentSparkline: React.FC<{
  points: AgentEfficiencySeries['points']; color: string; metricMode: ChartMetricMode; highlighted: boolean;
}> = ({ points, color, metricMode, highlighted }) => {
  const pathD = useMemo(() => {
    if (points.length < 2) return '';
    const vals = points.map((p) => (metricMode === 'ratio' ? p.successToPruneRatio : p.successRatePct));
    const minVal = Math.min(...vals), span = Math.max(0.2, Math.max(...vals) - minVal);
    return points.map((pt, i) => {
      const v = metricMode === 'ratio' ? pt.successToPruneRatio : pt.successRatePct;
      return `${i === 0 ? 'M' : 'L'}${(2 + (i / (points.length - 1)) * 72).toFixed(1)},${(19 - ((v - minVal) / span) * 16).toFixed(1)}`;
    }).join(' ');
  }, [points, metricMode]);

  if (!pathD) return null;
  return (
    <svg width={76} height={22} viewBox="0 0 76 22" className="shrink-0 overflow-visible" aria-hidden="true">
      <path d={pathD} fill="none" stroke={color} strokeWidth={highlighted ? 2.1 : 1.5} strokeOpacity={highlighted ? 1 : 0.82} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const HarnessEfficiencyDashboard: React.FC<HarnessEfficiencyDashboardProps> = ({ harness, compact = false, onSelectAgentDesk }) => {
  const [windowDays, setWindowDays] = useState<EfficiencyWindowDays>(30);
  const [metricMode, setMetricMode] = useState<ChartMetricMode>('ratio');
  const [selectedAgentId, setSelectedAgentId] = useState<StudioSubAgentId | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(compact ? 456 : 668);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const dashboard = useMemo(() => buildHarnessEfficiencyDashboardData(harness, { windowDays }), [harness, windowDays]);
  useEffect(() => { setHoverIndex(null); }, [windowDays, metricMode]);

  useEffect(() => {
    const el = chartHostRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w >= 260) setChartWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    return observeElementResize(el, measure);
  }, []);

  const selectedAgent = useMemo(() => (selectedAgentId ? dashboard.agents.find((a) => a.agentId === selectedAgentId) ?? null : null), [dashboard.agents, selectedAgentId]);
  const activeDayIndex = dashboard.dates.length === 0 ? -1 : hoverIndex !== null && hoverIndex >= 0 && hoverIndex < dashboard.dates.length ? hoverIndex : dashboard.dates.length - 1;
  const activeDateMeta = activeDayIndex >= 0 ? dashboard.dates[activeDayIndex] ?? null : null;

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || dashboard.agents.length === 0 || dashboard.dates.length === 0) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = Math.max(280, chartWidth), height = compact ? 176 : 228;
    const margin = { top: 14, right: 16, bottom: 26, left: metricMode === 'ratio' ? 42 : 40 };
    const innerW = Math.max(120, width - margin.left - margin.right);
    const innerH = Math.max(80, height - margin.top - margin.bottom);
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);

    if (selectedAgent) {
      const grad = svg.append('defs').append('linearGradient').attr('id', `efficiency-focus-grad-${selectedAgent.agentId}`).attr('x1', '0%').attr('y1', '0%').attr('x2', '0%').attr('y2', '100%');
      grad.append('stop').attr('offset', '0%').attr('stop-color', selectedAgent.color).attr('stop-opacity', 0.22);
      grad.append('stop').attr('offset', '100%').attr('stop-color', selectedAgent.color).attr('stop-opacity', 0.01);
    }

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const xScale = d3.scalePoint<string>().domain(dashboard.dates.map((d) => d.date)).range([0, innerW]).padding(0.08);
    const valOf = (pt: AgentEfficiencySeries['points'][number]) => (metricMode === 'ratio' ? pt.successToPruneRatio : pt.successRatePct);
    const allValues = dashboard.agents.flatMap((a) => a.points.map(valOf));

    const yScale = metricMode === 'ratio'
      ? d3.scaleLinear().domain([0, Math.ceil(Math.max(2.5, (d3.max(allValues) ?? 6) * 1.12) / 2) * 2]).range([innerH, 0])
      : d3.scaleLinear().domain([Math.max(35, Math.floor(((d3.min(allValues) ?? 60) - 8) / 10) * 10), 104]).range([innerH, 0]);
    const yTicks = metricMode === 'ratio' ? yScale.ticks(5) : yScale.ticks(4).filter((v) => v <= 100);

    g.append('g').selectAll('line').data(yTicks).join('line').attr('x1', 0).attr('x2', innerW).attr('y1', (d) => yScale(d)).attr('y2', (d) => yScale(d)).attr('stroke', 'rgba(255,255,255,0.06)');
    g.append('g').call(d3.axisLeft(yScale).tickValues(yTicks).tickSize(0).tickPadding(7).tickFormat((d) => (metricMode === 'ratio' ? `${Number(d).toFixed(1)}x` : `${Number(d)}%`)))
      .call((a) => a.select('.domain').remove()).selectAll('text').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO);
    g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', innerH).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.10)');

    const minTickPx = compact ? 64 : 76;
    const keptDates: Array<{ date: string; shortLabel: string }> = [];
    const totalDates = dashboard.dates.length;
    if (totalDates > 0) {
      const first = dashboard.dates[0], last = dashboard.dates[totalDates - 1];
      const lastX = xScale(last.date) ?? innerW;
      let prevX = xScale(first.date) ?? 0;
      keptDates.push(first);
      for (let i = 1; i < totalDates - 1; i++) {
        const cur = dashboard.dates[i], cx = xScale(cur.date) ?? 0;
        if (cx - prevX >= minTickPx && lastX - cx >= minTickPx * 0.85) { keptDates.push(cur); prevX = cx; }
      }
      if (totalDates > 1 && lastX - prevX >= minTickPx * 0.55) keptDates.push(last);
    }

    const xAxisG = g.append('g').attr('transform', `translate(0,${innerH})`);
    keptDates.forEach((d) => {
      const xp = xScale(d.date);
      if (xp !== undefined) xAxisG.append('text').attr('x', xp).attr('y', 17).attr('text-anchor', 'middle').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO).text(d.shortLabel);
    });

    if (selectedAgent) {
      g.append('path').datum(selectedAgent.points).attr('fill', `url(#efficiency-focus-grad-${selectedAgent.agentId})`)
        .attr('d', d3.area<AgentEfficiencySeries['points'][number]>().x((d) => xScale(d.date) ?? 0).y0(innerH).y1((d) => yScale(valOf(d))).curve(d3.curveMonotoneX));
    }

    const ordered = [...dashboard.agents].sort((a, b) => (a.agentId === selectedAgentId ? 1 : b.agentId === selectedAgentId ? -1 : 0));
    const lineGen = d3.line<AgentEfficiencySeries['points'][number]>().x((d) => xScale(d.date) ?? 0).y((d) => yScale(valOf(d))).curve(d3.curveMonotoneX);

    ordered.forEach((agent) => {
      const isFocused = !selectedAgentId || agent.agentId === selectedAgentId;
      g.append('path').datum(agent.points).attr('data-testid', `efficiency-agent-line-${agent.agentId}`).attr('fill', 'none')
        .attr('stroke', agent.color).attr('stroke-width', selectedAgentId === agent.agentId ? 2.6 : isFocused ? 1.85 : 1.15)
        .attr('stroke-opacity', isFocused ? 0.96 : 0.2).attr('stroke-linecap', 'round').attr('d', lineGen);
      if (isFocused) {
        const prunePts = agent.points.filter((pt) => pt.hadPruneEvent);
        if (prunePts.length > 0) {
          g.append('g').selectAll('path').data(prunePts).join('path')
            .attr('data-testid', `efficiency-prune-marker-${agent.agentId}`)
            .attr('transform', (pt) => `translate(${xScale(pt.date) ?? 0},${yScale(valOf(pt))})`)
            .attr('d', 'M 0 -4 L 4 0 L 0 4 L -4 0 Z').attr('fill', '#15110D').attr('stroke', agent.color).attr('stroke-width', 1.6);
        }
      }
    });

    if (hoverIndex !== null && dashboard.dates[hoverIndex]) {
      const hx = xScale(dashboard.dates[hoverIndex].date) ?? 0;
      g.append('line').attr('x1', hx).attr('x2', hx).attr('y1', 0).attr('y2', innerH).attr('stroke', 'rgba(255,255,255,0.22)').attr('stroke-dasharray', '2 2');
      ordered.forEach((agent) => {
        if (selectedAgentId && agent.agentId !== selectedAgentId) return;
        const pt = agent.points[hoverIndex];
        if (pt) {
          g.append('circle').attr('cx', hx).attr('cy', yScale(valOf(pt))).attr('r', selectedAgentId === agent.agentId ? 4.2 : 3.1)
            .attr('fill', agent.color).attr('stroke', '#15110D').attr('stroke-width', 1.5);
        }
      });
    }

    const dateCoords = dashboard.dates.map((d, idx) => ({ idx, x: xScale(d.date) ?? 0 }));
    g.append('rect').attr('width', innerW).attr('height', innerH).attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('pointermove', (event: PointerEvent) => {
        const [mx] = d3.pointer(event);
        let bestIdx = 0, bestDist = Infinity;
        for (const item of dateCoords) { const d = Math.abs(item.x - mx); if (d < bestDist) { bestDist = d; bestIdx = item.idx; } }
        setHoverIndex(bestIdx);
      })
      .on('pointerleave', () => setHoverIndex(null));
  }, [dashboard, chartWidth, compact, metricMode, selectedAgentId, selectedAgent, hoverIndex]);

  const readoutItems = useMemo(() => {
    if (activeDayIndex < 0) return [];
    const targetList = selectedAgent ? [selectedAgent] : dashboard.agents.slice(0, compact ? 2 : 3);
    return targetList.map((a) => {
      const pt = a.points[activeDayIndex];
      return { agentId: a.agentId, agentName: a.agentName, color: a.color, ratio: pt?.successToPruneRatio ?? a.currentRatio, successRatePct: pt?.successRatePct ?? a.avgScore, hadPruneEvent: pt?.hadPruneEvent ?? false };
    });
  }, [activeDayIndex, selectedAgent, dashboard.agents, compact]);

  if (dashboard.agents.length === 0) {
    return (
      <StudioCard variant="inset" impasto={false} testId="harness-efficiency-empty" className="border-dashed border-white/[0.10] p-5 text-center space-y-1.5">
        <p className="font-display text-xs font-semibold text-[#F3F1EC]">Harness Efficiency Dashboard</p>
        <p className="text-[11px] text-[var(--color-ink-muted)]">Run or configure Studio skill rules to plot 30-day agent success-to-prune ratios.</p>
      </StudioCard>
    );
  }

  return (
    <section aria-label="Harness Efficiency Dashboard" data-testid="harness-efficiency-dashboard" data-window-days={windowDays} data-metric-mode={metricMode} data-selected-agent={selectedAgentId ?? 'all'} className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5"><Activity className="w-3.5 h-3.5 text-[#34D399] shrink-0" /><h3 className="font-display text-[14px] font-semibold text-[#F3F1EC] tracking-tight">Ajan Verimlilik Trendi ({windowDays} Gün)</h3></div>
          <p className="text-[11.5px] text-[var(--color-ink-muted)] mt-0.5">Son {windowDays} günde her uzman ajanın başarı / budama oranı performansı</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <StudioTabBar role="group" ariaLabel="Grafik ölçüt modu" className="gap-0.5 p-0.5 rounded-full bg-[#120F0C] border border-white/[0.08]">
            {METRIC_OPTIONS.map((opt, idx) => (
              <StudioTabButton key={opt.value} idKey={`eff-metric-${opt.value}`} index={idx} role="button" size="xs" shape="pill" selected={metricMode === opt.value} aria-pressed={metricMode === opt.value} testId={`efficiency-metric-${opt.value}`} onClick={() => setMetricMode(opt.value)}>{opt.label}</StudioTabButton>
            ))}
          </StudioTabBar>
          <StudioTabBar role="group" ariaLabel="Zaman aralığı" className="gap-0.5 p-0.5 rounded-full bg-[#120F0C] border border-white/[0.08]">
            {WINDOW_OPTIONS.map((opt, idx) => (
              <StudioTabButton key={opt.value} idKey={`eff-win-${opt.value}`} index={idx + 2} role="button" size="xs" shape="pill" selected={windowDays === opt.value} aria-pressed={windowDays === opt.value} testId={`efficiency-window-${opt.value}`} className="font-mono" onClick={() => setWindowDays(opt.value)}>{opt.label}</StudioTabButton>
            ))}
          </StudioTabBar>
        </div>
      </div>

      <StudioCard variant="inset" testId="efficiency-kpi-strip" className="grid grid-cols-3 divide-x divide-white/[0.08] py-3">
        <div className="px-3.5 space-y-0.5 min-w-0">
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Ortalama B:P Oranı</p>
          <p data-testid="efficiency-blended-ratio" className="font-mono text-base sm:text-lg font-bold text-[#34D399] tabular-nums leading-tight">{dashboard.blendedCurrentRatio.toFixed(2)}:1</p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">{dashboard.blendedDeltaPct >= 0 ? '+' : ''}{dashboard.blendedDeltaPct.toFixed(1)}% ({windowDays}g değişim)</p>
        </div>
        <div className="px-3.5 space-y-0.5 min-w-0">
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">En Güçlü Ajan</p>
          <p className="font-display text-[13.5px] sm:text-[14.5px] font-semibold text-[#FCE09B] truncate leading-tight pt-0.5">{dashboard.topAgent?.agentName ?? '—'}</p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">{dashboard.topAgent ? `${dashboard.topAgent.currentRatio.toFixed(2)}:1 · ${dashboard.topAgent.avgScore}/100` : '—'}</p>
        </div>
        <div className="px-3.5 space-y-0.5 min-w-0">
          <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Budama Etkinliği</p>
          <p className="font-mono text-base sm:text-lg font-bold text-[#5CC8FF] tabular-nums leading-tight">{dashboard.totalPrunedRules}<span className="text-[11px] font-normal text-[var(--color-ink-muted)] ml-1">budanan</span></p>
          <p className="font-mono text-[10.5px] tabular-nums text-[var(--color-ink-muted)] truncate">
            {dashboard.mostPrunedAgent && dashboard.mostPrunedAgent.prunedRulesCount > 0 ? `En çok: ${dashboard.mostPrunedAgent.agentName} (${dashboard.mostPrunedAgent.prunedRulesCount})` : `${dashboard.totalActiveRules} aktif kural`}
          </p>
        </div>
      </StudioCard>

      <StudioCard variant="surface" padding="sm" testId="efficiency-d3-chart-card" className="space-y-2.5">
        <div data-testid="efficiency-chart-readout" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-mono tabular-nums border-b border-white/[0.06] pb-2">
          <span className="text-[#E6E3DC] font-semibold whitespace-nowrap">{activeDateMeta ? `${activeDateMeta.shortLabel} (${activeDateMeta.date})` : '—'}</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {readoutItems.map((item) => (
              <span key={item.agentId} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                <span className="text-[var(--color-ink-muted)]">{item.agentName}:</span>
                <span className="text-[#F3F1EC] font-semibold">{metricMode === 'ratio' ? `${item.ratio.toFixed(2)}:1` : `${item.successRatePct}%`}</span>
                {item.hadPruneEvent && <span className="text-[#FB7185] text-[9.5px]">(prune)</span>}
              </span>
            ))}
          </div>
        </div>

        <div ref={chartHostRef} className="w-full min-w-0">
          <svg ref={svgRef} role="img" aria-label={`Individual Studio agent success-to-prune ratio over the last ${windowDays} days`} data-testid="harness-efficiency-d3-svg" className="block w-full select-none overflow-visible" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1.5 border-t border-white/[0.05]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <button type="button" data-testid="efficiency-agent-filter-all" onClick={() => setSelectedAgentId(null)} className={`text-[10px] font-mono transition-colors whitespace-nowrap cursor-pointer ${selectedAgentId === null ? 'text-[#F3F1EC] font-semibold underline decoration-[var(--color-accent)] underline-offset-4' : 'text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'}`}>
              All ({dashboard.agents.length})
            </button>
            {dashboard.agents.map((agent) => {
              const isSelected = selectedAgentId === agent.agentId;
              const isDimmed = selectedAgentId !== null && !isSelected;
              return (
                <button key={agent.agentId} type="button" data-testid={`efficiency-agent-toggle-${agent.agentId}`} aria-pressed={isSelected} onClick={() => setSelectedAgentId((p) => (p === agent.agentId ? null : agent.agentId))}
                  className={`inline-flex items-center gap-1 text-[10px] font-mono transition-opacity whitespace-nowrap cursor-pointer ${isDimmed ? 'opacity-40 hover:opacity-80 text-[var(--color-ink-muted)]' : isSelected ? 'text-[#F3F1EC] font-semibold' : 'text-[#C8CDD8] hover:text-[#F3F1EC]'}`}>
                  <span aria-hidden="true" className="w-2 h-0.5 rounded-full shrink-0" style={{ backgroundColor: agent.color }} /><span>{agent.agentName}</span>
                </button>
              );
            })}
          </div>
          <span className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
            <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rotate-45 border border-[#8A94A6] bg-[#15110D]" /><span>Prune</span>
          </span>
        </div>
      </StudioCard>

      <StudioCard variant="inset" testId="efficiency-agent-breakdown">
        <div className="px-4 py-2.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#F3F1EC]">Ajan Bazlı Başarı / Budama Dağılımı ({windowDays}g)</span>
          <span className="text-[10.5px] font-mono text-[var(--color-ink-muted)]">Eğriyi izole etmek için ajana tıklayın</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            {!compact && (
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] font-mono text-[var(--color-ink-muted)]">
                  <th className="py-2 pl-4 pr-2 font-medium">Uzman Ajan</th>
                  <th className="py-2 px-2 font-medium">{windowDays}g Eğri</th>
                  <th className="py-2 px-2 font-medium text-right">B:P Oranı</th>
                  <th className="py-2 px-2 font-medium text-right">Değişim</th>
                  <th className="py-2 px-2 font-medium text-right">Kurallar</th>
                  <th className="py-2 pl-2 pr-4 font-medium text-right">Durum</th>
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-white/[0.05]">
              {dashboard.agents.map((agent) => {
                const isSelected = selectedAgentId === agent.agentId;
                const pos = agent.ratioDeltaPct >= 0;
                return (
                  <tr key={agent.agentId} data-testid={`efficiency-agent-row-${agent.agentId}`} onClick={() => setSelectedAgentId((p) => (p === agent.agentId ? null : agent.agentId))} className={`transition-colors cursor-pointer ${isSelected ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'}`}>
                    <td className="py-2 pl-3 pr-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: agent.color }} />
                        <div className="min-w-0">
                          <p className="text-[11.5px] font-semibold text-[#F3F1EC] truncate">{agent.agentName}</p>
                          {!compact && <p className="text-[10px] text-[var(--color-ink-muted)] truncate">{agent.roleTitle}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-2"><InlineAgentSparkline points={agent.points} color={agent.color} metricMode={metricMode} highlighted={isSelected || selectedAgentId === null} /></td>
                    <td className="py-2 px-2 text-right font-mono text-[11.5px] font-semibold text-[#F3F1EC] tabular-nums whitespace-nowrap">{agent.currentRatio.toFixed(2)}:1</td>
                    <td className="py-2 px-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                      <span className={`inline-flex items-center justify-end gap-0.5 ${pos ? 'text-[#34D399]' : 'text-[#FB7185]'}`}>
                        {pos ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}{pos ? '+' : ''}{agent.ratioDeltaPct.toFixed(1)}%
                      </span>
                    </td>
                    {!compact && (
                      <td className="py-2 px-2 text-right font-mono text-[10.5px] text-[var(--color-ink-secondary)] tabular-nums whitespace-nowrap">
                        <span>{agent.activeRulesCount} act</span><span className="text-white/25 mx-1">/</span>
                        <span className={agent.prunedRulesCount > 0 ? 'text-[#5CC8FF]' : 'text-[var(--color-ink-muted)]'}>{agent.prunedRulesCount} prn</span>
                      </td>
                    )}
                    <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <span className={`font-mono text-[10.5px] font-medium ${TIER_TEXT_CLASS[agent.tier]}`}>
                          {compact ? (agent.prunedRulesCount > 0 ? `${agent.prunedRulesCount} prn` : `${agent.avgScore}%`) : agent.tierLabel}
                        </span>
                        {!compact && onSelectAgentDesk && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); onSelectAgentDesk(agent.agentId); }} aria-label={`Open ${agent.agentName} desk`} className="p-1 rounded-md text-[var(--color-ink-muted)] hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors cursor-pointer">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!compact && dashboard.totalPruneEventsInWindow > 0 && (
          <div className="px-3 py-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[10.5px] font-mono text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5"><Scissors className="w-3 h-3 text-[#5CC8FF]" /><span>{dashboard.totalPruneEventsInWindow} prune milestone{dashboard.totalPruneEventsInWindow === 1 ? '' : 's'} tracked in {windowDays}d window</span></span>
            <span className="tabular-nums">Ratio = Successful Runs / max(1, Pruned Rules)</span>
          </div>
        )}
      </StudioCard>
    </section>
  );
};
