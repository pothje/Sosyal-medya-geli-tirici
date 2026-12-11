import type { StudioProject } from './studioEngine';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import type {
  HubWorkspaceTab,
  StudioSystemDomain,
  StudioSystemState,
} from './studioSystemReducer';
import {
  buildCenterCategoryDockItems,
  buildRightInspectorModeItems,
} from './studioSidebarConfig';

export type HubDockModuleId =
  | 'platforms'
  | 'seo'
  | 'roas'
  | 'trends'
  | 'desks'
  | 'director';

export const HUB_NAVBAR_DOCK_ORDER: readonly HubDockModuleId[] = [
  'platforms',
  'seo',
  'roas',
  'trends',
  'desks',
  'director',
] as const;

export interface HubNavBarDockItem {
  id: HubDockModuleId;
  domain: StudioSystemDomain;
  label: string;
  panelTitle: string;
  shortHint: string;
  metric: string | null;
  busy: boolean;
  status: 'busy' | 'error' | 'ready' | 'idle';
  tone: 'default' | 'ready' | 'accent';
}

export interface HubDockRevealState {
  hoveredModule: HubDockModuleId | null;
  pinnedModule: HubDockModuleId | null;
}

export type HubDockRevealEvent =
  | { type: 'hover_enter'; moduleId: HubDockModuleId }
  | { type: 'hover_leave' }
  | { type: 'toggle_pin'; moduleId: HubDockModuleId }
  | { type: 'pin'; moduleId: HubDockModuleId }
  | { type: 'close' };

export interface ResolvedDockRevealView {
  visibleModule: HubDockModuleId | null;
  isVisible: boolean;
  isPinned: boolean;
  source: 'hover' | 'pinned' | 'none';
}

export interface DockRevealFrameSpec {
  frameClass: string;
  fadeInClass: string;
  surfaceGrainClass: string;
  brushGlazeClass: string;
}

export const INITIAL_HUB_DOCK_REVEAL_STATE: HubDockRevealState = {
  hoveredModule: null,
  pinnedModule: null,
};

/**
 * Pure state machine for the iconic NavBar Dock hover-reveal & click-pin panel.
 * Hovering any dock icon reveals that module softly; clicking pins it open for
 * sustained editing; clicking the same pinned icon again or closing returns
 * immediately to the calm, uncluttered product showcase.
 */
export function reduceHubDockReveal(
  state: HubDockRevealState,
  event: HubDockRevealEvent
): HubDockRevealState {
  switch (event.type) {
    case 'hover_enter':
      if (state.hoveredModule === event.moduleId) return state;
      return { ...state, hoveredModule: event.moduleId };

    case 'hover_leave':
      if (state.hoveredModule === null) return state;
      return { ...state, hoveredModule: null };

    case 'toggle_pin':
      if (state.pinnedModule === event.moduleId) {
        return { hoveredModule: null, pinnedModule: null };
      }
      return { hoveredModule: null, pinnedModule: event.moduleId };

    case 'pin':
      if (state.pinnedModule === event.moduleId && state.hoveredModule === null) {
        return state;
      }
      return { hoveredModule: null, pinnedModule: event.moduleId };

    case 'close':
      if (state.hoveredModule === null && state.pinnedModule === null) {
        return state;
      }
      return { hoveredModule: null, pinnedModule: null };
  }
}

export function resolveRevealedDockModule(
  state: HubDockRevealState
): ResolvedDockRevealView {
  if (state.hoveredModule) {
    return {
      visibleModule: state.hoveredModule,
      isVisible: true,
      isPinned: state.pinnedModule === state.hoveredModule,
      source: 'hover',
    };
  }
  if (state.pinnedModule) {
    return {
      visibleModule: state.pinnedModule,
      isVisible: true,
      isPinned: true,
      source: 'pinned',
    };
  }
  return {
    visibleModule: null,
    isVisible: false,
    isPinned: false,
    source: 'none',
  };
}

