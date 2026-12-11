import type { StudioProject } from './studioEngine';
import type { ColabCameraMotion, ColabStudioAsset } from './colabStudio';
import type { PlatformId } from './productionBible';
import type { WorkflowStageId } from './studioWorkflowEngine';

/**
 * Multi-purpose studio discovery kind — honors user requirement that winning A/B findings
 * can be anything reusable: a rule, a craft technique, an opening hook line,
 * a new experimental hypothesis, or a visual/engine setting preset.
 */
export type StudioFindingKind =
  | 'rule'
  | 'technique'
  | 'hook'
  | 'experiment'
  | 'setting';

export type StudioFindingOrigin =
  | 'ab_winner'
  | 'manual'
  | 'playbook'
  | 'project_learned';

export type StudioFindingStatus = 'active' | 'pruned';

export interface StudioFinding {
  id: string;
  kind: StudioFindingKind;
  stage: WorkflowStageId;
  title: string;
  content: string;
  themeContext: string;
  origin: StudioFindingOrigin;
  status: StudioFindingStatus;
  score: number; // 0-100
  uses: number;
  wins: number;
  prunedReason?: string;
  linkedExperimentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AbVariantSpec {
  label: string;
  theme: string;
  promptOrAngle: string;
  settingsNote: string;
}

export interface AbVariantEvaluation {
  generatedSample: string;
  openingHook: string;
  visualDirection: string;
  overallScore: number;
  hookScore: number;
  fidelityScore: number;
  clarityScore: number;
  strengths: string[];
  risks: string[];
}

export interface AbExperimentRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  stage: WorkflowStageId;
  focusLabel: string;
  variantA: AbVariantSpec;
  variantB: AbVariantSpec;
  resultA: AbVariantEvaluation;
  resultB: AbVariantEvaluation;
  recommendedWinner: 'A' | 'B';
  comparisonSummary: string;
  selectedWinner: 'A' | 'B' | null;
  promotedFindingId: string | null;
  promotedKind: StudioFindingKind | null;
  createdAt: string;
}

export type PlaybookSourceKind =
  | 'curated_recipe'
  | 'user_project'
  | 'platform_preset';

export interface ProvenPlaybookStagePack {
  stage: WorkflowStageId;
  kind: StudioFindingKind;
  title: string;
  content: string;
}

export interface ProvenPlaybook {
  id: string;
  source: PlaybookSourceKind;
  name: string;
  tagline: string;
  targetPlatform?: PlatformId | 'multi';
  hookTemplate: string;
  visualMood: string;
  colabDefaults: {
    aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
    cameraMotion: ColabCameraMotion;
    steps: number;
  };
  stagePacks: ProvenPlaybookStagePack[];
  provenMetricLabel: string;
  sourceProjectId?: string;
  createdAt: string;
}

export interface ExperimentLabState {
  version: number;
  findings: StudioFinding[];
  experiments: AbExperimentRecord[];
  playbooks: ProvenPlaybook[];
  activePlaybookByProject: Record<string, string>;
  updatedAt: string;
}

export const FINDING_KIND_META: Record<
  StudioFindingKind,
  { label: string; shortLabel: string; placeholder: string }
> = {
  technique: {
    label: 'Yöntem / Teknik',
    shortLabel: 'Teknik',
    placeholder: 'Örn: 45° yandan sıcak pencere ışığıyla ahşap damarını makro öne çıkar',
  },
  hook: {
    label: 'Açılış Cümlesi / Kanca',
    shortLabel: 'Kanca',
    placeholder: 'Örn: 5 mm lazer kesim ahşap tıkırtısını ilk 1.5 saniyede duy',
  },
  rule: {
    label: 'Üretim Kuralı',
    shortLabel: 'Kural',
    placeholder: 'Örn: Ürün dokusunu koru, yapay plastik parlaklık ekleme',
  },
  experiment: {
    label: 'Yeni Deneme / Hipotez',
    shortLabel: 'Deneme',
    placeholder: 'Örn: Hediye kutusu açılışında sessiz 1 saniyelik es verip sonra ASMR gir',
  },
  setting: {
    label: 'Tema & Ayar Reçetesi',
    shortLabel: 'Ayar',
    placeholder: 'Örn: MiniMax H3 · 24fps · subtle_dolly_in · 3200K sıcak atölye tonu',
  },
};

