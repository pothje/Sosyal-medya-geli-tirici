/**
 * Universal Stage-Based Modular Production Suite Architecture.
 *
 * Works for ANY product, brand, or creative campaign (not locked to a single niche).
 * Each Active Project stage operates as an integrated mini-application with its own
 * focused sub-modules while sharing one unified project data model:
 *
 * - Level 1: Active Project Pipeline (`project`)
 *   1. `design`     (01 · Tasarım)          -> Proje Özeti, Platform Planları, Kanca & Senaryo
 *   2. `production` (02 · Prodüksiyon)      -> Colab Video Studio (FLUX 3 Klein + MiniMax H3), Uzman Ekip
 *   3. `post`       (03 · Post-Prodüksiyon) -> Video Röntgeni, Çıktı & Paketleme
 *   4. `publish`    (04 · Yayın & Büyüme)   -> Vitrin & SEO, Bağlı Trendler, Kâr & ROAS
 *
 * - Level 2: Global Studio & System (`store`)
 *   1. `projects` (Projeler)
 *   2. `radar`    (Trend Radarı)
 *   3. `system`   (Sistem & Analiz)
 */

import type { HubWorkspaceTab } from './studioSystemReducer';

export type WorkspacePrimaryScope = 'store' | 'project';

export type StoreSectionId = 'projects' | 'radar' | 'system';

export type ProjectStageId = 'design' | 'production' | 'post' | 'publish';

export type DesignSubAppId = 'overview' | 'platforms' | 'hooks';

export type ProductionSubAppId = 'colab_studio' | 'team';

export type PostSubAppId = 'xray' | 'delivery';

export type PublishSubAppId = 'seo' | 'trends' | 'finance';

export interface WorkspaceRoute {
  scope: WorkspacePrimaryScope;
  storeSection: StoreSectionId;
  projectStage: ProjectStageId;
  designSubApp: DesignSubAppId;
  productionSubApp: ProductionSubAppId;
  postSubApp: PostSubAppId;
  publishSubApp: PublishSubAppId;
}

export interface WorkspaceNavSectionMeta {
  id: StoreSectionId | ProjectStageId;
  scope: WorkspacePrimaryScope;
  stepCode?: string;
  label: string;
  shortLabel: string;
  description: string;
  /** Sub-apps / capabilities owned exclusively by this stage */
  contains: string[];
}

export const STORE_SECTIONS: WorkspaceNavSectionMeta[] = [
  {
    id: 'projects',
    scope: 'store',
    label: 'Projeler',
    shortLabel: 'Projeler',
    description: 'Tüm ürün ve kampanya projeleri, yeni proje başlatma ve yedekleme',
    contains: ['Proje Portföyü', 'Yeni Proje Sihirbazı', 'JSON İçe Aktar'],
  },
  {
    id: 'radar',
    scope: 'store',
    label: 'Trend Radarı',
    shortLabel: 'Trend Radarı',
    description: 'Etsy, Pinterest ve sosyal mecralarda canlı niş ve talep taraması',
    contains: ['Canlı Trend Tarama', 'Niş Fırsat Sinyalleri', 'Trendden Proje Aç'],
  },
  {
    id: 'system',
    scope: 'store',
    label: 'Sistem & Analiz',
    shortLabel: 'Sistem & Analiz',
    description: 'Kural verimliliği, ROAS korelasyonu ve kural test ortamı',
    contains: ['Verimlilik Korelasyonu', 'ROAS Raporu', 'Kural Budama & Sandbox'],
  },
];

export const PROJECT_STAGES: WorkspaceNavSectionMeta[] = [
  {
    id: 'design',
    scope: 'project',
    stepCode: '01',
    label: 'Tasarım',
    shortLabel: 'Tasarım',
    description: 'Ürün/marka kimliği, kanal içerik planları, açılış kancası ve senaryo omurgası',
    contains: ['Proje Özeti', 'Platform Planları', 'Kanca & Senaryo'],
  },
  {
    id: 'production',
    scope: 'project',
    stepCode: '02',
    label: 'Prodüksiyon',
    shortLabel: 'Prodüksiyon',
    description: 'Colab Video Studio (FLUX 3 Klein görsel + MiniMax H3 video üretimi) ve Uzman Ekip',
    contains: ['Colab Video Studio', 'FLUX 3 Klein', 'MiniMax H3', 'Uzman Ekip'],
  },
  {
    id: 'post',
    scope: 'project',
    stepCode: '03',
    label: 'Post-Prodüksiyon',
    shortLabel: 'Post-Prod.',
    description: 'Video Röntgeni kalite teşhisi, sahne bütünlüğü ve yayın paketi dışa aktarımı',
    contains: ['Video Röntgeni', 'Sahne & Medya Kontrolü', 'Paket Dışa Aktar'],
  },
  {
    id: 'publish',
    scope: 'project',
    stepCode: '04',
    label: 'Yayın & Büyüme',
    shortLabel: 'Yayın',
    description: 'Vitrin SEO başlık/etiketleri, bağlı trend sinyalleri ve birim kâr / ROAS yönetimi',
    contains: ['Vitrin & SEO', 'Bağlı Trendler', 'Kâr & ROAS'],
  },
];

export const DEFAULT_WORKSPACE_ROUTE: WorkspaceRoute = {
  scope: 'project',
  storeSection: 'projects',
  projectStage: 'design',
  designSubApp: 'overview',
  productionSubApp: 'colab_studio',
  postSubApp: 'xray',
  publishSubApp: 'seo',
};