export function isWorkspaceTabModule(
  moduleId: HubDockModuleId
): moduleId is Exclude<HubDockModuleId, 'director'> {
  return moduleId !== 'director';
}

/**
 * Returns the exact CSS classes powering the revealed module panel's
 * `impasto-soft-frame-medium` perimeter texture and slow fade-in entrance.
 */
export function resolveDockRevealFrameClasses(): DockRevealFrameSpec {
  return {
    frameClass:
      'impasto-soft-frame-medium impasto-css-frame-pigment impasto-blend-screen',
    fadeInClass: 'animate-impasto-reveal-fade-in',
    surfaceGrainClass: 'impasto-css-canvas-grain',
    brushGlazeClass: 'impasto-css-brush-glaze impasto-blend-screen',
  };
}

/**
 * Unifies all 6 StudioHubView modules (İçerik, SEO, ROAS, Trend, Uzman Ekip,
 * Yaratıcı Yönetmen) into a single iconic, compact NavBar Dock model.
 */
export function buildHubNavBarDockItems(params: {
  state: StudioSystemState;
  activeProject: StudioProject | null;
  correlation: StudioSystemCorrelationSnapshot;
}): HubNavBarDockItem[] {
  const { state, activeProject, correlation } = params;
  const centerItems = buildCenterCategoryDockItems({
    state,
    activeProject,
    correlation,
  });
  const inspectorItems = buildRightInspectorModeItems({
    state,
    activeProject,
    correlation,
  });

  const panelTitleMap: Record<HubDockModuleId, string> = {
    platforms: 'Platformlar',
    seo: 'Etsy SEO',
    roas: 'Kâr & ROAS',
    trends: 'Trend İpuçları',
    desks: 'Uzman Ekip',
    director: 'Yaratıcı Yönetmen',
  };

  const hintMap: Record<HubDockModuleId, string> = {
    platforms: 'Çekim planları',
    seo: 'Başlık ve 13 etiket',
    roas: 'Marj ve reklam getirisi',
    trends: 'Bağlı sinyaller',
    desks: '8 uzman atölyesi',
    director: 'Canlı sohbet ve düzenleme',
  };

  const coreMapped: HubNavBarDockItem[] = centerItems.map((item) => ({
    id: item.id,
    domain: item.domain,
    label: item.label,
    panelTitle: panelTitleMap[item.id],
    shortHint: hintMap[item.id],
    metric: item.metric,
    busy: item.busy,
    status: item.status,
    tone: item.tone,
  }));

  const desksMeta = inspectorItems.find((m) => m.id === 'desks');
  const directorMeta = inspectorItems.find((m) => m.id === 'director');

  const desksItem: HubNavBarDockItem = {
    id: 'desks',
    domain: 'studio',
    label: 'Uzman',
    panelTitle: panelTitleMap.desks,
    shortHint: hintMap.desks,
    metric: desksMeta?.metric ?? `${correlation.readyDesksCount}/${correlation.totalDesksCount}`,
    busy: Boolean(desksMeta?.busy),
    status: desksMeta?.busy
      ? 'busy'
      : state.studio.subAgentError
      ? 'error'
      : correlation.readyDesksCount > 0
      ? 'ready'
      : 'idle',
    tone: correlation.readyDesksCount > 0 ? 'ready' : 'default',
  };

  const directorItem: HubNavBarDockItem = {
    id: 'director',
    domain: 'studio',
    label: 'Yönetmen',
    panelTitle: panelTitleMap.director,
    shortHint: hintMap.director,
    metric: directorMeta?.metric ?? 'Hazır',
    busy: Boolean(directorMeta?.busy),
    status: directorMeta?.busy
      ? 'busy'
      : state.studio.chatError
      ? 'error'
      : (activeProject?.messages?.length ?? 0) > 0
      ? 'ready'
      : 'idle',
    tone: 'accent',
  };

  return [...coreMapped, desksItem, directorItem];
}
