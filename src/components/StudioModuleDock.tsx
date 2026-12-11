import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Flame,
  LayoutGrid,
  Loader2,
  Search,
} from 'lucide-react';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import {
  buildCenterCategoryDockItems,
  type CenterDockModuleId,
} from '../utils/studioSidebarConfig';
import type { HubWorkspaceTab } from '../utils/studioSystemReducer';
import {
  ImpastoBorderFrame,
  ImpastoOrganicOverlay,
  ImpastoTabBackdrop,
  useImpastoLightTracker,
} from './ImpastoSurface';
import {
  getImpastoTabPreset,
  getImpastoTabSurfaceClass,
} from '../utils/impastoTabStyles';
import {
  resolveDockSlideTransition,
  resolveStudioCardStyle,
  resolveStudioDockButtonStyle,
  resolveStudioDockImpastoLayers,
} from '../utils/studioSurfaceStyles';
import { observeElementResize } from '../utils/safeResizeObserver';

const MODULE_ICONS: Record<
  CenterDockModuleId,
  React.ComponentType<{ className?: string }>
> = {
  platforms: LayoutGrid,
  seo: Search,
  roas: Calculator,
  trends: Flame,
};

interface StudioModuleDockProps {
  onSelectModule?: (tab: HubWorkspaceTab) => void;
}

/**
 * Single unified bottom-center module dock for StudioHubView.
 * Styled with the Nocturne Atelier impasto language (`impasto-soft-frame-medium`,
 * ambient oil-paint tray glaze, pointer-reactive studio sheen, and unified card-grade
 * texture, shadow, and impasto border effects on every module button).
 */