export interface WorkspaceBreadcrumb {
  rootLabel: string;
  projectTitle: string | null;
  sectionLabel: string;
  detailLabel: string | null;
}

export function getStoreSectionMeta(id: StoreSectionId): WorkspaceNavSectionMeta {
  return STORE_SECTIONS.find((s) => s.id === id) ?? STORE_SECTIONS[0];
}

export function getProjectStageMeta(id: ProjectStageId): WorkspaceNavSectionMeta {
  return PROJECT_STAGES.find((s) => s.id === id) ?? PROJECT_STAGES[0];
}

export function getActiveSubAppLabel(route: WorkspaceRoute): string | null {
  if (route.scope !== 'project') return null;
  switch (route.projectStage) {
    case 'design':
      return route.designSubApp === 'overview'
        ? 'Operasyon Panosu'
        : route.designSubApp === 'platforms'
          ? 'Platform Planları'
          : 'Kanca & Senaryo';
    case 'production':
      return route.productionSubApp === 'colab_studio' ? 'Colab Video Studio' : 'Uzman Ekip';
    case 'post':
      return route.postSubApp === 'xray' ? 'Video Röntgeni' : 'Çıktı & Paketleme';
    case 'publish':
      return route.publishSubApp === 'seo'
        ? 'Vitrin & SEO'
        : route.publishSubApp === 'trends'
          ? 'Bağlı Trendler'
          : 'Kâr & ROAS';
  }
}

/**
 * Computes the single-line contextual breadcrumb for the top header bar.
 */
export function buildWorkspaceBreadcrumb(params: {
  route: WorkspaceRoute;
  activeProjectTitle: string | null;
  activePlatformLabel: string | null;
}): WorkspaceBreadcrumb {
  const { route, activeProjectTitle, activePlatformLabel } = params;

  if (route.scope === 'store') {
    const meta = getStoreSectionMeta(route.storeSection);
    return {
      rootLabel: 'Stüdyo',
      projectTitle: null,
      sectionLabel: meta.label,
      detailLabel: null,
    };
  }

  const meta = getProjectStageMeta(route.projectStage);
  return {
    rootLabel: 'Projeler',
    projectTitle: activeProjectTitle?.trim() || 'Aktif Proje',
    sectionLabel: `${meta.stepCode ? `${meta.stepCode} · ` : ''}${meta.label}`,
    detailLabel: activePlatformLabel?.trim() || getActiveSubAppLabel(route),
  };
}

/**
 * Maps legacy reducer module identifiers (`platforms | seo | roas | trends | desks`)
 * cleanly into the 4-stage Production Pipeline route.
 */
export function mapLegacyModuleToProjectRoute(
  module: HubWorkspaceTab
): Pick<WorkspaceRoute, 'scope' | 'projectStage' | 'designSubApp' | 'productionSubApp' | 'postSubApp' | 'publishSubApp'> {
  switch (module) {
    case 'seo':
      return {
        scope: 'project',
        projectStage: 'publish',
        designSubApp: 'overview',
        productionSubApp: 'colab_studio',
        postSubApp: 'xray',
        publishSubApp: 'seo',
      };
    case 'trends':
      return {
        scope: 'project',
        projectStage: 'publish',
        designSubApp: 'overview',
        productionSubApp: 'colab_studio',
        postSubApp: 'xray',
        publishSubApp: 'trends',
      };
    case 'roas':
      return {
        scope: 'project',
        projectStage: 'publish',
        designSubApp: 'overview',
        productionSubApp: 'colab_studio',
        postSubApp: 'xray',
        publishSubApp: 'finance',
      };
    case 'desks':
      return {
        scope: 'project',
        projectStage: 'production',
        designSubApp: 'overview',
        productionSubApp: 'team',
        postSubApp: 'xray',
        publishSubApp: 'seo',
      };
    case 'platforms':
    default:
      return {
        scope: 'project',
        projectStage: 'design',
        designSubApp: 'platforms',
        productionSubApp: 'colab_studio',
        postSubApp: 'xray',
        publishSubApp: 'seo',
      };
  }
}

/**
 * Maps a production stage back to the underlying store domain tab
 * so cross-module correlation and reducer synchronization remain intact.
 */
export function mapProjectStageToLegacyModule(
  stage: ProjectStageId,
  publishSubApp: PublishSubAppId = 'seo',
  productionSubApp: ProductionSubAppId = 'colab_studio'
): HubWorkspaceTab {
  switch (stage) {
    case 'publish':
      if (publishSubApp === 'trends') return 'trends';
      if (publishSubApp === 'finance') return 'roas';
      return 'seo';
    case 'production':
      return productionSubApp === 'team' ? 'desks' : 'platforms';
    case 'post':
    case 'design':
    default:
      return 'platforms';
  }
}

/**
 * Resolves the route transition when switching projects:
 * entering from Store scope lands on Stage 01 (Tasarım -> Proje Özeti);
 * switching while inside a Project preserves the user's current pipeline stage.
 */
export function resolveProjectSwitchRoute(current: WorkspaceRoute): WorkspaceRoute {
  if (current.scope === 'store') {
    return {
      ...current,
      scope: 'project',
      projectStage: 'design',
      designSubApp: 'overview',
    };
  }
  return current;
}
