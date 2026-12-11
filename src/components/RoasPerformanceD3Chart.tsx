import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Radar, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import {
  TREND_OPPORTUNITY_GROWTH_THRESHOLD,
  compute30DayProfitProjection,
  computeRoasTrendOpportunities,
  formatCurrencyUsd,
  type ComputedDailyPerformancePoint,
  type HistoricalPerformanceSummary,
  type ProjectedDailyPerformancePoint,
  type RoasTrendOpportunityWindow,
  type TrendRadarSignalInput,
} from '../utils/etsyProfitRoas';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { observeElementResize } from '../utils/safeResizeObserver';

export type D3ChartMode = 'profit' | 'roas';

type HoverTarget = { kind: 'actual' | 'projection'; index: number } | null;

interface RoasPerformanceD3ChartProps {
  summary: HistoricalPerformanceSummary;
  breakEvenRoas: number | null;
  onOpenAdDataEntry: () => void;
  trendSignals?: TrendRadarSignalInput[];
  onOpenTrendRadar?: () => void;
}

const CHART_HEIGHT = 218;
const MARGIN = { top: 34, right: 16, bottom: 26, left: 48 };
const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';

function addLinearGradient(
  defs: d3.Selection<SVGDefsElement, unknown, null, undefined>,
  id: string,
  stops: Array<[string, string, number]>,
  horizontal = false
) {
  const grad = defs.append('linearGradient').attr('id', id)
    .attr('x1', '0%').attr('y1', '0%')
    .attr('x2', horizontal ? '100%' : '0%').attr('y2', horizontal ? '0%' : '100%');
  stops.forEach(([offset, color, opacity]) =>
    grad.append('stop').attr('offset', offset).attr('stop-color', color).attr('stop-opacity', opacity)
  );
}