export const StudioModuleDock: React.FC<StudioModuleDockProps> = ({
  onSelectModule,
}) => {
  const { state, activeProject: project, correlation, actions } = useStudioSystem();
  const lightTracker = useImpastoLightTracker<HTMLDivElement>();
  const activeModule = state.workspace.activeModule;

  const [navHistory, setNavHistory] = useState<{
    prev: HubWorkspaceTab | null;
    current: HubWorkspaceTab;
  }>({ prev: null, current: activeModule });

  if (navHistory.current !== activeModule) {
    setNavHistory({ prev: navHistory.current, current: activeModule });
  }

  const slideTransition = resolveDockSlideTransition(
    navHistory.prev,
    navHistory.current
  );

  const dockCardStyle = resolveStudioCardStyle({ variant: 'dock' });
  const dockImpastoLayers = resolveStudioDockImpastoLayers();

  const dockItems = useMemo(
    () =>
      buildCenterCategoryDockItems({
        state,
        activeProject: project,
        correlation,
      }),
    [state, project, correlation]
  );

  const navRef = useRef<HTMLElement | null>(null);
  const [indicatorRect, setIndicatorRect] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;

    const measureActiveTab = () => {
      const activeBtn = navEl.querySelector<HTMLButtonElement>(
        'button[data-active="true"]'
      );
      if (!activeBtn || activeBtn.offsetWidth === 0) {
        setIndicatorRect((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const nextLeft = activeBtn.offsetLeft;
      const nextWidth = activeBtn.offsetWidth;
      setIndicatorRect((prev) =>
        prev.left === nextLeft && prev.width === nextWidth && prev.ready
          ? prev
          : { left: nextLeft, width: nextWidth, ready: true }
      );
    };

    measureActiveTab();
    const rafId = window.requestAnimationFrame(measureActiveTab);
    const stopObserving = observeElementResize(navEl, measureActiveTab);
    return () => {
      window.cancelAnimationFrame(rafId);
      stopObserving();
    };
  }, [activeModule, dockItems]);

  const handleSelect = (module: HubWorkspaceTab) => {
    actions.workspace.setActiveModule(module);
    onSelectModule?.(module);
  };

  const handleDockKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    const count = dockItems.length;
    if (count === 0) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % count;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + count) % count;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = count - 1;
    }

    if (nextIndex === null) return;
    e.preventDefault();
    const targetItem = dockItems[nextIndex];
    if (!targetItem) return;
    handleSelect(targetItem.id);
    const nextButton = document.getElementById(`hub-tab-${targetItem.id}`);
    nextButton?.focus();
  };

  return (
    <div
      data-testid="hub-center-dock"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pt-7 pb-3.5 sm:pb-4 bg-gradient-to-t from-[#0D1017]/95 via-[#0D1017]/55 to-transparent"
    >
      <div
        data-testid="hub-dock-surface"
        data-studio-card="dock"
        data-active-module={activeModule}
        data-active-tab={activeModule}
        data-transition-direction={slideTransition.direction}
        data-impasto-frame="impasto-soft-frame-medium"
        data-impasto-mode="css-texture"
        data-sync-revision={state.correlationMeta.revision}
        data-last-domain={state.correlationMeta.lastSyncedDomain}
        data-sync-score={correlation.crossModuleSyncScorePct}
        onPointerMove={lightTracker.onPointerMove}
        className={`group/dock animate-impasto-dock-enter pointer-events-auto max-w-full transition-shadow duration-300 hover:shadow-[0_28px_62px_-14px_rgba(0,0,0,0.96),inset_0_1px_0_rgba(255,248,238,0.22)] ${dockCardStyle.containerClass}`}
      >
        {/* Pure CSS Impasto Canvas Weave, Palette-Knife Glaze & Raking Studio Sheen */}
        <div
          aria-hidden="true"
          data-testid="hub-dock-impasto-texture"
          className="pointer-events-none select-none absolute inset-0 z-0 rounded-[inherit] overflow-hidden"
        >
          <div
            className={`absolute inset-0 opacity-[0.82] group-hover/dock:opacity-100 transition-opacity duration-300 ${dockImpastoLayers.surfaceGrainClass}`}
          />
          <div
            className={`absolute inset-0 opacity-[0.62] group-hover/dock:opacity-[0.88] transition-opacity duration-300 ${dockImpastoLayers.brushGlazeClass}`}
          />
          <div className="impasto-tab-ridge-highlight absolute inset-0 opacity-[0.72]" />
          <div className="impasto-light-sheen absolute inset-0 opacity-[0.58] group-hover/dock:opacity-[0.92] transition-opacity duration-300" />
          {/* Calibrated Nocturne charcoal veil preserving >7:1 legibility on all dock labels */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#0E121A]/52 via-[#11151E]/68 to-[#0B0E14]/82" />
        </div>

        {/* Directional CSS Impasto Brushstroke Glaze Sweep triggered on module transitions */}
        {slideTransition.dockSweepClass && (
          <div
            key={`sweep-${navHistory.prev ?? 'init'}-${navHistory.current}`}
            aria-hidden="true"
            data-testid="hub-dock-impasto-sweep"
            data-sweep-direction={slideTransition.direction}
            className="pointer-events-none select-none absolute inset-0 z-[5] rounded-[inherit] overflow-hidden"
          >
            <div
              className={`absolute -inset-y-2 inset-x-0 ${dockImpastoLayers.sweepGlazeClass} ${slideTransition.dockSweepClass}`}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[var(--color-accent)]/28 to-transparent" />
            </div>
          </div>
        )}

        {/* Sculpted 3D Impasto Perimeter Relief matching StudioHubView's StudioCard shell (`impasto-soft-frame-medium` via canvas tone) */}
        <ImpastoBorderFrame
          thickness={dockCardStyle.impastoThickness}
          variant={dockCardStyle.impastoVariant}
          tone={dockCardStyle.impastoTone}
          testId="hub-dock-impasto-border"
          className={`z-20 ${dockCardStyle.impastoOpacityClass} group-hover/dock:opacity-100`}
        />

        {/* Pure CSS `impasto-soft-frame-medium` Specular Oil-Paint Perimeter Relief catching studio raking light */}
        <div
          aria-hidden="true"
          data-testid="hub-dock-impasto-ridge"
          className={`pointer-events-none select-none absolute inset-0 z-20 rounded-[inherit] overflow-hidden opacity-[0.58] group-hover/dock:opacity-[0.86] transition-opacity duration-300 ${dockImpastoLayers.frameClass}`}
        >
          <div className="impasto-light-sheen absolute inset-0" />
        </div>

        {/* Delicate top raking-light impasto glaze matching elevated studio surfaces */}
        <ImpastoOrganicOverlay
          placement="corner-bloom"
          testId="hub-dock-impasto-inlay"
          className="z-20 opacity-[0.42] group-hover/dock:opacity-[0.68] transition-opacity duration-300"
        />

        <nav
          ref={navRef}
          role="tablist"
          aria-label="Stüdyo modül dock menüsü"
          data-testid="hub-dock-nav"
          className="impasto-tab-group relative z-10 inline-flex items-center gap-1.5 p-2 max-w-full overflow-x-auto no-scrollbar"
        >
          {/* Gliding CSS Impasto Active Pill Rail — translates smoothly along the dock on tab switches */}
          <span
            aria-hidden="true"
            data-testid="hub-dock-sliding-indicator"
            data-ready={indicatorRect.ready ? 'true' : 'false'}
            style={{
              width: `${indicatorRect.width}px`,
              transform: `translate3d(${indicatorRect.left}px, 0, 0)`,
            }}
            className={`pointer-events-none absolute top-2 bottom-2 left-0 z-[1] rounded-[14px] impasto-css-canvas-grain bg-gradient-to-b from-[var(--color-accent)]/[0.18] via-[var(--color-accent)]/[0.08] to-transparent ring-1 ring-[var(--color-accent)]/38 shadow-[0_0_24px_-4px_rgba(229,141,69,0.46),inset_0_1px_0_rgba(255,248,238,0.18)] transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform ${
              indicatorRect.ready ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {dockItems.map((item, idx) => {
            const Icon = MODULE_ICONS[item.id];
            const preset = getImpastoTabPreset(idx);
            const isError = item.status === 'error';
            const surfaceClass = getImpastoTabSurfaceClass({
              isSelected: item.active,
              isError,
              variant: 'pill',
            });
            const buttonStyle = resolveStudioDockButtonStyle({
              isSelected: item.active,
              isError,
            });

            return (
              <button
                key={item.id}
                id={`hub-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={item.active}
                aria-controls="hub-active-module-stage"
                tabIndex={item.active ? 0 : -1}
                data-active={item.active ? 'true' : 'false'}
                data-domain={item.domain}
                data-status={item.status}
                data-studio-card="interactive"
                title={`${item.description} · ${item.correlationNote}`}
                data-testid={`hub-tab-${item.id}`}
                onClick={() => handleSelect(item.id)}
                onKeyDown={(e) => handleDockKeyDown(e, idx)}
                className={`group relative z-10 inline-flex items-center gap-2 h-10 px-3 sm:px-3.5 rounded-[14px] text-left cursor-pointer whitespace-nowrap shrink-0 border ${surfaceClass} ${buttonStyle.buttonClass}`}
              >
                <ImpastoTabBackdrop
                  deskId={`dock-${item.id}`}
                  maskClass={preset.maskClass}
                  cropClass={preset.cropClass}
                  pigmentHex={preset.pigmentHex}
                  isSelected={item.active}
                  density="compact"
                />

                {/* Soft obsidian readability halo on hover so impasto brushstrokes frame the label without reducing metric contrast */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[2px] z-[5] rounded-[12px] bg-[#0B0E14]/56 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />

                {/* Consistent frosted 3D impasto perimeter relief on EVERY module button matching StudioHubView cards */}
                <ImpastoBorderFrame
                  thickness={buttonStyle.impastoThickness}
                  variant={buttonStyle.impastoVariant}
                  tone={buttonStyle.impastoTone}
                  testId={`hub-tab-impasto-border-${item.id}`}
                  className={`${buttonStyle.impastoOpacityClass} ${
                    item.active ? slideTransition.activeTabSlideClass : ''
                  }`}
                />

                {item.active && (
                  <span
                    key={`accent-${item.id}-${navHistory.prev ?? 'init'}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-3.5 bottom-0.5 z-20 h-[2px] rounded-full ${
                      slideTransition.activeTabSlideClass
                    } ${
                      isError
                        ? 'bg-[#F26D6D] shadow-[0_0_8px_rgba(242,109,109,0.75)]'
                        : 'bg-[var(--color-accent)] shadow-[0_0_8px_rgba(229,141,69,0.75)]'
                    }`}
                  />
                )}

                <span className="relative z-20 inline-flex items-center gap-2 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                  {item.busy ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[var(--color-accent)]" />
                  ) : (
                    <Icon
                      className={`impasto-tab-chroma w-3.5 h-3.5 shrink-0 transition-colors ${
                        isError
                          ? 'text-[#FCA5A5]'
                          : item.active
                          ? 'text-[var(--color-accent)]'
                          : 'text-[var(--color-ink-muted)] group-hover:text-[#F3F1EC]'
                      }`}
                    />
                  )}

                  <span className="font-display text-[13px] font-semibold leading-none">
                    {item.label}
                  </span>

                  {item.metric && (
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums leading-none ${
                        isError
                          ? 'text-[#FCA5A5]'
                          : item.active
                          ? 'text-[#F3F1EC]'
                          : item.tone === 'ready'
                          ? 'text-[#6EE7B7]'
                          : item.tone === 'accent'
                          ? 'text-[#F6B272]'
                          : 'text-[#C8CDD8] group-hover:text-[#F3F1EC]'
                      }`}
                    >
                      {item.metric}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
