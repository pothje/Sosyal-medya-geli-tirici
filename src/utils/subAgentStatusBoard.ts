import type { StudioProject } from './studioEngine';
import { STUDIO_SUBAGENT_CATALOG, type StudioSubAgentId } from './studioSubAgents';
import { STUDIO_WORKSPACE_DESKS, type WorkspaceDeskId, isSceneSubAgentDesk } from './studioSubAgentDesks';

export type SubAgentRuntimeState = 'running' | 'queued' | 'ready' | 'idle' | 'error';

export interface SubAgentErrorTarget {
  sceneId: string;
  agentId: StudioSubAgentId;
  message: string;
}

export interface SubAgentStatusRow {
  deskId: WorkspaceDeskId;
  title: string;
  shortTitle: string;
  roleBadge: string;
  state: SubAgentRuntimeState;
  stateLabel: string;
  progressPercent: number;
  metricLabel: string;
  workloadDetail: string;
  outputExcerpt: string;
  fullOutputExcerpt: string;
  ringHex: string;
}

export interface StatusBoardSummary {
  readyCount: number;
  runningCount: number;
  queuedCount: number;
  idleCount: number;
  errorCount: number;
  totalCount: number;
  overallPercent: number;
}

export interface SubAgentStatusInput {
  project: StudioProject;
  activeSceneId: string;
  sendingChat: boolean;
  runningSeo: boolean;
  runningSubAgent: { sceneId: string; agentId: StudioSubAgentId } | null;
  runningFullPipelineSceneId: string | null;
  chatError?: string | null;
  seoError?: string | null;
  failedSubAgent?: SubAgentErrorTarget | null;
}

const DESK_RING_HEX: Record<WorkspaceDeskId, string> = {
  senarist: '#E58D45', sanat_set: '#3CD09E', kurgu_hareket: '#60A5FA', goruntu_kamera: '#B692F6',
  isik_renk: '#E6B86A', ses_foley: '#F07A8C', master_prompt: '#F3F1EC', etsy_seo: '#4ADE80',
};