export const PLAYBOOK_SOURCE_LABELS: Record<PlaybookSourceKind, string> = {
  curated_recipe: 'Hazır Stüdyo Reçeteleri',
  user_project: 'Benim Kanıtlanmış Projelerim',
  platform_preset: 'Platform Skill Paketleri',
};

export const STAGE_LABELS_TR: Record<WorkflowStageId, string> = {
  research: 'Araştırma',
  planning: 'Planlama',
  production: 'Prodüksiyon',
  colab: 'Colab Studio',
  post: 'Post-Prodüksiyon',
};

export const BUILTIN_PROVEN_PLAYBOOKS: ProvenPlaybook[] = [
  {
    id: 'pb-curated-asmr-craft',
    source: 'curated_recipe',
    name: 'El Yapımı Atölye & ASMR Lansman',
    tagline: 'Ahşap, seramik ve dokunsal tasarım ürünlerinde ilk 2 saniyede el-malzeme temasıyla yüksek izlenme.',
    targetPlatform: 'multi',
    hookTemplate: 'Bu 5 mm gerçek ahşap tıkırtısını dinle — her parça tek tek elde zımparalandı.',
    visualMood: 'Sıcak 3400K yan pencere ışığı, doğal keten ve ceviz tezgah, sığ alan derinliği',
    colabDefaults: { aspectRatio: '9:16', cameraMotion: 'subtle_dolly_in', steps: 22 },
    provenMetricLabel: 'Ort. 3.8x ROAS · %64 3sn tutunma',
    createdAt: '2026-12-01T10:00:00.000Z',
    stagePacks: [
      {
        stage: 'research',
        kind: 'technique',
        title: 'Hediye & Malzeme Arama Niyeti Çifti',
        content: 'Etsy ilk 40 karakterde mutlaka somut malzeme + hediye alıcısı ikilisini geçir (örn. Wooden Botanical Puzzle Gift).',
      },
      {
        stage: 'planning',
        kind: 'hook',
        title: 'Sessizlik + İlk Temas Kancası',
        content: 'Müziksiz 0.8 sn doğal ahşap yerleşme sesiyle başla, hemen ardından tek cümle merak kancası ver.',
      },
      {
        stage: 'production',
        kind: 'technique',
        title: '85mm Makro Sürgü & 2 Obje Kuralı',
        content: 'Ürünü gölgede bırakacak kalabalık sahne kurma; kadrajda en fazla 2 destekleyici doğal obje kullan.',
      },
      {
        stage: 'colab',
        kind: 'setting',
        title: 'FLUX İlk Kare + MiniMax Yavaş Yaklaşma',
        content: 'FLUX 3 Klein ile 22 adımda keskin doku ilk karesi al, ardından MiniMax H3 ile macro_push hareketi uygula.',
      },
      {
        stage: 'post',
        kind: 'rule',
        title: 'Doğal Foley Önceliği',
        content: 'Arka plan müziğini -18dB altında tut; ürün temas sesi net duyulsun.',
      },
    ],
  },
  {
    id: 'pb-curated-gift-conversion',
    source: 'curated_recipe',
    name: 'Hediye Sezonu Yüksek Dönüşüm',
    tagline: 'Kutu açılışı, duygu bağı ve net teklifle Etsy + Meta Ads satış dönüşümünü hızlandıran akış.',
    targetPlatform: 'etsy',
    hookTemplate: 'Sıradan hediyeleri unut — kutuyu açtığı an yüzündeki ifadeyi izle.',
    visualMood: 'Yumuşak altın saat gün ışığı, kraft hediye kutusu, sıcak kurdele ve el yazısı kart',
    colabDefaults: { aspectRatio: '9:16', cameraMotion: 'subtle_dolly_in', steps: 20 },
    provenMetricLabel: 'Ort. 4.2x ROAS · Yüksek sepet oranı',
    createdAt: '2026-12-01T10:05:00.000Z',
    stagePacks: [
      {
        stage: 'research',
        kind: 'rule',
        title: 'Sezonluk Uzun Kuyruk Etiketler',
        content: '13 Etsy etiketinin en az 5 tanesini hediye vesilesine (anniversary, housewarming, mindful gift) ayır.',
      },
      {
        stage: 'planning',
        kind: 'hook',
        title: 'Problem → Sürpriz Kutu Açılışı',
        content: 'İlk 2 saniyede "Ne hediye alacağım?" stresine değin, 3. saniyede ürünün açılışını göster.',
      },
      {
        stage: 'production',
        kind: 'technique',
        title: 'Üstten 60° Kutu Açılış Açısı',
        content: 'Ellerin doğal hareketini gösteren sabit tepe-açılı çekimle ürün ölçeğini net hissettir.',
      },
      {
        stage: 'colab',
        kind: 'setting',
        title: 'Sıcak Kutu Açılış Dolly Ayarı',
        content: 'subtle_dolly_in + 24fps ile kutu dokusu bozulmadan yumuşak sinematik yaklaşım üret.',
      },
      {
        stage: 'post',
        kind: 'hook',
        title: 'Kapanışta Kısıtlı Üretim Çağrısı',
        content: 'Son 2 saniyede el yapımı sınırlı stok bilgisini sade alt yazı ile ver.',
      },
    ],
  },
  {
    id: 'pb-platform-reels-tiktok',
    source: 'platform_preset',
    name: 'Reels & TikTok 9:16 Dikey Hız Paketi',
    tagline: 'İlk 1.5 saniyede hareket, 3 saniyede bir kadraj değişimi ve yüksek kaydetme oranı odaklı dikey kurgu.',
    targetPlatform: 'instagram',
    hookTemplate: 'İlk 3 saniyede fark edilen detay: bu parçayı ters çevirince ortaya çıkan gizli form.',
    visualMood: 'Kontrastlı stüdyo kenar ışığı, temiz koyu veya taş zemin, üst/alt güvenli metin boşluğu',
    colabDefaults: { aspectRatio: '9:16', cameraMotion: 'slow_orbit', steps: 18 },
    provenMetricLabel: 'Dikey 9:16 · Hızlı tempo',
    createdAt: '2026-12-01T10:10:00.000Z',
    stagePacks: [
      {
        stage: 'planning',
        kind: 'technique',
        title: '9:16 Güvenli Yazı Alanı Kuralı',
        content: 'Üst %15 ve alt %22 alanı arayüz simgeleri için boş bırak, ürünü orta %60 odak bölgesinde tut.',
      },
      {
        stage: 'production',
        kind: 'technique',
        title: '2.5 Saniye Ritim Kesmesi',
        content: 'Her sahneyi 2.5–4 sn arası tut; izleyici sıkılmadan yeni kamera açısına geç.',
      },
      {
        stage: 'colab',
        kind: 'setting',
        title: 'Dikey Orbit Vurgusu',
        content: '9:16 kadrajda orbit_arc hareketiyle ürünün derinliğini ve katmanlarını tek klipte göster.',
      },
    ],
  },
  {
    id: 'pb-platform-etsy-vitrin',
    source: 'platform_preset',
    name: 'Etsy Vitrin & Sessiz Döngü Paketi',
    tagline: 'Etsy ürün sayfasındaki 15 saniyelik sessiz video ve dönüşüm odaklı listeleme metni standartları.',
    targetPlatform: 'etsy',
    hookTemplate: 'Sessizde bile dokuyu anlatan 15 saniyelik kesintisiz ürün vitrini.',
    visualMood: 'Doğal gün ışığı, gerçek renk doğruluğu, sıfır abartılı filtre',
    colabDefaults: { aspectRatio: '4:5', cameraMotion: 'macro_pan_right', steps: 24 },
    provenMetricLabel: 'Etsy 15sn sessiz loop uyumlu',
    createdAt: '2026-12-01T10:15:00.000Z',
    stagePacks: [
      {
        stage: 'research',
        kind: 'rule',
        title: 'Tekrar Etmeyen 13 Semantik Etiket',
        content: 'Aynı kök kelimeyi 13 etikette gereksiz tekrarlama; eş anlamlı kullanım senaryolarına yay.',
      },
      {
        stage: 'production',
        kind: 'technique',
        title: 'Sessiz İzleme Netliği',
        content: 'Etsy videoları sessiz oynar; ürün kalınlığını, eldeki boyutunu ve parça detayını sadece görüntüyle anlat.',
      },
      {
        stage: 'post',
        kind: 'rule',
        title: 'İlk 160 Karakterde Değer Özeti',
        content: 'Açıklamanın ilk iki cümlesinde boyut, malzeme ve hediye kutusu bilgisini doğrudan yaz.',
      },
    ],
  },
];