export const RoasPerformanceD3Chart: React.FC<RoasPerformanceD3ChartProps> = ({
  summary, breakEvenRoas, onOpenAdDataEntry, trendSignals = [], onOpenTrendRadar,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [chartWidth, setChartWidth] = useState(480);
  const [mode, setMode] = useState<D3ChartMode>('profit');
  const [showProjection, setShowProjection] = useState(true);
  const [showTrendOpportunities, setShowTrendOpportunities] = useState(true);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>(null);
  const [selectedOpportunityId, setSelectedOpportunityId] = useState<string | null>(null);
  const [hoveredOpportunityId, setHoveredOpportunityId] = useState<string | null>(null);

  const points = summary.points;
  const projection = useMemo(() => compute30DayProfitProjection(points, 30), [points]);
  const projectionVisible = showProjection && projection.hasProjection;

  const opportunities = useMemo(
    () => computeRoasTrendOpportunities({ points, projection, projectionVisible, trendSignals, thresholdPercent: TREND_OPPORTUNITY_GROWTH_THRESHOLD, maxWindows: 3 }),
    [points, projection, projectionVisible, trendSignals]
  );
  const opportunitiesVisible = showTrendOpportunities && opportunities.length > 0;

  useEffect(() => {
    if (selectedOpportunityId && !opportunities.some((o) => o.id === selectedOpportunityId)) {
      setSelectedOpportunityId(null);
    }
  }, [opportunities, selectedOpportunityId]);

  const activeOpportunityId = hoveredOpportunityId ?? selectedOpportunityId ?? opportunities[0]?.id ?? null;
  const activeOpportunity: RoasTrendOpportunityWindow | null = useMemo(() => {
    if (!opportunitiesVisible) return null;
    return opportunities.find((o) => o.id === activeOpportunityId) ?? opportunities[0] ?? null;
  }, [opportunitiesVisible, opportunities, activeOpportunityId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(260, Math.floor(el.getBoundingClientRect().width));
      setChartWidth((prev) => (prev === next ? prev : next));
    };
    updateWidth();
    return observeElementResize(el, updateWidth);
  }, []);

  const activeReadout:
    | { kind: 'actual'; point: ComputedDailyPerformancePoint }
    | { kind: 'projection'; point: ProjectedDailyPerformancePoint }
    | null = useMemo(() => {
    if (points.length === 0) return null;
    if (hoverTarget?.kind === 'projection' && projectionVisible && projection.points[hoverTarget.index]) {
      return { kind: 'projection', point: projection.points[hoverTarget.index] };
    }
    if (hoverTarget?.kind === 'actual' && points[hoverTarget.index]) {
      return { kind: 'actual', point: points[hoverTarget.index] };
    }
    return { kind: 'actual', point: points[points.length - 1] };
  }, [points, hoverTarget, projectionVisible, projection.points]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    if (points.length === 0) return;

    const innerW = Math.max(140, chartWidth - MARGIN.left - MARGIN.right);
    const innerH = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;
    const defs = svg.append('defs');

    const projIsPositive = mode === 'profit'
      ? projection.day30NetProfit >= 0
      : breakEvenRoas !== null ? (projection.day30Roas ?? 0) >= breakEvenRoas : true;
    const projStroke = projIsPositive ? '#5CC8FF' : '#F28B82';

    addLinearGradient(defs, 'roas-d3-profit-grad', [['0%', '#3CD09E', 0.26], ['100%', '#3CD09E', 0.01]]);
    addLinearGradient(defs, 'roas-d3-roas-grad', [['0%', '#E58D45', 0.28], ['100%', '#E58D45', 0.01]]);
    addLinearGradient(defs, 'roas-d3-proj-band-grad', [['0%', projStroke, 0.06], ['100%', projStroke, 0.16]], true);
    addLinearGradient(defs, 'roas-d3-trend-opp-grad', [['0%', '#F5B041', 0.22], ['100%', '#F5B041', 0.03]]);
    addLinearGradient(defs, 'roas-d3-trend-opp-active-grad', [['0%', '#F8CA6D', 0.30], ['100%', '#F5B041', 0.06]]);

    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);
    const splitX = projectionVisible ? Math.round(innerW * 0.58) : innerW;
    const xActualScale = d3.scalePoint<string>().domain(points.map((p) => p.date)).range([0, splitX]).padding(projectionVisible ? 0.16 : 0.28);
    const anchorX = xActualScale(points[points.length - 1].date) ?? splitX;
    const xProjScale = d3.scaleLinear().domain([0, projection.horizonDays]).range([anchorX, innerW]);

    const getActualVal = (p: ComputedDailyPerformancePoint) => (mode === 'profit' ? p.netProfit : p.roas ?? 0);
    const allYValues = points.map(getActualVal);
    if (projectionVisible) {
      projection.points.forEach((p) => {
        if (mode === 'profit') allYValues.push(p.projectedNetProfit, p.lowerNetProfit, p.upperNetProfit);
        else if (p.projectedRoas !== null) allYValues.push(p.projectedRoas);
      });
    }

    const rawMin = d3.min(allYValues) ?? 0;
    const rawMax = d3.max(allYValues) ?? 10;
    const yMin = mode === 'profit' ? Math.min(0, rawMin * 1.12) : 0;
    const yMax = mode === 'profit'
      ? Math.max(10, rawMax * 1.12, (d3.max(points, (p) => p.adSpend) ?? 0) * 0.45)
      : Math.max(4, rawMax * 1.15, (breakEvenRoas ?? 2) * 1.35);
    const yScale = d3.scaleLinear().domain([yMin, yMax]).nice(4).range([innerH, 0]);

    type OppGeom = { opp: RoasTrendOpportunityWindow; index: number; bandX: number; bandW: number; peakX: number; peakY: number; isActive: boolean };
    const resolvedOpportunities: OppGeom[] = [];
    if (opportunitiesVisible) {
      const histStep = points.length > 1
        ? Math.max(14, ((xActualScale(points[points.length - 1].date) ?? splitX) - (xActualScale(points[0].date) ?? 0)) / (points.length - 1))
        : 28;
      opportunities.forEach((opp, index) => {
        const isActive = opp.id === activeOpportunityId;
        if (opp.zone === 'projection' && projectionVisible && projection.points.length > 0) {
          const x1 = xProjScale(Math.max(0.5, opp.startIndex - 0.4));
          const x2 = xProjScale(Math.min(projection.horizonDays, opp.endIndex + 0.4));
          const bandW = Math.max(18, x2 - x1);
          const bandX = Math.max(anchorX + 1, Math.min(innerW - bandW, x1));
          const peakPt = projection.points[Math.max(0, Math.min(projection.points.length - 1, opp.peakIndex - 1))];
          resolvedOpportunities.push({
            opp, index, bandX, bandW,
            peakX: xProjScale(opp.peakIndex),
            peakY: yScale(mode === 'profit' ? peakPt.projectedNetProfit : peakPt.projectedRoas ?? 0),
            isActive,
          });
        } else {
          const clamp = (i: number) => Math.max(0, Math.min(points.length - 1, i));
          const sIdx = clamp(opp.startIndex);
          const eIdx = Math.max(sIdx, clamp(opp.endIndex));
          const pIdx = clamp(opp.peakIndex);
          const bandX = Math.max(0, (xActualScale(points[sIdx].date) ?? 0) - histStep * 0.32);
          const bandW = Math.max(18, Math.min(splitX, (xActualScale(points[eIdx].date) ?? splitX) + histStep * 0.32) - bandX);
          resolvedOpportunities.push({
            opp, index, bandX, bandW,
            peakX: xActualScale(points[pIdx].date) ?? bandX + bandW / 2,
            peakY: yScale(getActualVal(points[pIdx])),
            isActive,
          });
        }
      });
    }

    if (projectionVisible) {
      g.append('rect').attr('data-testid', 'roas-d3-projection-zone')
        .attr('x', anchorX).attr('y', 0).attr('width', Math.max(0, innerW - anchorX)).attr('height', innerH)
        .attr('fill', projIsPositive ? 'rgba(92, 200, 255, 0.045)' : 'rgba(242, 139, 130, 0.045)');
      g.append('line').attr('x1', anchorX).attr('x2', anchorX).attr('y1', 0).attr('y2', innerH)
        .attr('stroke', 'rgba(243, 241, 236, 0.18)').attr('stroke-dasharray', '2 3').attr('stroke-width', 1);
      g.append('text').attr('x', innerW - 4).attr('y', 11).attr('text-anchor', 'end')
        .attr('fill', projStroke).attr('fill-opacity', 0.85).attr('font-size', '8.5px').attr('font-weight', '600').attr('font-family', MONO_FONT)
        .text(opportunitiesVisible ? '+30g Proj.' : '+30 Gün Projeksiyon');
    }

    if (resolvedOpportunities.length > 0) {
      const oppBandsG = g.append('g').attr('class', 'd3-trend-opportunity-bands');
      resolvedOpportunities.forEach((item) => {
        oppBandsG.append('rect')
          .attr('data-testid', `roas-d3-trend-opportunity-band-${item.index}`)
          .attr('data-trend-growth', item.opp.searchVolumeGrowthPercent)
          .attr('data-opportunity-zone', item.opp.zone)
          .attr('x', item.bandX).attr('y', 0).attr('width', item.bandW).attr('height', innerH)
          .attr('fill', item.isActive ? 'url(#roas-d3-trend-opp-active-grad)' : 'url(#roas-d3-trend-opp-grad)');
        oppBandsG.append('line').attr('x1', item.bandX).attr('x2', item.bandX + item.bandW).attr('y1', 0.75).attr('y2', 0.75)
          .attr('stroke', item.isActive ? '#F8CA6D' : '#F5B041').attr('stroke-opacity', item.isActive ? 0.95 : 0.65).attr('stroke-width', item.isActive ? 2 : 1.4);
        [item.bandX, item.bandX + item.bandW].forEach((edgeX) =>
          oppBandsG.append('line').attr('x1', edgeX).attr('x2', edgeX).attr('y1', 0).attr('y2', innerH)
            .attr('stroke', '#F5B041').attr('stroke-opacity', item.isActive ? 0.55 : 0.28).attr('stroke-dasharray', '3 3').attr('stroke-width', 1)
        );
      });
    }

    g.append('g').attr('class', 'd3-grid').selectAll('line').data(yScale.ticks(4)).join('line')
      .attr('x1', 0).attr('x2', innerW).attr('y1', (d) => yScale(d)).attr('y2', (d) => yScale(d))
      .attr('stroke', 'rgba(255,255,255,0.06)').attr('stroke-width', 1);

    const yAxis = d3.axisLeft(yScale).ticks(4).tickSize(0).tickPadding(8).tickFormat((d) => {
      const n = Number(d);
      return mode === 'roas' ? `${n.toFixed(1)}x` : n < 0 ? `-$${Math.abs(n)}` : `$${n}`;
    });
    g.append('g').call(yAxis).call((a) => a.select('.domain').remove())
      .selectAll('text').attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO_FONT);

    g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', innerH).attr('y2', innerH)
      .attr('stroke', 'rgba(255,255,255,0.10)').attr('stroke-width', 1);

    const labelByDate = new Map(points.map((p) => [p.date, p.shortLabel]));
    const tickDates: string[] = [];
    if (points.length === 1) {
      tickDates.push(points[0].date);
    } else if (points.length >= 2) {
      const firstX = xActualScale(points[0].date) ?? 0;
      const lastX = xActualScale(points[points.length - 1].date) ?? splitX;
      tickDates.push(points[0].date);
      let prevX = firstX;
      for (let i = 1; i < points.length - 1; i++) {
        const cx = xActualScale(points[i].date) ?? 0;
        if (cx - prevX >= 46 && lastX - cx >= 46) { tickDates.push(points[i].date); prevX = cx; }
      }
      if (lastX - firstX >= 32.2) tickDates.push(points[points.length - 1].date);
    }

    const xAxisG = g.append('g').attr('transform', `translate(0,${innerH})`);
    tickDates.forEach((isoDate) => {
      const xPos = xActualScale(isoDate);
      if (xPos === undefined) return;
      xAxisG.append('text').attr('x', xPos).attr('y', 16).attr('text-anchor', 'middle')
        .attr('fill', '#8A94A6').attr('font-size', '9.5px').attr('font-family', MONO_FONT).text(labelByDate.get(isoDate) ?? isoDate);
    });
    if (projectionVisible) {
      [15, 30].filter((d) => d <= projection.horizonDays).forEach((d) => {
        xAxisG.append('text').attr('x', d === 30 ? xProjScale(d) - 2 : xProjScale(d)).attr('y', 16)
          .attr('text-anchor', d === 30 ? 'end' : 'middle').attr('fill', projStroke).attr('fill-opacity', 0.85)
          .attr('font-size', '9.5px').attr('font-family', MONO_FONT).text(`+${d}g`);
      });
    }

    if (mode === 'profit') {
      const spendScale = d3.scaleLinear().domain([0, Math.max(10, d3.max(points, (p) => p.adSpend) ?? 10)]).range([0, innerH * 0.3]);
      const barW = Math.min(16, Math.max(5, (splitX / Math.max(points.length, 1)) * 0.3));
      g.append('g').selectAll('rect').data(points).join('rect')
        .attr('x', (d) => (xActualScale(d.date) ?? 0) - barW / 2).attr('y', (d) => innerH - spendScale(d.adSpend))
        .attr('width', barW).attr('height', (d) => Math.max(2, spendScale(d.adSpend))).attr('rx', 2.5).attr('fill', 'rgba(229, 141, 69, 0.22)');
      if (yMin < 0 && yMax > 0) {
        g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', yScale(0)).attr('y2', yScale(0))
          .attr('stroke', 'rgba(242, 109, 109, 0.45)').attr('stroke-dasharray', '3 3').attr('stroke-width', 1);
      }
    } else if (breakEvenRoas !== null && breakEvenRoas <= yMax) {
      const beY = yScale(breakEvenRoas);
      g.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', beY).attr('y2', beY)
        .attr('stroke', 'rgba(242, 109, 109, 0.65)').attr('stroke-dasharray', '4 3').attr('stroke-width', 1.2);
      const endRoasY = projectionVisible ? yScale(projection.day30Roas ?? 0) : yScale(points[points.length - 1]?.roas ?? 0);
      g.append('text').attr('x', Math.abs(endRoasY - beY) < 18 ? anchorX - 6 : innerW - 4).attr('y', beY > 18 ? beY - 4 : beY + 12)
        .attr('text-anchor', 'end').attr('fill', '#F26D6D').attr('font-size', '9px').attr('font-family', MONO_FONT)
        .text(`Break-even ${breakEvenRoas.toFixed(2)}x`);
    }

    const baselineY = mode === 'profit' ? yScale(Math.max(yMin, 0)) : innerH;
    const areaGen = d3.area<ComputedDailyPerformancePoint>().x((d) => xActualScale(d.date) ?? 0).y0(baselineY).y1((d) => yScale(getActualVal(d))).curve(d3.curveMonotoneX);
    const lineGen = d3.line<ComputedDailyPerformancePoint>().x((d) => xActualScale(d.date) ?? 0).y((d) => yScale(getActualVal(d))).curve(d3.curveMonotoneX);

    g.append('path').datum(points).attr('fill', mode === 'profit' ? 'url(#roas-d3-profit-grad)' : 'url(#roas-d3-roas-grad)').attr('d', areaGen);
    const linePath = g.append('path').datum(points).attr('fill', 'none').attr('stroke', mode === 'profit' ? '#3CD09E' : '#E58D45')
      .attr('stroke-width', 2).attr('stroke-linecap', 'round').attr('d', lineGen);

    const node = linePath.node();
    const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced && node && typeof node.getTotalLength === 'function') {
      const len = node.getTotalLength();
      linePath.attr('stroke-dasharray', `${len} ${len}`).attr('stroke-dashoffset', len)
        .transition().duration(420).ease(d3.easeCubicOut).attr('stroke-dashoffset', 0);
    }

    if (projectionVisible) {
      type ProjCoords = { dayOffset: number; val: number; lower: number; upper: number };
      const anchorVal = mode === 'profit' ? projection.anchorNetProfit : projection.anchorRoas ?? 0;
      const projSeries: ProjCoords[] = [
        { dayOffset: 0, val: anchorVal, lower: anchorVal, upper: anchorVal },
        ...projection.points.map((p) => ({
          dayOffset: p.dayOffset, val: mode === 'profit' ? p.projectedNetProfit : p.projectedRoas ?? 0,
          lower: p.lowerNetProfit, upper: p.upperNetProfit,
        })),
      ];
      if (mode === 'profit') {
        const bandGen = d3.area<ProjCoords>().x((d) => xProjScale(d.dayOffset)).y0((d) => yScale(d.lower)).y1((d) => yScale(d.upper)).curve(d3.curveMonotoneX);
        g.append('path').datum(projSeries).attr('data-testid', 'roas-d3-projection-band').attr('fill', 'url(#roas-d3-proj-band-grad)').attr('d', bandGen);
      }
      const projLineGen = d3.line<ProjCoords>().x((d) => xProjScale(d.dayOffset)).y((d) => yScale(d.val)).curve(d3.curveMonotoneX);
      g.append('path').datum(projSeries).attr('data-testid', 'roas-d3-projection-line').attr('fill', 'none')
        .attr('stroke', projStroke).attr('stroke-width', 2).attr('stroke-dasharray', '5 4').attr('stroke-linecap', 'round').attr('d', projLineGen);

      const endCoord = projSeries[projSeries.length - 1];
      const endX = xProjScale(endCoord.dayOffset);
      const endY = yScale(endCoord.val);
      g.append('circle').attr('cx', endX).attr('cy', endY).attr('r', 7).attr('fill', projStroke).attr('fill-opacity', 0.18);
      g.append('circle').attr('data-testid', 'roas-d3-projection-end-dot').attr('cx', endX).attr('cy', endY).attr('r', 3.8)
        .attr('fill', projStroke).attr('stroke', '#15110D').attr('stroke-width', 1.6);
      g.append('text').attr('data-testid', 'roas-d3-projection-end-label').attr('x', endX - 2)
        .attr('y', endY > 34 ? endY - 10 : Math.min(innerH - 6, endY + 16)).attr('text-anchor', 'end')
        .attr('fill', projStroke).attr('font-size', '9.5px').attr('font-weight', '600').attr('font-family', MONO_FONT)
        .text(mode === 'profit' ? `+30g: ${formatCurrencyUsd(endCoord.val, true)}/g` : `+30g: ${endCoord.val.toFixed(1)}x`);
    }

    if (hoverTarget?.kind === 'actual' && points[hoverTarget.index]) {
      const ax = xActualScale(points[hoverTarget.index].date) ?? 0;
      g.append('line').attr('x1', ax).attr('x2', ax).attr('y1', 0).attr('y2', innerH)
        .attr('stroke', 'rgba(243, 241, 236, 0.24)').attr('stroke-dasharray', '2 2').attr('stroke-width', 1);
    } else if (hoverTarget?.kind === 'projection' && projectionVisible && projection.points[hoverTarget.index]) {
      const hp = projection.points[hoverTarget.index];
      const ax = xProjScale(hp.dayOffset);
      const ay = yScale(mode === 'profit' ? hp.projectedNetProfit : hp.projectedRoas ?? 0);
      g.append('line').attr('x1', ax).attr('x2', ax).attr('y1', 0).attr('y2', innerH)
        .attr('stroke', projStroke).attr('stroke-opacity', 0.45).attr('stroke-dasharray', '2 2').attr('stroke-width', 1);
      g.append('circle').attr('cx', ax).attr('cy', ay).attr('r', 4.6).attr('fill', projStroke).attr('stroke', '#15110D').attr('stroke-width', 1.8);
    }

    g.append('g').selectAll('circle').data(points).join('circle')
      .attr('data-testid', (_, i) => `roas-d3-point-${i}`)
      .attr('cx', (d) => xActualScale(d.date) ?? 0).attr('cy', (d) => yScale(getActualVal(d)))
      .attr('r', (_, i) => (hoverTarget?.kind === 'actual' && hoverTarget.index === i ? 5 : 3.3))
      .attr('fill', (d) => mode === 'profit' ? (d.isProfitable ? '#3CD09E' : '#F26D6D') : breakEvenRoas !== null && (d.roas ?? 0) < breakEvenRoas ? '#F26D6D' : '#E58D45')
      .attr('stroke', '#15110D').attr('stroke-width', 1.6);

    const actualColW = Math.max(14, splitX / Math.max(points.length, 1));
    g.append('g').selectAll('rect').data(points).join('rect')
      .attr('x', (d) => Math.max(0, (xActualScale(d.date) ?? 0) - actualColW / 2)).attr('y', 0)
      .attr('width', actualColW).attr('height', innerH).attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('mouseenter', (_, d) => { const idx = points.findIndex((p) => p.date === d.date); if (idx >= 0) setHoverTarget({ kind: 'actual', index: idx }); })
      .on('mouseleave', () => setHoverTarget(null));

    if (projectionVisible && projection.points.length > 0) {
      const projColW = Math.max(10, innerW - anchorX) / projection.points.length;
      g.append('g').selectAll('rect').data(projection.points).join('rect')
        .attr('data-testid', (d) => `roas-d3-proj-hit-${d.dayOffset}`)
        .attr('x', (d) => xProjScale(d.dayOffset) - projColW / 2).attr('y', 0)
        .attr('width', Math.max(4, projColW)).attr('height', innerH).attr('fill', 'transparent').style('cursor', 'crosshair')
        .on('mouseenter', (_, d) => setHoverTarget({ kind: 'projection', index: d.dayOffset - 1 }))
        .on('mouseleave', () => setHoverTarget(null));
    }

    if (resolvedOpportunities.length > 0) {
      const oppOverlayG = g.append('g').attr('class', 'd3-trend-opportunity-overlay');
      const ordered = [...resolvedOpportunities].sort((a, b) => (a.isActive === b.isActive ? a.index - b.index : a.isActive ? -1 : 1));
      const occupied: Array<[number, number]> = [];
      const wireOpp = <T extends d3.BaseType>(sel: d3.Selection<T, unknown, null, undefined>, id: string) =>
        sel.style('cursor', 'pointer')
          .on('mouseenter', () => setHoveredOpportunityId(id))
          .on('mouseleave', () => setHoveredOpportunityId(null))
          .on('click', () => setSelectedOpportunityId((prev) => (prev === id ? null : id)));

      ordered.forEach((item) => {
        const centerX = item.bandX + item.bandW / 2;
        const fullText = item.opp.badgeText;
        const compactText = `+%${item.opp.searchVolumeGrowthPercent}`;
        const fullW = Math.round(fullText.length * 5.65 + 18);
        const compactW = Math.round(compactText.length * 5.8 + 14);
        const tryPlace = (w: number): number | null => {
          const cx = Math.max(0, Math.min(innerW - w, centerX - w / 2));
          return occupied.some(([s, e]) => cx <= e + 6 && s <= cx + w + 6) ? null : cx;
        };

        let tagX = item.isActive ? tryPlace(fullW) : null;
        let tagText = fullText;
        let tagW = fullW;
        if (tagX === null && !item.isActive) {
          const fullAttempt = tryPlace(fullW);
          if (fullAttempt !== null) { tagX = fullAttempt; }
          else {
            const compactAttempt = tryPlace(compactW);
            if (compactAttempt !== null) { tagX = compactAttempt; tagText = compactText; tagW = compactW; }
          }
        }

        const markerG = wireOpp(oppOverlayG.append('g').attr('data-testid', `roas-d3-trend-opportunity-marker-${item.index}`), item.opp.id);
        markerG.append('circle').attr('cx', item.peakX).attr('cy', item.peakY).attr('r', item.isActive ? 8.5 : 6.5)
          .attr('fill', '#F5B041').attr('fill-opacity', item.isActive ? 0.24 : 0.14);
        const r = item.isActive ? 4.8 : 3.8;
        markerG.append('path').attr('d', `M ${item.peakX} ${item.peakY - r} L ${item.peakX + r} ${item.peakY} L ${item.peakX} ${item.peakY + r} L ${item.peakX - r} ${item.peakY} Z`)
          .attr('fill', item.isActive ? '#F8CA6D' : '#F5B041').attr('stroke', '#15110D').attr('stroke-width', 1.4);

        if (tagX !== null) {
          occupied.push([tagX, tagX + tagW]);
          const tagY = -27;
          const tagH = 19;
          const stemX = Math.max(tagX + 6, Math.min(tagX + tagW - 6, centerX));
          const flagG = wireOpp(oppOverlayG.append('g').attr('data-testid', `roas-d3-trend-opportunity-label-${item.index}`), item.opp.id);
          flagG.append('line').attr('x1', stemX).attr('x2', stemX).attr('y1', tagY + tagH).attr('y2', 0)
            .attr('stroke', item.isActive ? '#F8CA6D' : '#F5B041').attr('stroke-opacity', item.isActive ? 0.85 : 0.55).attr('stroke-width', 1);
          flagG.append('rect').attr('x', tagX).attr('y', tagY).attr('width', tagW).attr('height', tagH).attr('rx', 4)
            .attr('fill', item.isActive ? '#241C10' : '#18150F').attr('stroke', item.isActive ? '#F8CA6D' : '#F5B041')
            .attr('stroke-opacity', item.isActive ? 0.9 : 0.5).attr('stroke-width', item.isActive ? 1.1 : 0.9);
          flagG.append('circle').attr('cx', tagX + 7.5).attr('cy', tagY + tagH / 2).attr('r', 2.2).attr('fill', item.isActive ? '#F8CA6D' : '#F5B041');
          flagG.append('text').attr('x', tagX + 13.5).attr('y', tagY + 12.5).attr('fill', item.isActive ? '#FCE09B' : '#F5B041')
            .attr('font-size', '9px').attr('font-weight', item.isActive ? '700' : '600').attr('font-family', MONO_FONT).text(tagText);
        }
      });
    }
  }, [points, chartWidth, mode, breakEvenRoas, hoverTarget, projectionVisible, projection, opportunitiesVisible, opportunities, activeOpportunityId]);

  const trendPositive = summary.trendDeltaPercent !== null && summary.trendDeltaPercent >= 0;
  const projPositive = projection.projected30DayNetProfit >= 0;

  return (
    <div
      data-testid="roas-d3-chart-section"
      data-point-count={points.length}
      data-chart-mode={mode}
      data-projection-visible={projectionVisible ? 'true' : 'false'}
      data-projection-30d-profit={projection.projected30DayNetProfit}
      data-trend-opportunities-count={opportunities.length}
      data-trend-opportunities-visible={opportunitiesVisible ? 'true' : 'false'}
      className="pt-3.5 border-t border-white/[0.08] space-y-2.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-[13px] font-semibold text-[#F3F1EC]">Kârlılık Eğilimi &amp; 30 Günlük Projeksiyon (D3)</h3>
            {summary.trendDeltaPercent !== null && (
              <span data-testid="roas-d3-trend-delta" className={`inline-flex items-center gap-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${trendPositive ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}`}>
                {trendPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {trendPositive ? '+' : ''}{summary.trendDeltaPercent.toFixed(0)}%
              </span>
            )}
          </div>
          <p className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
            {summary.totalDays} gün · {summary.profitableDays}/{summary.totalDays} kârlı · Ort. ROAS:{' '}
            <span className="text-[var(--color-ink-secondary)]">{summary.blendedRoas !== null ? `${summary.blendedRoas.toFixed(2)}x` : 'N/A'}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {opportunities.length > 0 && (
            <button
              type="button"
              data-testid="d3-toggle-trend-opportunities"
              aria-pressed={showTrendOpportunities}
              onClick={() => setShowTrendOpportunities((p) => !p)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                opportunitiesVisible ? 'bg-[#261E11] border-[#F5B041]/55 text-[#FCE09B]' : 'bg-[#15110D] border-white/[0.08] text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'
              }`}
            >
              <Sparkles className="w-3 h-3 text-[#F5B041] shrink-0" />
              <span>Trend Fırsatı ({opportunities.length})</span>
            </button>
          )}
          <button
            type="button"
            data-testid="d3-toggle-projection"
            aria-pressed={showProjection}
            disabled={!projection.hasProjection}
            onClick={() => setShowProjection((p) => !p)}
            className={`px-2.5 py-1 rounded-lg border text-[10.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              projectionVisible ? 'bg-[#292119] border-[#5CC8FF]/45 text-[#8AD8FF]' : 'bg-[#15110D] border-white/[0.08] text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'
            }`}
          >
            30g Projeksiyon
          </button>
          <StudioTabBar role="group" ariaLabel="Grafik görünümü" className="gap-0.5 p-0.5 rounded-lg bg-[#15110D] border border-white/[0.08]">
            <StudioTabButton idKey="roas-mode-profit" index={0} role="button" size="xs" shape="rounded" selected={mode === 'profit'} aria-pressed={mode === 'profit'} testId="d3-mode-profit" onClick={() => setMode('profit')}>Net Kâr &amp; Harcama</StudioTabButton>
            <StudioTabButton idKey="roas-mode-roas" index={1} role="button" size="xs" shape="rounded" selected={mode === 'roas'} aria-pressed={mode === 'roas'} testId="d3-mode-roas" onClick={() => setMode('roas')}>ROAS Eğilimi</StudioTabButton>
          </StudioTabBar>
        </div>
      </div>

      {projectionVisible && (
        <div data-testid="roas-d3-projection-summary" className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
          <span>30g Tahmini Net Kâr: <strong data-testid="roas-d3-projected-30d-total" className={projPositive ? 'text-[#5CC8FF] font-semibold' : 'text-[#F28B82] font-semibold'}>{formatCurrencyUsd(projection.projected30DayNetProfit, true)}</strong></span>
          <span aria-hidden="true" className="text-white/20">·</span>
          <span>30. Gün Tahmini: <strong className="text-[#F3F1EC] font-medium">{mode === 'profit' ? `${formatCurrencyUsd(projection.day30NetProfit, true)}/gün` : projection.day30Roas !== null ? `${projection.day30Roas.toFixed(2)}x ROAS` : 'N/A'}</strong></span>
          <span aria-hidden="true" className="text-white/20">·</span>
          <span>Eğilim Hızı: <strong className={projection.dailyProfitSlope >= 0 ? 'text-[var(--color-ready)] font-medium' : 'text-[#F26D6D] font-medium'}>{formatCurrencyUsd(projection.dailyProfitSlope, true)}/gün</strong></span>
        </div>
      )}

      {activeReadout && (
        <StudioCard variant="inset" testId="roas-d3-active-readout" className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-[10.5px] tabular-nums">
          {activeReadout.kind === 'actual' ? (
            <>
              <span className="text-[#F3F1EC] font-semibold">{activeReadout.point.shortLabel} ({activeReadout.point.date})</span>
              <div className="flex flex-wrap items-center gap-3 text-[var(--color-ink-muted)]">
                <span>Ads: <strong className="text-[var(--color-accent)] font-medium">{formatCurrencyUsd(activeReadout.point.adSpend)}</strong></span>
                <span>Sales: <strong className="text-[#F3F1EC] font-medium">{formatCurrencyUsd(activeReadout.point.attributedRevenue)}</strong></span>
                <span>ROAS: <strong className="text-[#F3F1EC] font-medium">{activeReadout.point.roas !== null ? `${activeReadout.point.roas.toFixed(2)}x` : 'Org'}</strong></span>
                <span>Net: <strong className={activeReadout.point.isProfitable ? 'text-[var(--color-ready)] font-semibold' : 'text-[#F26D6D] font-semibold'}>{formatCurrencyUsd(activeReadout.point.netProfit, true)}</strong></span>
              </div>
            </>
          ) : (
            <>
              <span className="text-[#5CC8FF] font-semibold">Projeksiyon +{activeReadout.point.dayOffset}g ({activeReadout.point.shortLabel})</span>
              <div className="flex flex-wrap items-center gap-3 text-[var(--color-ink-muted)]">
                <span>Tahmini Net: <strong className={activeReadout.point.isProfitable ? 'text-[#5CC8FF] font-semibold' : 'text-[#F28B82] font-semibold'}>{formatCurrencyUsd(activeReadout.point.projectedNetProfit, true)}</strong></span>
                <span>Aralık: <strong className="text-[#F3F1EC] font-medium">{formatCurrencyUsd(activeReadout.point.lowerNetProfit, true)} .. {formatCurrencyUsd(activeReadout.point.upperNetProfit, true)}</strong></span>
                {activeReadout.point.projectedRoas !== null && <span>ROAS: <strong className="text-[#F3F1EC] font-medium">{activeReadout.point.projectedRoas.toFixed(2)}x</strong></span>}
              </div>
            </>
          )}
        </StudioCard>
      )}

      {points.length === 0 ? (
        <StudioCard variant="inset" impasto={false} className="border-dashed border-white/[0.12] py-6 px-4 text-center space-y-2">
          <p className="text-xs text-[var(--color-ink-secondary)]">Geçmiş günlük reklam verisi bulunmuyor.</p>
          <button type="button" onClick={onOpenAdDataEntry} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#332A21] hover:bg-[#42362A] text-xs font-semibold text-[#F3F1EC] cursor-pointer">
            Ad Data Entry ile Veri Gir
          </button>
        </StudioCard>
      ) : (
        <div className="space-y-2">
          <StudioCard variant="inset" className="px-1 pt-1.5 pb-1">
            <div ref={containerRef} className="w-full">
              <svg
                ref={svgRef}
                data-testid="roas-d3-svg"
                width={chartWidth}
                height={CHART_HEIGHT}
                role="img"
                aria-label={mode === 'profit'
                  ? 'Zaman içindeki günlük net kâr, reklam harcaması, 30 günlük projeksiyon ve Trend Fırsatı dönemleri D3 grafiği'
                  : 'Zaman içindeki günlük ROAS performansı, 30 günlük projeksiyon ve Trend Fırsatı dönemleri D3 grafiği'}
                className="block w-full h-auto select-none"
              />
            </div>
          </StudioCard>

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 px-1 text-[10px] font-mono text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className={`inline-block w-3 h-[2px] rounded-full ${mode === 'profit' ? 'bg-[#3CD09E]' : 'bg-[#E58D45]'}`} />
              {mode === 'profit' ? 'Gerçekleşen Net Kâr' : 'Gerçekleşen ROAS'}
            </span>
            {projectionVisible && (
              <span className="inline-flex items-center gap-1.5 text-[#8AD8FF]">
                <span className="inline-block w-3.5 border-t-2 border-dashed border-[#5CC8FF]" />30g Tahmini Projeksiyon
              </span>
            )}
            {opportunitiesVisible && (
              <span className="inline-flex items-center gap-1.5 text-[#FCE09B]">
                <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#F5B041]/30 border border-[#F5B041]" />Trend Fırsatı (≥%{TREND_OPPORTUNITY_GROWTH_THRESHOLD} hacim)
              </span>
            )}
            {mode === 'profit' ? (
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-[2px] bg-[#E58D45]/45" />Reklam Harcaması</span>
            ) : (
              <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3.5 border-t border-dashed border-[#F26D6D]" />Break-even ROAS</span>
            )}
          </div>

          {opportunities.length > 0 && (
            <StudioCard variant="inset" testId="roas-trend-opportunity-strip" className="border-[#F5B041]/25 px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-[#F5B041] shrink-0" />
                  <span className="text-[11px] font-semibold text-[#FCE09B]">
                    Trend Radarı Bağlantısı · Trend Fırsatı (≥%{TREND_OPPORTUNITY_GROWTH_THRESHOLD} arama hacmi artışı)
                  </span>
                </div>
                {onOpenTrendRadar && (
                  <button type="button" data-testid="roas-open-trend-radar-btn" onClick={onOpenTrendRadar} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[#FCE09B] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                    <Radar className="w-3 h-3 text-[#F5B041]" /><span>Trend Radarını Aç</span>
                  </button>
                )}
              </div>
              <div className="divide-y divide-white/[0.06]">
                {opportunities.map((opp, idx) => {
                  const isFocused = activeOpportunity?.id === opp.id;
                  return (
                    <button
                      key={opp.id}
                      type="button"
                      data-testid={`roas-trend-opportunity-item-${idx}`}
                      aria-pressed={isFocused}
                      onMouseEnter={() => setHoveredOpportunityId(opp.id)}
                      onMouseLeave={() => setHoveredOpportunityId(null)}
                      onClick={() => { if (!showTrendOpportunities) setShowTrendOpportunities(true); setSelectedOpportunityId(opp.id); }}
                      className={`w-full text-left py-1.5 px-2 -mx-1 rounded-lg flex flex-wrap items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isFocused ? 'bg-[#F5B041]/[0.10] text-[#F3F1EC]' : 'hover:bg-white/[0.03] text-[var(--color-ink-secondary)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isFocused ? 'bg-[#F8CA6D]' : 'bg-[#F5B041]/60'}`} />
                        <span className="text-[11.5px] font-medium truncate">{opp.trendTitle}</span>
                      </div>
                      <div className="flex items-center gap-2.5 font-mono text-[10.5px] tabular-nums shrink-0">
                        <span className="font-semibold text-[#FCE09B]">+%{opp.searchVolumeGrowthPercent} hacim</span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span className="text-[var(--color-ink-muted)]">{opp.periodLabel}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </StudioCard>
          )}
        </div>
      )}
    </div>
  );
};