function clipExcerpt(text: string, maxLen = 78): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function computeSubAgentStatusRows(input: SubAgentStatusInput): SubAgentStatusRow[] {
  const { project, activeSceneId, sendingChat, runningSeo, runningSubAgent, runningFullPipelineSceneId, chatError = null, seoError = null, failedSubAgent = null } = input;
  const scenes = project.scenes ?? [];
  const totalDurationSec = scenes.reduce((a, s) => a + (s.durationSec || 0), 0);
  const activeIdx = Math.max(0, scenes.findIndex((s) => s.id === activeSceneId));
  const activeScene = scenes[activeIdx] ?? scenes[0] ?? null;
  const activeCode = activeScene ? `S${String(activeIdx + 1).padStart(2, '0')}` : null;
  const runningStepOrder = runningSubAgent && activeScene && runningSubAgent.sceneId === activeScene.id
    ? STUDIO_SUBAGENT_CATALOG.find((a) => a.id === runningSubAgent.agentId)?.step ?? null : null;

  return STUDIO_WORKSPACE_DESKS.map((desk) => {
    const base = { deskId: desk.id, title: desk.title, shortTitle: desk.shortTitle, roleBadge: desk.roleBadge, ringHex: DESK_RING_HEX[desk.id] };
    const mk = (
      state: SubAgentRuntimeState, stateLabel: string, progressPercent: number, metricLabel: string,
      workloadDetail: string, outputExcerpt: string, fullOutputExcerpt = outputExcerpt
    ): SubAgentStatusRow => ({ ...base, state, stateLabel, progressPercent, metricLabel, workloadDetail, outputExcerpt, fullOutputExcerpt });

    if (desk.id === 'senarist') {
      const hasHook = Boolean(project.hook?.trim()), hasConcept = Boolean(project.concept?.trim()), hasScenes = scenes.length > 0;
      const pct = Math.round(([hasHook, hasConcept, hasScenes].filter(Boolean).length / 3) * 100);
      if (sendingChat) return mk('running', 'İşleniyor', 68, 'Senaryo işleniyor', `Aktif işlem · ${scenes.length} sahne güncelleniyor`, 'Kanca ve sahne akışı güncelleniyor...', 'Ana kanca, anlatım konsepti ve sahne akışı Yaratıcı Yönetmen üzerinden güncelleniyor...');
      if (chatError) return mk('error', 'Hata', pct, 'Tekrar dene', 'Senaryo akışında hata oluştu', clipExcerpt(chatError), clipExcerpt(chatError, 190));
      const isReady = hasHook && hasScenes;
      const fullNarr = hasHook ? (project.concept?.trim() ? `${project.hook.trim()} — ${project.concept.trim()}` : project.hook.trim()) : 'Ana kanca ve sahne akışı bekleniyor';
      return mk(
        isReady ? 'ready' : 'idle', isReady ? 'Hazır' : pct > 0 ? 'Kısmi' : 'Bekliyor', pct,
        hasScenes ? `${scenes.length} sahne` : 'Sahne yok',
        hasScenes ? `${scenes.length} sahne · ${totalDurationSec} sn akış` : '0 sahne · Kanca bekleniyor',
        hasHook ? clipExcerpt(project.hook) : 'Ana kanca ve sahne akışı bekleniyor', clipExcerpt(fullNarr, 190)
      );
    }

    if (desk.id === 'etsy_seo') {
      const tagCount = project.etsySeo?.tags?.length ?? 0;
      const pct = Math.min(100, Math.round((tagCount / 13) * 100));
      if (runningSeo) return mk('running', 'İşleniyor', 68, 'Etiket taraması', 'Aktif işlem · 13 Etsy etiketi ve 140 karakter başlık', '140 karakter başlık ve 13 alıcı etiketi üretiliyor...', 'Etsy arama niyeti, 140 karakter başlık ve 13 alıcı odaklı etiket paketi oluşturuluyor...');
      if (seoError) return mk('error', 'Hata', pct, 'SEO hatası', 'Etsy SEO taraması tamamlanamadı', clipExcerpt(seoError), clipExcerpt(seoError, 190));
      const isReady = tagCount > 0;
      const seoText = project.etsySeo?.headlineTip
        ? (project.etsySeo.tags.length > 0 ? `${project.etsySeo.headlineTip} (${project.etsySeo.tags.slice(0, 4).join(', ')})` : project.etsySeo.headlineTip)
        : 'Henüz Etsy başlığı ve etiket paketi üretilmedi';
      return mk(
        isReady ? 'ready' : 'idle', isReady ? 'Hazır' : 'Bekliyor', pct, `${tagCount}/13 etiket`,
        isReady ? `${tagCount}/13 Etsy etiketi hazır` : '0/13 etiket · SEO taraması bekliyor',
        project.etsySeo?.headlineTip ? clipExcerpt(project.etsySeo.headlineTip) : 'Henüz Etsy başlığı ve etiket paketi üretilmedi', clipExcerpt(seoText, 190)
      );
    }

    const agentId = desk.id as StudioSubAgentId;
    const totalScenes = scenes.length;
    const completedScenesCount = scenes.filter((s) => Boolean(s.studioPipeline?.agents?.[agentId])).length;
    const coveragePct = totalScenes > 0 ? Math.round((completedScenesCount / totalScenes) * 100) : 0;
    const activeOutput = activeScene?.studioPipeline?.agents?.[agentId] ?? null;
    const agentStep = STUDIO_SUBAGENT_CATALOG.find((a) => a.id === agentId)?.step ?? 0;
    const isRunningNow = Boolean(activeScene && runningSubAgent?.sceneId === activeScene.id && runningSubAgent?.agentId === agentId);
    const isFailedNow = Boolean(!isRunningNow && activeScene && failedSubAgent?.sceneId === activeScene.id && failedSubAgent?.agentId === agentId);
    const isQueued = Boolean(!isRunningNow && activeScene && runningFullPipelineSceneId === activeScene.id && runningStepOrder !== null && agentStep > runningStepOrder);

    if (isRunningNow) {
      return mk('running', 'İşleniyor', 72, activeCode ? `${activeCode} aktif` : 'Aktif', `Adım ${agentStep}/6 · ${activeCode ?? 'Sahne'} işleniyor`, `${desk.title} ${activeCode ?? ''} teknik kararlarını üretiyor...`.trim(), `${desk.title} ${activeCode ?? 'aktif sahne'} için teknik kilitleri ve prodüksiyon kararlarını üretiyor...`);
    }
    if (isFailedNow && failedSubAgent) {
      return mk('error', 'Hata', coveragePct, activeCode ? `${activeCode} hata` : 'Hata', `Adım ${agentStep}/6 · ${activeCode ?? 'Sahne'} başarısız oldu`, clipExcerpt(failedSubAgent.message), clipExcerpt(failedSubAgent.message, 190));
    }
    if (isQueued) {
      return mk('queued', 'Sırada', 28, `Adım ${agentStep}/6`, `Adım ${agentStep}/6 · ${activeCode ?? 'Sahne'} hattında sırada`, `${activeCode ?? 'Sahne'} 1→6 hattında sırasını bekliyor`, `${desk.title}, ${activeCode ?? 'aktif sahne'} için 1→6 sıralı üretim hattında önceki branşın çıktısını bekliyor.`);
    }
    if (activeOutput) {
      const isMaster = agentId === 'master_prompt' && Boolean(activeScene?.studioPipeline?.masterPack);
      return mk('ready', 'Hazır', 100, isMaster ? '4 prompt' : `${activeOutput.specs.length} kilit`, isMaster ? `4 final prompt · ${completedScenesCount}/${totalScenes} sahne` : `${activeOutput.specs.length} teknik kilit · ${completedScenesCount}/${totalScenes} sahne`, clipExcerpt(activeOutput.summary), clipExcerpt(activeOutput.summary, 190));
    }

    const firstDoneIdx = scenes.findIndex((s) => Boolean(s.studioPipeline?.agents?.[agentId]));
    const idleExcerpt = firstDoneIdx >= 0 && activeCode
      ? `S${String(firstDoneIdx + 1).padStart(2, '0')} hazır · ${activeCode} için çalıştırılmadı`
      : activeCode ? `${activeCode} için direktif bekleniyor` : 'Önce sahne akışı oluşturulmalı';
    return mk('idle', 'Bekliyor', coveragePct, totalScenes > 0 ? `${completedScenesCount}/${totalScenes} sahne` : 'Sahne yok', totalScenes > 0 ? `${completedScenesCount}/${totalScenes} sahne tamam · ${activeCode ?? ''} bekliyor`.trim() : 'Sahne akışı bekleniyor', idleExcerpt);
  });
}