export function createInitialExperimentLabState(
  nowIso: string = new Date().toISOString()
): ExperimentLabState {
  const seedFindings: StudioFinding[] = [
    {
      id: 'fnd-seed-hook-1',
      kind: 'hook',
      stage: 'planning',
      title: 'İlk 1.5 sn Doğal Malzeme Tıkırtısı + Merak Sorusu',
      content: 'Müzik başlamadan önce ahşap parçanın yerine oturma sesiyle aç, ardından "Bu 5 mm detayı fark ettin mi?" cümlesini ekle.',
      themeContext: 'Ahşap puzzle & el yapımı tasarım ürünleri',
      origin: 'playbook',
      status: 'active',
      score: 91,
      uses: 4,
      wins: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'fnd-seed-tech-1',
      kind: 'technique',
      stage: 'production',
      title: '45° Yandan Sıcak Atölye Işığı ile Doku Kabartma',
      content: 'Tepe ışığı yerine 45° yandan 3400K yumuşak ana ışık kullanarak ahşap damarlarını ve lazer kesim kenarlarını görünür kıl.',
      themeContext: 'Makro ürün çekimi & ilk kare tasarımı',
      origin: 'playbook',
      status: 'active',
      score: 89,
      uses: 5,
      wins: 4,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'fnd-seed-setting-1',
      kind: 'setting',
      stage: 'colab',
      title: 'FLUX 22 Adım → MiniMax H3 Macro Push Zinciri',
      content: 'Önce FLUX 3 Klein (steps: 22, guidance: 3.5) ile doku kilidi al, ardından MiniMax H3 (24fps, macro_push) ile deformasyonsuz hareket üret.',
      themeContext: 'Colab Studio I2V ürün videoları',
      origin: 'playbook',
      status: 'active',
      score: 88,
      uses: 3,
      wins: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'fnd-seed-exp-1',
      kind: 'experiment',
      stage: 'research',
      title: 'Hediye Alıcısı Odaklı Etsy Başlık Hipotezi',
      content: 'Başlığın ilk 40 karakterinde ürün adından hemen sonra "Gift for Nature Lovers" ifadesini koymanın tıklama oranına etkisini test et.',
      themeContext: 'Etsy Q4 & yıl boyu hediye aramaları',
      origin: 'manual',
      status: 'active',
      score: 82,
      uses: 1,
      wins: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    version: 1,
    findings: seedFindings,
    experiments: [],
    playbooks: [...BUILTIN_PROVEN_PLAYBOOKS],
    activePlaybookByProject: {},
    updatedAt: nowIso,
  };
}

const VALID_STAGES = new Set<string>(['research', 'planning', 'production', 'colab', 'post']);
const VALID_KINDS = new Set<string>(['rule', 'technique', 'hook', 'experiment', 'setting']);

export function sanitizeExperimentLabState(raw: unknown): ExperimentLabState {
  const fallback = createInitialExperimentLabState();
  if (!raw || typeof raw !== 'object') return fallback;
  const rec = raw as Record<string, unknown>;

  const findings: StudioFinding[] = Array.isArray(rec.findings)
    ? (rec.findings as unknown[])
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .map((f) => {
          const kind = VALID_KINDS.has(String(f.kind))
            ? (String(f.kind) as StudioFindingKind)
            : 'technique';
          const stage = VALID_STAGES.has(String(f.stage))
            ? (String(f.stage) as WorkflowStageId)
            : 'production';
          return {
            id: String(f.id ?? '').trim().slice(0, 64),
            kind,
            stage,
            title: String(f.title ?? '').trim().slice(0, 120),
            content: String(f.content ?? '').trim().slice(0, 320),
            themeContext: String(f.themeContext ?? '').trim().slice(0, 140),
            origin:
              f.origin === 'ab_winner' ||
              f.origin === 'playbook' ||
              f.origin === 'project_learned'
                ? f.origin
                : 'manual',
            status: f.status === 'pruned' ? 'pruned' : 'active',
            score: Math.max(0, Math.min(100, Math.round(Number(f.score ?? 80) || 80))),
            uses: Math.max(0, Math.round(Number(f.uses ?? 0) || 0)),
            wins: Math.max(0, Math.round(Number(f.wins ?? 0) || 0)),
            prunedReason:
              typeof f.prunedReason === 'string' ? f.prunedReason.slice(0, 140) : undefined,
            linkedExperimentId:
              typeof f.linkedExperimentId === 'string'
                ? f.linkedExperimentId.slice(0, 64)
                : undefined,
            createdAt: typeof f.createdAt === 'string' ? f.createdAt : fallback.updatedAt,
            updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : fallback.updatedAt,
          } satisfies StudioFinding;
        })
        .filter((f) => f.id && f.title && f.content)
    : fallback.findings;

  const experiments: AbExperimentRecord[] = Array.isArray(rec.experiments)
    ? (rec.experiments as AbExperimentRecord[]).slice(0, 24)
    : [];

  // Always preserve built-in playbooks + merge user-created playbooks
  const rawPlaybooks = Array.isArray(rec.playbooks)
    ? (rec.playbooks as ProvenPlaybook[])
    : [];
  const builtinIds = new Set(BUILTIN_PROVEN_PLAYBOOKS.map((p) => p.id));
  const userPlaybooks = rawPlaybooks.filter(
    (p) => p && typeof p.id === 'string' && !builtinIds.has(p.id) && p.name
  );
  const playbooks = [...BUILTIN_PROVEN_PLAYBOOKS, ...userPlaybooks];

  const activePlaybookByProject: Record<string, string> = {};
  if (rec.activePlaybookByProject && typeof rec.activePlaybookByProject === 'object') {
    for (const [k, v] of Object.entries(rec.activePlaybookByProject as Record<string, unknown>)) {
      if (typeof v === 'string' && playbooks.some((p) => p.id === v)) {
        activePlaybookByProject[k] = v;
      }
    }
  }

  return {
    version: 1,
    findings: findings.length > 0 ? findings : fallback.findings,
    experiments,
    playbooks,
    activePlaybookByProject,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : fallback.updatedAt,
  };
}

export function addStudioFinding(
  state: ExperimentLabState,
  input: {
    kind: StudioFindingKind;
    stage: WorkflowStageId;
    title: string;
    content: string;
    themeContext?: string;
    origin?: StudioFindingOrigin;
    score?: number;
    linkedExperimentId?: string;
  },
  nowIso: string = new Date().toISOString()
): { nextState: ExperimentLabState; finding: StudioFinding } {
  const finding: StudioFinding = {
    id: `fnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: input.kind,
    stage: input.stage,
    title: input.title.trim().slice(0, 120),
    content: input.content.trim().slice(0, 320),
    themeContext: (input.themeContext ?? '').trim().slice(0, 140),
    origin: input.origin ?? 'manual',
    status: 'active',
    score: Math.max(0, Math.min(100, Math.round(input.score ?? 86))),
    uses: 1,
    wins: input.origin === 'ab_winner' ? 1 : 0,
    linkedExperimentId: input.linkedExperimentId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    finding,
    nextState: {
      ...state,
      findings: [finding, ...state.findings],
      updatedAt: nowIso,
    },
  };
}

export function promoteAbExperimentWinner(
  state: ExperimentLabState,
  params: {
    experimentId: string;
    winner: 'A' | 'B';
    kind: StudioFindingKind;
    customTitle?: string;
    customContent?: string;
  },
  nowIso: string = new Date().toISOString()
): { nextState: ExperimentLabState; promotedFinding: StudioFinding | null } {
  const exp = state.experiments.find((e) => e.id === params.experimentId);
  if (!exp) return { nextState: state, promotedFinding: null };

  const spec = params.winner === 'A' ? exp.variantA : exp.variantB;
  const evalRes = params.winner === 'A' ? exp.resultA : exp.resultB;

  const title =
    params.customTitle?.trim() ||
    `${spec.label} (${spec.theme || exp.focusLabel})`.slice(0, 110);
  const content =
    params.customContent?.trim() ||
    (params.kind === 'hook'
      ? evalRes.openingHook || evalRes.generatedSample
      : params.kind === 'setting'
      ? `${spec.settingsNote || evalRes.visualDirection} — ${evalRes.generatedSample}`.slice(0, 300)
      : `${spec.promptOrAngle} → ${evalRes.generatedSample}`.slice(0, 300));

  const { nextState: withFinding, finding } = addStudioFinding(
    state,
    {
      kind: params.kind,
      stage: exp.stage,
      title,
      content,
      themeContext: `${exp.projectTitle} · ${spec.theme || exp.focusLabel}`,
      origin: 'ab_winner',
      score: evalRes.overallScore,
      linkedExperimentId: exp.id,
    },
    nowIso
  );

  const nextExperiments = withFinding.experiments.map((e) =>
    e.id === exp.id
      ? {
          ...e,
          selectedWinner: params.winner,
          promotedFindingId: finding.id,
          promotedKind: params.kind,
        }
      : e
  );

  return {
    promotedFinding: finding,
    nextState: {
      ...withFinding,
      experiments: nextExperiments,
      updatedAt: nowIso,
    },
  };
}

export function toggleFindingPruneStatus(
  state: ExperimentLabState,
  findingId: string,
  reason = 'Deney Lab budama kararı ile arşive alındı',
  nowIso: string = new Date().toISOString()
): ExperimentLabState {
  return {
    ...state,
    findings: state.findings.map((f) =>
      f.id === findingId
        ? f.status === 'active'
          ? { ...f, status: 'pruned', prunedReason: reason, updatedAt: nowIso }
          : { ...f, status: 'active', prunedReason: undefined, updatedAt: nowIso }
        : f
    ),
    updatedAt: nowIso,
  };
}

export function extractPlaybookFromProject(params: {
  project: StudioProject;
  colabAssets: ColabStudioAsset[];
  blendedRoas: number | null;
  activeFindings: StudioFinding[];
  customName?: string;
  nowIso?: string;
}): ProvenPlaybook {
  const { project, colabAssets, blendedRoas, activeFindings } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const stagePacks: ProvenPlaybookStagePack[] = [];

  if (project.etsySeo?.tags.length) {
    stagePacks.push({
      stage: 'research',
      kind: 'technique',
      title: 'Kanıtlanmış Etsy Etiket Kümesi',
      content: `Anahtar kelimeler: ${project.etsySeo.tags
        .slice(0, 6)
        .map((t) => t.tag)
        .join(', ')}`,
    });
  }

  if (project.hook?.trim()) {
    stagePacks.push({
      stage: 'planning',
      kind: 'hook',
      title: 'Kazanan Açılış Kancası',
      content: project.hook.trim().slice(0, 220),
    });
  }

  const firstScene = project.scenes[0];
  if (firstScene) {
    const masterPack = firstScene.studioPipeline?.masterPack;
    stagePacks.push({
      stage: 'production',
      kind: 'technique',
      title: `Açılış Sahne Yönü (${firstScene.title})`,
      content: (
        masterPack?.firstFramePrompt ||
        firstScene.imagePrompt ||
        project.visualAnchor ||
        firstScene.visualNote
      ).slice(0, 240),
    });
  }

  if (colabAssets.length > 0) {
    const latest = colabAssets[0];
    stagePacks.push({
      stage: 'colab',
      kind: 'setting',
      title: `Colab Üretim Ayarı (${latest.engine === 'minimax_h3' ? 'MiniMax H3' : 'FLUX 3 Klein'})`,
      content: `Kadraj ${latest.aspectRatio} · Prompt deseni: ${latest.prompt.slice(0, 180)}`,
    });
  }

  // Carry top 2 active A/B winning findings into the extracted playbook
  const winners = activeFindings
    .filter((f) => f.status === 'active' && f.origin === 'ab_winner')
    .slice(0, 2);
  for (const w of winners) {
    stagePacks.push({
      stage: w.stage,
      kind: w.kind,
      title: w.title,
      content: w.content,
    });
  }

  return {
    id: `pb-usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    source: 'user_project',
    name: params.customName?.trim() || `${project.title} Reçetesi`,
    tagline:
      project.concept?.trim().slice(0, 140) ||
      `${project.scenes.length} sahneli projeden otomatik çıkarılan kanıtlanmış akış reçetesi.`,
    targetPlatform: 'multi',
    hookTemplate: project.hook?.trim() || 'Ürünün dokusunu ilk 2 saniyede hissettir.',
    visualMood:
      project.productPhoto?.lightingMood ||
      project.visualAnchor ||
      'Doğal stüdyo ışığı ve gerçek ürün dokusu',
    colabDefaults: {
      aspectRatio: project.aspectRatio === '16:9' ? '16:9' : '9:16',
      cameraMotion: 'subtle_dolly_in',
      steps: 20,
    },
    stagePacks,
    provenMetricLabel:
      blendedRoas !== null
        ? `${blendedRoas.toFixed(1)}x ROAS · ${colabAssets.length} medya`
        : `${project.scenes.length} sahne · ${colabAssets.length} medya`,
    sourceProjectId: project.id,
    createdAt: nowIso,
  };
}

export function applyPlaybookToProject(
  state: ExperimentLabState,
  projectId: string,
  playbookId: string,
  nowIso: string = new Date().toISOString()
): { nextState: ExperimentLabState; addedFindingsCount: number } {
  const playbook = state.playbooks.find((p) => p.id === playbookId);
  if (!playbook) return { nextState: state, addedFindingsCount: 0 };

  let nextFindings = [...state.findings];
  let addedFindingsCount = 0;

  for (const pack of playbook.stagePacks) {
    const exists = nextFindings.some(
      (f) =>
        f.status === 'active' &&
        f.stage === pack.stage &&
        f.title.toLowerCase() === pack.title.toLowerCase()
    );
    if (!exists) {
      nextFindings.unshift({
        id: `fnd-pb-${playbook.id}-${pack.stage}-${Date.now()}-${addedFindingsCount}`,
        kind: pack.kind,
        stage: pack.stage,
        title: pack.title,
        content: pack.content,
        themeContext: playbook.name,
        origin: 'playbook',
        status: 'active',
        score: 88,
        uses: 1,
        wins: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      addedFindingsCount += 1;
    }
  }

  return {
    addedFindingsCount,
    nextState: {
      ...state,
      findings: nextFindings,
      activePlaybookByProject: {
        ...state.activePlaybookByProject,
        [projectId]: playbookId,
      },
      updatedAt: nowIso,
    },
  };
}

export function filterPlaybooksBySource(
  playbooks: ProvenPlaybook[],
  source: 'all' | PlaybookSourceKind
): ProvenPlaybook[] {
  if (source === 'all') return playbooks;
  return playbooks.filter((p) => p.source === source);
}

export function getFindingsForStage(
  state: ExperimentLabState,
  stage: WorkflowStageId,
  status: 'all' | StudioFindingStatus = 'active'
): StudioFinding[] {
  return state.findings.filter(
    (f) => f.stage === stage && (status === 'all' || f.status === status)
  );
}

export function getActivePlaybookForProject(
  state: ExperimentLabState,
  projectId: string | null | undefined
): ProvenPlaybook | null {
  if (!projectId) return null;
  const playbookId = state.activePlaybookByProject[projectId];
  if (!playbookId) return null;
  return state.playbooks.find((p) => p.id === playbookId) ?? null;
}

export function computeLabSummaryStats(state: ExperimentLabState): {
  activeFindings: number;
  prunedFindings: number;
  totalExperiments: number;
  promotedExperiments: number;
  playbookCount: number;
} {
  return {
    activeFindings: state.findings.filter((f) => f.status === 'active').length,
    prunedFindings: state.findings.filter((f) => f.status === 'pruned').length,
    totalExperiments: state.experiments.length,
    promotedExperiments: state.experiments.filter((e) => Boolean(e.promotedFindingId)).length,
    playbookCount: state.playbooks.length,
  };
}

// --- Server-Side Gemini A/B Experiment Prompt & Normalizer Helpers ---

export function buildAbExperimentSystemInstruction(stage: WorkflowStageId): string {
  return [
    'Sen profesyonel bir Sosyal Medya ve Sanat Prodüksiyon Stüdyosu A/B Deney Değerlendiricisisin.',
    `Hedef iş akışı aşaması: ${STAGE_LABELS_TR[stage]} (${stage}).`,
    'Görevin: Aynı ürün için verilen Varyasyon A ve Varyasyon B yaklaşımlarını (tema, açılış cümlesi, yöntem/teknik veya üretim ayarları) gerçekçi ve uygulanabilir çıktılara dönüştürüp objektif olarak kıyaslamak.',
    'Her iki varyasyon için de somut üretim örneği (generatedSample), ilk 3 saniye açılış cümlesi/kancası (openingHook), görsel/teknik yönlendirme (visualDirection), 0-100 arası 4 puan (overallScore, hookScore, fidelityScore, clarityScore), güçlü yönler (strengths) ve riskler (risks) üret.',
    'Sonunda recommendedWinner ("A" veya "B") ve neden kazandığını anlatan net Türkçe comparisonSummary döndür.',
    'Yalnızca geçerli JSON döndür.',
  ].join('\n');
}

export function buildAbExperimentUserPrompt(params: {
  project: StudioProject;
  stage: WorkflowStageId;
  focusLabel: string;
  variantA: AbVariantSpec;
  variantB: AbVariantSpec;
}): string {
  const { project, stage, focusLabel, variantA, variantB } = params;
  return [
    `ÜRÜN / PROJE: ${project.title}`,
    `KONSEPT: ${project.concept || 'Belirtilmedi'}`,
    `MEVCUT KANCA: ${project.hook || 'Belirtilmedi'}`,
    `MALZEME & IŞIK: ${project.productPhoto?.materialNotes || project.visualAnchor || 'Ürün fotoğrafı dokusunu koru'}`,
    `AŞAMA: ${STAGE_LABELS_TR[stage]} | ODAK: ${focusLabel}`,
    '',
    `VARYASYON A ("${variantA.label}"):`,
    `- Tema / Atmosfer: ${variantA.theme || 'Standart'}`,
    `- Prompt / Yöntem / Kanca Denemesi: ${variantA.promptOrAngle}`,
    `- Ayar / Teknik Not: ${variantA.settingsNote || 'Standart stüdyo ayarı'}`,
    '',
    `VARYASYON B ("${variantB.label}"):`,
    `- Tema / Atmosfer: ${variantB.theme || 'Alternatif'}`,
    `- Prompt / Yöntem / Kanca Denemesi: ${variantB.promptOrAngle}`,
    `- Ayar / Teknik Not: ${variantB.settingsNote || 'Alternatif stüdyo ayarı'}`,
    '',
    'İki varyasyonu da bu ürün için somut çıktıya dök ve hangisinin neden daha yüksek etki üreteceğini puanlayarak kıyasla.',
  ].join('\n');
}

function clampScore(v: unknown, fallback = 80): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeEvalBlock(raw: unknown, fallbackLabel: string): AbVariantEvaluation {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hookScore = clampScore(rec.hookScore, 80);
  const fidelityScore = clampScore(rec.fidelityScore, 82);
  const clarityScore = clampScore(rec.clarityScore, 80);
  const overallScore = clampScore(
    rec.overallScore,
    Math.round((hookScore + fidelityScore + clarityScore) / 3)
  );
  return {
    generatedSample:
      String(rec.generatedSample ?? '').trim() ||
      `${fallbackLabel} için üretim çıktısı oluşturuldu.`,
    openingHook: String(rec.openingHook ?? '').trim() || 'İlk 2 saniyede ürün dokusuna odaklan.',
    visualDirection:
      String(rec.visualDirection ?? '').trim() || 'Doğal yan ışıkta makro ürün kadrajı.',
    overallScore,
    hookScore,
    fidelityScore,
    clarityScore,
    strengths: Array.isArray(rec.strengths)
      ? rec.strengths.map((s) => String(s ?? '').trim()).filter(Boolean).slice(0, 3)
      : ['Net odak', 'Ürün dokusuna sadık'],
    risks: Array.isArray(rec.risks)
      ? rec.risks.map((s) => String(s ?? '').trim()).filter(Boolean).slice(0, 2)
      : ['Tempo izlenmeli'],
  };
}

export function normalizeAbExperimentResponse(params: {
  raw: unknown;
  project: StudioProject;
  stage: WorkflowStageId;
  focusLabel: string;
  variantA: AbVariantSpec;
  variantB: AbVariantSpec;
  nowIso?: string;
}): AbExperimentRecord {
  const rec =
    params.raw && typeof params.raw === 'object'
      ? (params.raw as Record<string, unknown>)
      : {};
  const resultA = normalizeEvalBlock(rec.resultA, params.variantA.label);
  const resultB = normalizeEvalBlock(rec.resultB, params.variantB.label);
  const recommendedWinner: 'A' | 'B' =
    rec.recommendedWinner === 'A' || rec.recommendedWinner === 'B'
      ? rec.recommendedWinner
      : resultB.overallScore > resultA.overallScore
      ? 'B'
      : 'A';

  return {
    id: `EXP-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    projectId: params.project.id,
    projectTitle: params.project.title,
    stage: params.stage,
    focusLabel: params.focusLabel,
    variantA: params.variantA,
    variantB: params.variantB,
    resultA,
    resultB,
    recommendedWinner,
    comparisonSummary:
      String(rec.comparisonSummary ?? '').trim() ||
      `Varyasyon ${recommendedWinner} daha güçlü ilk 3 saniye ilgisi ve ürün sadakati sundu.`,
    selectedWinner: null,
    promotedFindingId: null,
    promotedKind: null,
    createdAt: params.nowIso ?? new Date().toISOString(),
  };
}