export function computeStatusBoardSummary(rows: SubAgentStatusRow[]): StatusBoardSummary {
  const totalCount = rows.length;
  if (!totalCount) return { readyCount: 0, runningCount: 0, queuedCount: 0, idleCount: 0, errorCount: 0, totalCount: 0, overallPercent: 0 };
  const cnt = (s: SubAgentRuntimeState) => rows.filter((r) => r.state === s).length;
  return {
    readyCount: cnt('ready'), runningCount: cnt('running'), queuedCount: cnt('queued'),
    idleCount: cnt('idle'), errorCount: cnt('error'), totalCount,
    overallPercent: Math.round(rows.reduce((a, r) => a + r.progressPercent, 0) / totalCount),
  };
}

export function isDeskCompletedOnScene(project: StudioProject, sceneId: string, deskId: WorkspaceDeskId): boolean {
  if (deskId === 'senarist') return Boolean(project.hook?.trim() && project.scenes.length > 0);
  if (deskId === 'etsy_seo') return Boolean(project.etsySeo && project.etsySeo.tags.length > 0);
  if (!isSceneSubAgentDesk(deskId)) return false;
  return Boolean((project.scenes.find((s) => s.id === sceneId) ?? project.scenes[0])?.studioPipeline?.agents?.[deskId]);
}
