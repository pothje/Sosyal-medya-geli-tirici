import type { StudioProject } from './studioEngine';
import {
  ProjectVoiceProfile, buildVoiceDirectiveBlock, getVoiceTonePresetMeta, resolveProjectVoiceProfile,
} from './studioVoiceProfile';

export type PlatformId = 'instagram' | 'tiktok' | 'youtube' | 'etsy' | 'pinterest' | 'meta_ads';

export interface PlatformCatalogItem {
  id: PlatformId; name: string; tagline: string; formats: string[];
  aspectRatios: string; runtimeLabel: string; deliverableSummary: string;
}

export interface SetPropSpec { item: string; placement: string; purpose: string; }

export interface BibleSceneSpec {
  id: string; number: number; title: string; timecode: string; durationSec: number;
  shotType: string; cameraAngle: string; lensSpec: string; cameraMovement: string;
  fpsShutter: string; lightingSetup: string; blockingAction: string; dialogueOrVo: string;
  deliveryTone: string; onScreenText: string; soundCue: string; keyframePrompt: string; motionPrompt: string;
}

export interface BiblePhotoShot {
  id: string; title: string; usageSlot: string; aspectRatio: string; composition: string;
  lensAndAperture: string; lighting: string; propsAndSurface: string; retouchNote: string; prompt: string;
}

export interface FoleyLayerSpec { timecode: string; sound: string; micNote: string; levelDb: string; }
export interface AdVariantSpec { label: string; angle: string; hook: string; primaryText: string; headline: string; cta: string; }
export interface PostSlideSpec { slideNo: number; visual: string; headline: string; body: string; }
export interface StoryFrameSpec { frameNo: number; goal: string; visualAction: string; overlayText: string; interactiveSticker: string; }
export interface PlatformExtraItem { label: string; detail: string; }

export interface PlatformProductionBible {
  platformId: PlatformId; generatedAt: string; projectTitle: string; campaignTitle: string; summary: string;
  direction: {
    creativeTreatment: string; visualStyle: string; colorTemperature: string; pacingNote: string;
    targetAudience: string; coreMessage: string; keyHook: string; formatDeliverables: string[];
  };
  castingAndWardrobe: {
    talentProfile: string; actingDirection: string; wardrobeSpecs: string;
    hairMakeupHands: string; avoidList: string; setDesignAndProps: SetPropSpec[];
  };
  scenes: BibleSceneSpec[];
  photoPlan: BiblePhotoShot[];
  soundDesign: {
    musicDirection: string; bpmRange: string; instruments: string; foleyLayers: FoleyLayerSpec[];
    mixTargetLufs: string; dialogueDucking: string; transitionSfx: string;
  };
  postProduction: {
    editingRhythm: string; transitionStyle: string; speedRamps: string; colorGradingLut: string;
    colorNotes: string; typographyAndSafeZone: string; vfxAndMotionGraphics: string; exportSpecs: string;
  };
  deliverables: {
    adVariants: AdVariantSpec[];
    postPlan: { format: string; slides: PostSlideSpec[]; caption: string; hashtags: string[]; };
    storySequence: StoryFrameSpec[];
    platformExtra: { sectionTitle: string; items: PlatformExtraItem[]; };
  };
}

export const PLATFORM_CATALOG: PlatformCatalogItem[] = [
  { id: 'instagram', name: 'Instagram', tagline: 'Reels · Carousel Post · 5 Kare Story · Reklam', formats: ['Reels (9:16)', 'Carousel (4:5)', 'Story Dizisi', 'Reels Reklam'], aspectRatios: '9:16 · 4:5', runtimeLabel: '28–35 sn Ana Reels', deliverableSummary: 'Sinematik ASMR Reels, 5 slaytlık yüksek kaydetmeli Carousel, 5 karelik etkileşimli Story sekansı ve 3 kancalı sponsorlu reklam paketi.' },
  { id: 'tiktok', name: 'TikTok', tagline: 'Kısa Viral Video · UGC Replikli · Spark Ads', formats: ['Kısa Video (9:16)', 'UGC Replikli', 'Spark Reklam', 'Yorum Yanıt'], aspectRatios: '9:16', runtimeLabel: '24–32 sn Hızlı Tempo', deliverableSummary: 'İlk 1.5 saniye görsel şok açılışı, doğal UGC oyuncu replikleri, ritmik kurgu ve Spark Ads dönüşüm varyantları.' },
  { id: 'youtube', name: 'YouTube', tagline: 'Uzun Çekim Belgesel · Shorts Kesitleri · Thumbnail', formats: ['Uzun Video (16:9)', '3x Shorts (9:16)', 'Thumbnail Planı', 'Bölüm Kurgusu'], aspectRatios: '16:9 · 9:16', runtimeLabel: '6–8 dk Ana Çekim', deliverableSummary: 'Atölye & ürün hikâyesi uzun çekim planı, A-cam/B-cam kurulumu, bölüm zaman damgaları, 3 Shorts kesiti ve tıklama odaklı thumbnail çekimi.' },
  { id: 'etsy', name: 'Etsy Vitrin', tagline: 'Vitrin Fotoğraf Seti · 15 sn Sessiz Video · 13 SEO', formats: ['10 Vitrin Fotoğrafı', '15 sn Vitrin Video', 'Listeleme Metni', '13 SEO Etiketi'], aspectRatios: '4:3 · 1:1 · 9:16', runtimeLabel: '15 sn Sessiz Döngü', deliverableSummary: 'Etsy arama algoritmasına göre hero + ölçek + doku + hediye kutusu fotoğraf çekim planı, sessiz döngü ürün videosu ve dönüşüm odaklı mağaza metni.' },
  { id: 'pinterest', name: 'Pinterest', tagline: 'Idea Pin · Hediye Rehberi · Koleksiyon Reklamı', formats: ['Idea Pin (9:16)', 'Statik Pin (2:3)', 'Koleksiyon Pano', 'Promoted Pin'], aspectRatios: '2:3 · 9:16', runtimeLabel: '20–30 sn Adım Adım', deliverableSummary: 'Kaydetme ve tıklama odaklı dikey Idea Pin çekimi, 2:3 editoryal statik pin fotoğraf planı, mevsimsel hediye rehberi metinleri.' },
  { id: 'meta_ads', name: 'Performans Reklamı', tagline: 'Dönüşüm Video Reklamı · A/B/C Kanca · Statik Banner', formats: ['3x Hook Varyant', 'Dönüşüm Videosu', 'Statik Reklam', 'Retargeting'], aspectRatios: '9:16 · 1:1 · 4:5', runtimeLabel: '20–30 sn Direkt Satış', deliverableSummary: 'Problem–Çözüm–Kanıt–Teklif iskeleti, 3 farklı ilk-3-saniye kanca çekimi, oyuncu beden dili direktifleri ve Meta Ads metin matrisi.' },
];

export const VALID_PLATFORM_IDS = new Set<PlatformId>(PLATFORM_CATALOG.map((p) => p.id));
export const isValidPlatformId = (value: unknown): value is PlatformId => typeof value === 'string' && VALID_PLATFORM_IDS.has(value as PlatformId);
export const getPlatformMeta = (platformId: PlatformId): PlatformCatalogItem => PLATFORM_CATALOG.find((p) => p.id === platformId) ?? PLATFORM_CATALOG[0];

export function computeBlueprintStats(bible: PlatformProductionBible | undefined | null) {
  if (!bible) return { sceneCount: 0, totalDurationSec: 0, photoCount: 0, storyCount: 0, adVariantCount: 0 };
  const totalDurationSec = Math.round(bible.scenes.reduce((acc, s) => acc + (Number(s.durationSec) || 0), 0) * 10) / 10;
  return { sceneCount: bible.scenes.length, totalDurationSec, photoCount: bible.photoPlan.length, storyCount: bible.deliverables.storySequence.length, adVariantCount: bible.deliverables.adVariants.length };
}

const asRec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown, fallback = '', max = 900) => (String(v ?? '').trim() || fallback).slice(0, max);
const strArr = (v: unknown, maxItems = 12, maxLen = 120): string[] => Array.isArray(v) ? v.map((i) => String(i ?? '').trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : [];
const clampSceneDuration = (val: unknown) => { const n = Number(val); return Number.isFinite(n) ? Math.max(1, Math.min(180, Math.round(n * 2) / 2)) : 5; };
const formatSecStamp = (sec: number) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function normalizePlatformBlueprintResponse(raw: unknown, platformId: PlatformId, projectTitle: string): PlatformProductionBible {
  const rec = asRec(raw);
  const dir = asRec(rec.direction), cast = asRec(rec.castingAndWardrobe), sound = asRec(rec.soundDesign);
  const post = asRec(rec.postProduction), deliv = asRec(rec.deliverables);
  const postPlanRec = asRec(deliv.postPlan), extraRec = asRec(deliv.platformExtra);
  const meta = getPlatformMeta(platformId);

  let cursor = 0;
  const scenes: BibleSceneSpec[] = (Array.isArray(rec.scenes) ? rec.scenes : []).slice(0, 12).map((item, idx) => {
    const s = asRec(item);
    const durationSec = clampSceneDuration(s.durationSec ?? 5);
    const range = `${formatSecStamp(cursor)}–${formatSecStamp(cursor + durationSec)}`;
    cursor += durationSec;
    return {
      id: str(s.id, `b-sc-${idx + 1}`, 32), number: idx + 1, title: str(s.title, `Sahne ${idx + 1}`, 120),
      timecode: str(s.timecode, range, 28), durationSec,
      shotType: str(s.shotType, 'Makro Yakın Plan (ECU)', 90), cameraAngle: str(s.cameraAngle, '45° Üst-Yan Açı', 100),
      lensSpec: str(s.lensSpec, '85mm Macro f/2.0', 90), cameraMovement: str(s.cameraMovement, 'Yavaş 6 cm Dolly Push-In', 140),
      fpsShutter: str(s.fpsShutter, '24fps · 1/50 Shutter', 60), lightingSetup: str(s.lightingSetup, '5200K Pencere Yan Ana Işık + Negatif Dolgu', 220),
      blockingAction: str(s.blockingAction, 'Oyuncu el kadraja sağdan girer ve parçayı yerleştirir.', 420),
      dialogueOrVo: str(s.dialogueOrVo, '(Sessiz ASMR — dış ses yok)', 340), deliveryTone: str(s.deliveryTone, 'Doğal, sakin, acele etmeyen ton', 140),
      onScreenText: str(s.onScreenText, '', 180), soundCue: str(s.soundCue, 'Net ahşap dokunma ve yerleşme foley sesi', 220),
      keyframePrompt: str(s.keyframePrompt, '', 900), motionPrompt: str(s.motionPrompt, '', 900),
    };
  });

  const photoPlan: BiblePhotoShot[] = (Array.isArray(rec.photoPlan) ? rec.photoPlan : []).slice(0, 10).map((item, idx) => {
    const p = asRec(item);
    return {
      id: str(p.id, `ph-${idx + 1}`, 32), title: str(p.title, `Fotoğraf Karesi ${idx + 1}`, 120),
      usageSlot: str(p.usageSlot, 'Ana Vitrin / Kapak', 90), aspectRatio: str(p.aspectRatio, '4:5', 24),
      composition: str(p.composition, 'Üçler kuralı, ürün alt-orta odakta, üstte tipografi boşluğu', 280),
      lensAndAperture: str(p.lensAndAperture, '50mm f/2.8 · ISO 100', 90), lighting: str(p.lighting, 'Yumuşak difüze yan gün ışığı + gümüş reflektör', 220),
      propsAndSurface: str(p.propsAndSurface, 'Mat ceviz masa, keten peçete, doğal yaprak detayı', 240),
      retouchNote: str(p.retouchNote, 'Ahşap damar netliği korunur, aşırı doygunluk yapılmaz', 220), prompt: str(p.prompt, '', 900),
    };
  });

  const setDesignAndProps: SetPropSpec[] = (Array.isArray(cast.setDesignAndProps) ? cast.setDesignAndProps : []).slice(0, 10).map((item) => {
    const pr = asRec(item);
    return { item: str(pr.item, 'Set Objesi', 120), placement: str(pr.placement, 'Orta plan', 160), purpose: str(pr.purpose, 'Derinlik ve malzeme kontrastı', 200) };
  });

  const foleyLayers: FoleyLayerSpec[] = (Array.isArray(sound.foleyLayers) ? sound.foleyLayers : []).slice(0, 10).map((item) => {
    const f = asRec(item);
    return { timecode: str(f.timecode, '0:00', 24), sound: str(f.sound, 'Doğal yüzey foley sesi', 160), micNote: str(f.micNote, 'Cardioid condenser 15 cm yakın kayıt', 160), levelDb: str(f.levelDb, '-10 dB', 32) };
  });

  const adVariants: AdVariantSpec[] = (Array.isArray(deliv.adVariants) ? deliv.adVariants : []).slice(0, 5).map((item, idx) => {
    const a = asRec(item);
    return { label: str(a.label, `Varyant ${String.fromCharCode(65 + idx)}`, 60), angle: str(a.angle, 'Duyusal / Dokunsal Kanca', 140), hook: str(a.hook, '', 260), primaryText: str(a.primaryText, '', 600), headline: str(a.headline, '', 140), cta: str(a.cta, 'Koleksiyonu İncele', 60) };
  });

  const slides: PostSlideSpec[] = (Array.isArray(postPlanRec.slides) ? postPlanRec.slides : []).slice(0, 10).map((item, idx) => {
    const sl = asRec(item);
    return { slideNo: idx + 1, visual: str(sl.visual, '', 260), headline: str(sl.headline, `Slayt ${idx + 1}`, 140), body: str(sl.body, '', 320) };
  });

  const storySequence: StoryFrameSpec[] = (Array.isArray(deliv.storySequence) ? deliv.storySequence : []).slice(0, 8).map((item, idx) => {
    const st = asRec(item);
    return { frameNo: idx + 1, goal: str(st.goal, 'Merak & Etkileşim', 90), visualAction: str(st.visualAction, '', 280), overlayText: str(st.overlayText, '', 220), interactiveSticker: str(st.interactiveSticker, 'Anket Çıkartması', 140) };
  });

  const extraItems: PlatformExtraItem[] = (Array.isArray(extraRec.items) ? extraRec.items : []).slice(0, 14).map((item) => {
    const ex = asRec(item);
    return { label: str(ex.label, 'Not', 120), detail: str(ex.detail, '', 420) };
  });

  return {
    platformId,
    generatedAt: typeof rec.generatedAt === 'string' && rec.generatedAt.trim() ? rec.generatedAt.trim() : new Date().toISOString(),
    projectTitle: str(rec.projectTitle, projectTitle, 140),
    campaignTitle: str(rec.campaignTitle, `${projectTitle} — ${meta.name} Prodüksiyon Planı`, 160),
    summary: str(rec.summary, meta.deliverableSummary, 500),
    direction: {
      creativeTreatment: str(dir.creativeTreatment, '', 900), visualStyle: str(dir.visualStyle, '', 600),
      colorTemperature: str(dir.colorTemperature, '5200K Sıcak Gün Işığı · Doğal Kontrast', 160),
      pacingNote: str(dir.pacingNote, 'İlk 2 sn hızlı kanca, orta bölümde meditatif tempo', 260),
      targetAudience: str(dir.targetAudience, '', 280), coreMessage: str(dir.coreMessage, '', 280),
      keyHook: str(dir.keyHook, '', 320), formatDeliverables: strArr(dir.formatDeliverables, 10, 120),
    },
    castingAndWardrobe: {
      talentProfile: str(cast.talentProfile, '', 420), actingDirection: str(cast.actingDirection, '', 500),
      wardrobeSpecs: str(cast.wardrobeSpecs, '', 420), hairMakeupHands: str(cast.hairMakeupHands, '', 320),
      avoidList: str(cast.avoidList, '', 320), setDesignAndProps,
    },
    scenes, photoPlan,
    soundDesign: {
      musicDirection: str(sound.musicDirection, '', 420), bpmRange: str(sound.bpmRange, '72–86 BPM', 48),
      instruments: str(sound.instruments, 'Akustik gitar, yumuşak felt piyano, ince yaylı pad', 220), foleyLayers,
      mixTargetLufs: str(sound.mixTargetLufs, '-14 LUFS Stereo · True Peak -1.0 dBTP', 90),
      dialogueDucking: str(sound.dialogueDucking, 'Dış ses girerken müzik -18 dB sidechain ile çekilir', 180),
      transitionSfx: str(sound.transitionSfx, 'Mikro ahşap sürtünme ve organik oda nefesi geçişleri', 240),
    },
    postProduction: {
      editingRhythm: str(post.editingRhythm, '', 420), transitionStyle: str(post.transitionStyle, '', 320),
      speedRamps: str(post.speedRamps, '', 320), colorGradingLut: str(post.colorGradingLut, '', 220),
      colorNotes: str(post.colorNotes, '', 420), typographyAndSafeZone: str(post.typographyAndSafeZone, '', 340),
      vfxAndMotionGraphics: str(post.vfxAndMotionGraphics, '', 340),
      exportSpecs: str(post.exportSpecs, '4K / 1080p H.264 · Rec.709 · 24fps · 18–25 Mbps', 260),
    },
    deliverables: {
      adVariants,
      postPlan: { format: str(postPlanRec.format, '5 Slayt Carousel + Paylaşım Metni', 120), slides, caption: str(postPlanRec.caption, '', 1400), hashtags: strArr(postPlanRec.hashtags, 18, 48) },
      storySequence,
      platformExtra: { sectionTitle: str(extraRec.sectionTitle, `${meta.name} Özel Prodüksiyon Notları`, 120), items: extraItems },
    },
  };
}

export function sanitizePlatformBlueprintsMap(raw: unknown, projectTitle: string): Partial<Record<PlatformId, PlatformProductionBible>> {
  if (!raw || typeof raw !== 'object') return {};
  const rec = raw as Record<string, unknown>;
  const out: Partial<Record<PlatformId, PlatformProductionBible>> = {};
  for (const key of Object.keys(rec)) {
    if (isValidPlatformId(key) && rec[key] && typeof rec[key] === 'object') {
      out[key] = normalizePlatformBlueprintResponse(rec[key], key, projectTitle);
    }
  }
  return out;
}

export function buildPlatformBlueprintSystemInstruction(platformId: PlatformId, voiceProfile?: ProjectVoiceProfile | null, customBrief?: string | null): string {
  const meta = getPlatformMeta(platformId);
  return [
    buildVoiceDirectiveBlock(voiceProfile, customBrief), '',
    `ROLÜN: Gerçek bir ürün sahibiyle yan yana çalışan, samimi ve pratik bir içerik/çekim planlayıcısısın. "${meta.name}" (${meta.tagline}) için sette veya evde gerçekten çekilebilecek, insani ve inandırıcı bir içerik planı hazırlarsın.`,
    'KRİTİK DİL KURALI: Replik (dialogueOrVo), ana kanca (keyHook), ekran yazısı (onScreenText), reklam metinleri (adVariants: hook/primaryText/headline/cta), paylaşım açıklaması (caption) ve Story metinlerinin TAMAMI gerçek bir insanın günlük konuşmasında ağzından çıkacak doğal Türkçe ile yazılmalıdır. Slogan, TV reklamı anonsu, yapay coşku veya süslü pazarlama klişesi YASAK.',
    'Her alanı gerçekçi ve uygulanabilir somut bilgilerle doldur:',
    '- Yönetmenlik: abartısız anlatım yaklaşımı, doğal ışık sıcaklığı (Kelvin), tempo ve çıktı listesi.',
    '- Oyuncu, Cast & Ortam: gerçekçi insan/el profili, doğal beden dili (poz kesmeyen, gündelik jestler), sade kıyafet ve masadaki/ortamdaki doğal objeler.',
    `- Sahneler (${platformId === 'youtube' ? '6–7 bölüm/sahne, toplam 6–8 dk' : platformId === 'etsy' ? '4 kesintisiz vitrin sahnesi, toplam 15 sn' : '5–6 akıcı sahne, toplam 26–35 sn'}): zaman kodu, plan ölçeği, kamera açısı, lens + diyafram, kamera hareketi, FPS/Shutter, ışık kurulumu, günlük hayattan doğal hareket/blokaj, GERÇEKÇİ GÜNDELİK TÜRKÇE replik/VO + doğal tonlama notu, abartısız ekran yazısı, gerçek ortam/temas sesi, ve İngilizce keyframePrompt + motionPrompt.`,
    '- Fotoğraf Çekim Planı: bu platform için 4–5 somut fotoğraf karesi (kullanım yeri, oran, kompozisyon, lens, ışık, doğal zemin, rötuş notu ve İngilizce fotoğraf promptu).',
    '- Ses Tasarımı: rahatsız etmeyen müzik yönü, BPM, enstrümanlar, zaman kodlu gerçek temas sesleri ve miks dengesi.',
    '- Kurgu & Post-Prodüksiyon: kesme ritmi, geçişler, renk notu, tipografi yerleşimi ve dışa aktarım ayarları.',
    '- Reklam, Post & Story Paketi: sloganlaşmamış, gerçek kullanıcı/üretici ağzıyla yazılmış 3 farklı açılış varyantı, slayt slayt post planı + samimi açıklama metni, 5 karelik doğal Story akışı ve platforma özel pratik notlar.',
    'Tüm Türkçe metinleri gerçekten bir insanla sohbet eder gibi doğal ve akıcı yaz; yalnızca keyframePrompt, motionPrompt ve fotoğraf prompt alanlarını net İngilizce yaz. Yalnızca istenen JSON şemasında yanıt ver.',
  ].join('\n');
}

export function buildPlatformBlueprintUserPrompt(project: StudioProject, platformId: PlatformId, customBrief?: string): string {
  const meta = getPlatformMeta(platformId);
  const voice = resolveProjectVoiceProfile(project);
  const voiceMeta = getVoiceTonePresetMeta(voice.preset);
  const photoBlock = project.productPhoto
    ? `ÜRÜN FOTOĞRAFI GÖRSEL ANALİZİ:\n- Özet: ${project.productPhoto.analysisSummary}\n- Malzeme & Doku: ${project.productPhoto.materialNotes}\n- Işık Atmosferi: ${project.productPhoto.lightingMood}\n- Baskın Renk Paleti: ${project.productPhoto.palette.join(', ') || 'Doğal tonlar'}`
    : 'ÜRÜN FOTOĞRAFI: Henüz yüklenmedi; proje başlığı, konsept ve görsel stil çapasını temel al.';
  const trendsBlock = project.trendTips?.length
    ? `BAĞLI TREND İPUÇLARI:\n${project.trendTips.map((t) => `- ${t.title} (${t.platform}): ${t.contentAngle || t.summary}${t.suggestedHook ? ` | Kanca: ${t.suggestedHook}` : ''}`).join('\n')}`
    : '';
  return [
    `KONUŞMA TONU KİLİDİ (ÖNCELİK #1): ${voiceMeta.label}${voice.customNote ? ` — "${voice.customNote}"` : ''}${voice.avoidCliches ? ' | Slogan ve reklam klişeleri yasak.' : ''}`,
    customBrief?.trim() ? `KULLANICININ ÖZEL YÖNLENDİRMESİ (KESİN UYULACAK): ${customBrief.trim()}` : '',
    `HEDEF PLATFORM: ${meta.name} (${meta.tagline} · Oranlar: ${meta.aspectRatios} · Süre Profili: ${meta.runtimeLabel})`,
    `PROJE BAŞLIĞI: ${project.title}`, `KONSEPT: ${project.concept || 'Kullanıcının aktif ürünü'}`,
    `MEVCUT KANCA: ${project.hook || '(yok)'}`, `GÖRSEL STİL ÇAPASI: ${project.visualAnchor || '(yok)'}`,
    photoBlock, trendsBlock,
    `Bu gerçek ürün için "${meta.name}" platformunda seçili konuşma tonuna %100 sadık, yapay reklamlardan ve klişe sloganlardan tamamen arındırılmış çekim ve içerik planını eksiksiz JSON olarak üret.`,
  ].filter(Boolean).join('\n\n');
}

export function buildPlatformBibleMarkdown(bible: PlatformProductionBible): string {
  const meta = getPlatformMeta(bible.platformId);
  const stats = computeBlueprintStats(bible);
  const lines: string[] = [
    `# ${bible.campaignTitle}`, `- **Platform**: ${meta.name} (${meta.aspectRatios})`, `- **Proje**: ${bible.projectTitle}`,
    `- **Kapsam**: ${stats.sceneCount} Sahne (${stats.totalDurationSec} sn) · ${stats.photoCount} Fotoğraf Karesi · ${stats.storyCount} Story Karesi · ${stats.adVariantCount} Reklam Varyantı`,
    '', `> ${bible.summary}`, '', '## 1. Yönetmenlik & Kreatif Brief',
    `- **Ana Kanca:** ${bible.direction.keyHook}`, `- **Yönetmen Yaklaşımı:** ${bible.direction.creativeTreatment}`,
    `- **Görsel Dil & Işık Sıcaklığı:** ${bible.direction.visualStyle} (${bible.direction.colorTemperature})`,
    `- **Tempo:** ${bible.direction.pacingNote}`, `- **Hedef Kitle:** ${bible.direction.targetAudience}`,
    `- **Çıktılar:** ${bible.direction.formatDeliverables.join(' · ')}`, '', '## 2. Oyuncu, Cast, Kostüm & Set Tasarımı',
    `- **Oyuncu / El Modeli:** ${bible.castingAndWardrobe.talentProfile}`, `- **Oyunculuk Direktifi:** ${bible.castingAndWardrobe.actingDirection}`,
    `- **Kostüm & Renkler:** ${bible.castingAndWardrobe.wardrobeSpecs}`, `- **Saç / Makyaj / Eller:** ${bible.castingAndWardrobe.hairMakeupHands}`,
    `- **Kaçınılacaklar:** ${bible.castingAndWardrobe.avoidList}`,
    ...bible.castingAndWardrobe.setDesignAndProps.map((p) => `  - **${p.item}** (${p.placement}): ${p.purpose}`),
    '', '## 3. Sahne Sahne Çekim Planı, Kamera & Replikler',
  ];
  for (const sc of bible.scenes) {
    lines.push(`### ${String(sc.number).padStart(2, '0')}. ${sc.title} (${sc.timecode} · ${sc.durationSec} sn)`);
    lines.push(`- **Plan / Açı / Lens:** ${sc.shotType} · ${sc.cameraAngle} · ${sc.lensSpec} (${sc.fpsShutter})`);
    lines.push(`- **Kamera Hareketi:** ${sc.cameraMovement}`, `- **Işık Kurulumu:** ${sc.lightingSetup}`, `- **Blokaj & Aksiyon:** ${sc.blockingAction}`, `- **Replik / VO:** ${sc.dialogueOrVo} *(${sc.deliveryTone})*`);
    if (sc.onScreenText) lines.push(`- **Ekran Yazısı:** ${sc.onScreenText}`);
    lines.push(`- **Ses / Foley:** ${sc.soundCue}`);
    if (sc.keyframePrompt) lines.push(`- **Keyframe Prompt:** \`${sc.keyframePrompt}\``);
    if (sc.motionPrompt) lines.push(`- **I2V Hareket Prompt:** \`${sc.motionPrompt}\``);
    lines.push('');
  }
  lines.push('## 4. Fotoğraf Çekim Planı');
  for (const ph of bible.photoPlan) {
    lines.push(`- **${ph.title}** [${ph.usageSlot} · ${ph.aspectRatio}] — ${ph.lensAndAperture} · ${ph.lighting}`, `  - Kompozisyon: ${ph.composition}`, `  - Set/Zemin: ${ph.propsAndSurface}`);
  }
  lines.push('', '## 5. Ses Tasarımı & Miksaj', `- **Müzik:** ${bible.soundDesign.musicDirection} (${bible.soundDesign.bpmRange} · ${bible.soundDesign.instruments})`, `- **Miksaj & Ducking:** ${bible.soundDesign.mixTargetLufs} · ${bible.soundDesign.dialogueDucking}`);
  for (const f of bible.soundDesign.foleyLayers) lines.push(`  - \`${f.timecode}\` ${f.sound} — ${f.micNote} (${f.levelDb})`);
  lines.push('', '## 6. Kurgu & Post-Prodüksiyon', `- **Kurgu Ritmi:** ${bible.postProduction.editingRhythm}`, `- **Geçişler & Speed Ramp:** ${bible.postProduction.transitionStyle} | ${bible.postProduction.speedRamps}`, `- **Renk Düzenleme:** ${bible.postProduction.colorGradingLut} — ${bible.postProduction.colorNotes}`, `- **Tipografi & Export:** ${bible.postProduction.typographyAndSafeZone} · ${bible.postProduction.exportSpecs}`, '', '## 7. Reklam, Post & Story Paketi');
  for (const ad of bible.deliverables.adVariants) lines.push(`- **${ad.label} (${ad.angle})** — Kanca: "${ad.hook}" | Başlık: ${ad.headline} | CTA: ${ad.cta}`);
  lines.push(`- **Post Caption:** ${bible.deliverables.postPlan.caption}`, `- **Story Sekansı:** ${bible.deliverables.storySequence.length} kare planlandı.`);
  return lines.join('\n').trim();
}

export const SEED_INSTAGRAM_BOTANICAL_BIBLE: PlatformProductionBible = {
  platformId: 'instagram', generatedAt: '2026-11-29T10:30:00.000Z',
  projectTitle: 'Botanik 500 Parça — Makro ASMR & Altın Saat',
  campaignTitle: 'Altın Saatte Dokunsal Sessizlik — Instagram Tam Kampanya İncili',
  summary: 'Ürünün 5 mm lazer kesim huş ahşap dokusunu ve baykuş figürlü parçalarını merkeze alan 30 saniyelik sinematik ASMR Reels, 5 slaytlık yüksek kaydetmeli Carousel, 5 karelik etkileşimli Story sekansı ve 3 kancalı sponsorlu reklam paketi.',
  direction: {
    creativeTreatment: 'Hızlı e-ticaret reklamı klişelerini kırıp 24fps sinematik bir zanaat belgeseli dili kuruyoruz. İzleyiciyi ilk 1.8 saniyede ahşap baykuş parçasının gün batımı ışığında gölge bıraktığı makro planla yakalıyor, ardından gerçek parmak teması ve "tık" kilitlenme sesiyle fiziksel tatmin duygusunu tetikliyoruz.',
    visualStyle: 'A24 ve Kinfolk estetiğinde sıcak doğal kontrast: mat koyu ceviz masa, yansımasız baskı dokusu, derin ama detay kaybetmeyen gölgeler ve 35mm organik film gren karakteri.',
    colorTemperature: '4800K–5200K Altın Saat Pencere Yan Işığı · 4:1 Kontrast Oranı',
    pacingNote: '0:00–0:03 ani görsel merak (2 kesme), 0:03–0:22 meditatif nefesli kurgu (ASL 4.5 sn), 0:22–0:30 geniş masa açılımı ve net marka kapanışı.',
    targetAudience: '26–44 yaş arası estetik ev dekorasyonu, analog hobi, dijital detoks ve anlamlı tasarım hediye arayan kadın/erkek tasarım meraklıları.',
    coreMessage: 'Bu sıradan bir karton yapboz değil; ekran yorgunluğunu 30 dakikada sıfırlayan, masada sergilenen el yapımı bir ahşap tasarım objesi.',
    keyHook: 'Telefonu sessize al — 5 mm lazer kesim baykuş parçasının ahşaba oturduğu o tek sesi dinle.',
    formatDeliverables: ['1x 30 sn Ana ASMR Reels (9:16)', '3x Kanca Varyantlı Reels Reklam (9:16)', '1x 5 Slaytlık Editoryal Carousel Post (4:5)', '1x 5 Karelik Etkileşimli Story Sekansı (9:16)', '5x Yüksek Çözünürlüklü Stüdyo Fotoğraf Karesi'],
  },
  castingAndWardrobe: {
    talentProfile: '28–35 yaş arası kadın veya androjen el modeli. Uzun, zarif ve doğal tırnak yapısına sahip; parmak hareketleri aceleci değil, seramik veya saat ustası gibi kontrollü ve bilinçli olmalı.',
    actingDirection: 'Kamera varlığını hissettirmeden tüm dikkati parçanın kenar dokusuna verir. Parçayı bırakırken 0.4 saniye havada bekletip (mikro gerilim) yumuşak ama kesin bir baskıyla yerine oturtur; ardından iki parmak ucuyla yüzeyi 1 saniye boyunca nazikçe okşar.',
    wardrobeSpecs: 'Yalnızca bilek ve ön kol görünecek: ham yulaf keteni (#E6DFD3) veya adaçayı yeşili (#5A6E58) ince dokulu dokuma gömlek kolu, hafifçe kıvrılmış. Parlak sentetik kumaş ve logo kesinlikle yasak.',
    hairMakeupHands: 'El ve bilekte yağlı krem parlaması olmamalı; mat nemlendirici uygulanır. Ojesiz, temiz kısa doğal tırnak. Yüz görünmez (tam odak ürün ve dokunsal el ilişkisinde).',
    avoidList: 'Metal/taşlı yüzük, akıllı saat, parlak oje, masa üstünde telefon veya plastik ambalaj, sert tepe LED ışığı.',
    setDesignAndProps: [
      { item: 'Mat Koyu Ceviz Masa (Damarlı Doğal Ahşap)', placement: 'Tam zemin — pencere ışığına paralel damar yönü', purpose: 'Açık huş puzzle ile yüksek tonal kontrast ve lüks zanaat hissi yaratmak' },
      { item: 'Ham Keten Hediye Kutusu & İnce Keten Peçete', placement: 'Sağ üst arka plan (f/2.0 yumuşak bokeh alanında)', purpose: 'Hediye edilebilirlik algısını konuşmadan kadraja yerleştirmek' },
      { item: 'Mat Seramik Mini Vazo + Tek Dal Kurutulmuş Okaliptüs', placement: 'Sol üst köşe, 45 cm arka mesafe', purpose: 'Botanik illüstrasyon paletiyle (#6C8263) organik renk köprüsü kurmak' },
      { item: '3 Adet Ayrılmış Figürlü Parça (Baykuş, Eğrelti Otu, Mantar)', placement: 'Ön sol alan, ana puzzle çemberinden 7 cm mesafede', purpose: 'İlk 3 saniyede standart kare puzzle olmadığını tek bakışta kanıtlamak' },
    ],
  },
  scenes: [
    { id: 'ig-sc-1', number: 1, title: 'Baykuş Figürü & Altın Saat Kancası', timecode: '0:00–0:04', durationSec: 4, shotType: 'Aşırı Yakın Plan (ECU)', cameraAngle: '15° Alçak Masa Seviyesi', lensSpec: '85mm Macro f/2.0 · ISO 200', cameraMovement: 'Motorlu slider üzerinde 5 cm yavaş sağdan sola yatay kaydırma + ince fokus geçişi', fpsShutter: '60fps (24fps timeline %40 slow-mo) · 1/125', lightingSetup: '5000K doğal pencere yan ışığı (sol 75°), sağ tarafta siyah bayrak (negative fill) ile derin gölge', blockingAction: 'Oyuncunun sağ eli kadraja üstten girer; dikey duran baykuş figürlü 5 mm ahşap parçayı iki parmağıyla kaldırıp ışığa 20° çevirerek lazer kesim kenar dokusunu gösterir.', dialogueOrVo: '“Ekranı 30 saniyeliğine unut. Bu sıradan bir karton yapboz değil.”', deliveryTone: 'Yakın mikrofon, alçak sesli, sakin ve kendinden emin fısıltı-anlatıcı tonu', onScreenText: '5 mm lazer kesim ahşap · Her parça ayrı bir figür', soundCue: '0:01 ahşap parçanın ceviz masadan kalkış sürtünmesi (-10 dB) + oda nefesi', keyframePrompt: 'Vertical 9:16 extreme macro 85mm f/2.0 editorial photograph at low table height of artisan fingers holding a laser-cut owl-shaped 5mm birch wooden puzzle piece above a dark walnut table, golden hour raking sunlight from left window casting long crisp shadows, completed botanical wooden puzzle softly blurred behind, natural matte wood edge grain, Kodak 2383 cinema tone.', motionPrompt: 'Vertical 9:16 smooth slow-motion macro lateral slider move left-to-right: artisan fingers gently lift and tilt a 5mm carved wooden owl puzzle piece toward warm golden window light, crisp wood laser-cut edges catching amber rim light, shallow focus shifting softly to the circular botanical puzzle behind, stable zero-morph physics.' },
    { id: 'ig-sc-2', number: 2, title: 'Figürlü Parçalar & Doku Keşfi', timecode: '0:04–0:10', durationSec: 6, shotType: 'Yakın Plan (CU)', cameraAngle: '45° Üst-Yan Editoryal Açı', lensSpec: '50mm Prime f/2.2 · ISO 160', cameraMovement: 'Yavaş 8 cm ileri Dolly Push-In, el hareketini 0.3 sn geriden takip', fpsShutter: '24fps · 1/50 Shutter', lightingSetup: 'Sol pencere ana ışığı 1/2 difüzyon tülünden geçirilir; ahşap baskı parlamasını önlemek için üst polarize filtre (CPL)', blockingAction: 'Sol el eğrelti otu ve mantar şeklindeki iki parçayı yan yana çevirir, sağ el bunları dairesel puzzle’ın eksik boşluklarına doğru taşır.', dialogueOrVo: '“Her kesim çizgisi bir yaprak, bir mantar ya da gizli bir orman figürü saklıyor.”', deliveryTone: 'Öyküleyici, kelimeler arasında 0.4 sn nefes boşluğu bırakarak', onScreenText: '500 parça · 24 gizli doğa figürü', soundCue: 'İki ahşap parçanın avuçta yumuşak tıkırtısı + masada kayma sesi', keyframePrompt: 'Vertical 9:16 45-degree editorial close-up of artisan hands wearing raw oat linen sleeve arranging fern and mushroom shaped wooden puzzle pieces beside a circular botanical jigsaw on matte walnut wood, warm directional sunlight, matte ink botanical illustration in sage green and ochre, natural linen box in soft bokeh.', motionPrompt: 'Vertical 9:16 gentle dolly push-in at 45 degrees: calm human hands turn over intricately cut fern and mushroom birch wooden puzzle pieces on a dark walnut table and glide them toward matching cavities, crisp wood texture, natural realistic finger kinematics.' },
    { id: 'ig-sc-3', number: 3, title: 'Üstten Simetri & Son Boşluk Gerilimi', timecode: '0:10–0:15', durationSec: 5, shotType: 'Orta Yakın (MCU)', cameraAngle: '90° Tam Üstten (Overhead Rig)', lensSpec: '35mm f/2.8 · ISO 200', cameraMovement: 'C-stand overhead rig üzerinde kilitli sabit kadraj + post-prodüksiyonda %4 yavaş dijital yakınlaşma', fpsShutter: '24fps · 1/50', lightingSetup: 'Yan pencereden alçak açılı raking light — dairesel puzzle kesim kanallarında mikro derinlik gölgeleri oluşturur', blockingAction: 'Dairesel puzzle %99 tamamlanmış görünür; tam merkezdeki baykuş boşluğu koyu ceviz zeminle kontrast oluşturur. El sağ kenardan baykuş parçasıyla boşluğun 3 cm üzerine gelir ve 0.5 sn duraksar.', dialogueOrVo: '(Dış ses tamamen susar — izleyiciyi son parça sesine odaklar)', deliveryTone: 'Sessiz gerilim', onScreenText: 'Son parça.', soundCue: 'Müzik -24 dB alçalır; yalnızca derin oda sessizliği', keyframePrompt: 'Vertical 9:16 locked 90-degree overhead flatlay photograph of a nearly completed circular botanical wooden jigsaw puzzle on a rich dark walnut table with a single empty owl-shaped cavity in the center, artisan hand entering cleanly from right holding the final matching wooden owl piece just above the slot, warm golden side light.', motionPrompt: 'Vertical 9:16 locked overhead camera with subtle 3% slow zoom-in: artisan hand enters calmly from the right edge holding the final owl wooden piece, pauses briefly aligned directly above the empty center cavity for tactile anticipation, crisp unwarped wood grain.' },
    { id: 'ig-sc-4', number: 4, title: 'Kilitlenme Anı & Dokunsal Final Tıkı', timecode: '0:15–0:22', durationSec: 7, shotType: 'Aşırı Yakın Plan (ECU)', cameraAngle: '35° Makro Yan Açı', lensSpec: '100mm Macro f/2.8 · ISO 250', cameraMovement: 'Kilitli tripod — kadraj sıfır titreme, tüm hareket parça ve parmak ucunda', fpsShutter: '24fps gerçek zamanlı (ses senkronu için slow-mo yok) · 1/50', lightingSetup: 'Sıcak ana ışık parçanın üst kenarını yalar; alt sağdan 15 cm beyaz köpük kart ile hafif dolgu', blockingAction: 'Baykuş parçası yuvaya tam hizayla iner, net bir "tık" ile sıfıra sıfır oturur. İşaret ve orta parmak yüzeyi yavaşça sağdan sola düzleştirip kadrajdan çıkar.', dialogueOrVo: '(Sessiz — saf ASMR zirve anı)', deliveryTone: 'Doğal fiziksel ses öncelikli', onScreenText: '', soundCue: '0:17.2 zirve: tok, kuru huş ahşap oturma "TIK" sesi (-6 dB) + 0:19 parmak yüzeyi okşama fısıltısı', keyframePrompt: 'Vertical 9:16 ultra-sharp 100mm macro shot of fingertips pressing the final owl-shaped botanical wooden jigsaw piece flush into the completed circular wooden puzzle, crisp laser-cut seam closing seamlessly, warm golden-hour window light skimming matte botanical illustration and 5mm birch wood grain.', motionPrompt: 'Vertical 9:16 locked macro close-up in real time: fingertips lower the final wooden owl puzzle piece cleanly into the cavity until it clicks completely flush, fingers gently glide across the smooth matte finished surface and exit frame gracefully, hyper-realistic physics.' },
    { id: 'ig-sc-5', number: 5, title: 'Tamamlanan Eser, Hediye Kutusu & CTA', timecode: '0:22–0:30', durationSec: 8, shotType: 'Orta Geniş Masa Planı (MWS)', cameraAngle: '35° Yüksek Üç-Çeyrek Açı', lensSpec: '35mm f/2.0 · ISO 160', cameraMovement: 'Yavaş geri çekilme (Pull-Back Reveal) + 10° hafif yukarı yükselme', fpsShutter: '24fps · 1/50', lightingSetup: 'Pencere ışığı masa boyunca uzun şeritler çizer; arka plandaki keten kutu ve seramik vazo sıcak derinlik taşır', blockingAction: 'Tamamlanan daire puzzle kadrajın alt üçte ikisinde parlar; üst üçte birde tipografi ve CTA için temiz koyu ceviz/gölge nefes alanı kalır.', dialogueOrVo: '“Akşamına sakinlik, sevdiğine yıllarca saklanacak bir hediye. Botanik koleksiyon profildeki bağlantıda.”', deliveryTone: 'Sıcak, davetkâr, satış baskısı kurmayan editoryal kapanış', onScreenText: 'Botanik Ahşap Koleksiyonu · Sınırlı Üretim · Link Biyografide', soundCue: 'Sıcak akustik gitar + felt piyano final akoru doğal sönümleme ile biter', keyframePrompt: 'Vertical 9:16 editorial wide studio shot of the fully completed circular botanical wooden jigsaw puzzle centered on a dark walnut table, minimalist linen gift box and ceramic eucalyptus vase softly blurred in background, golden afternoon window light stripes, clean negative space in top third for typography.', motionPrompt: 'Vertical 9:16 serene slow pull-back reveal lifting gently into a 3/4 establishing shot of the completed botanical wooden jigsaw puzzle on a sunlit walnut table beside its linen gift box, subtle dust motes glowing in warm window light, ultra-stable detail.' },
  ],
  photoPlan: [
    { id: 'ig-ph-1', title: 'Hero Kapak — Altın Saat & Baykuş Odaklı', usageSlot: 'Reels Kapağı & Carousel Slayt 1', aspectRatio: '4:5', composition: 'Dairesel puzzle sağ alt 2/3 alanda, dik duran baykuş parçası sol ön alt kesitte; üst %25 temiz tipografi alanı.', lensAndAperture: '85mm f/2.2 · ISO 100 · 1/250', lighting: 'Sol 70° doğal gün batımı pencere ışığı + sağdan siyah bayrak', propsAndSurface: 'Mat koyu ceviz masa, 3 adet ayrık doğa figürü parçası, arka planda keten kutu', retouchNote: 'Ahşap lif ve baskı mikro kontrastı +12 Clarity; sarılar abartılmadan doğal bal tonunda tutulur.', prompt: 'Vertical 4:5 luxury editorial product photograph of circular botanical wooden jigsaw puzzle with standing owl whimsy piece in foreground on dark walnut table, golden hour window light, clean negative space at top, 85mm f/2.2.' },
    { id: 'ig-ph-2', title: 'Makro 5 mm Ahşap Kalınlık & Kesim Kanıtı', usageSlot: 'Carousel Slayt 2 & Reklam Detay', aspectRatio: '4:5', composition: '45° diyagonal hat boyunca 4 figürlü parça (baykuş, yaprak, mantar, tilki) kesim kalınlıkları net görünecek şekilde dizilir.', lensAndAperture: '100mm Macro f/4.0 · ISO 160 · 1/160', lighting: 'Sertliği kırılmış yan ışık (1 stop difüzyon) + beyaz reflektör ile gölge kenar detayı', propsAndSurface: 'Yalın ceviz zemin — dikkat dağıtan prop yok', retouchNote: 'Lazer kesim kenar dokusunda toz/lif temizliği, gerçekçi yanık ahşap kenar rengi korunur.', prompt: 'Vertical 4:5 macro studio photograph showing 5mm thickness and precision laser-cut bevel edges of four botanical wooden puzzle whimsy pieces lined diagonally on matte walnut desk, soft raking sunlight, 100mm macro f/4.' },
    { id: 'ig-ph-3', title: 'Üstten Tamamlanmış Tablo & Ölçek Hissi', usageSlot: 'Carousel Slayt 3 & Statik Feed Post', aspectRatio: '4:5', composition: '90° tam üstten simetrik kadraj; sol altta keten gömlekli el son parçayı tutarken gerçek boyut algısı verir.', lensAndAperture: '50mm f/5.6 · ISO 100 · 1/125', lighting: 'Büyük pencere yan ışığı + karşı taraftan yumuşak dolgu kartı', propsAndSurface: 'Koyu ceviz masa, ham keten gömlek kolu, sıcak seramik çay fincanı köşede', retouchNote: 'Perspektif tam dikleştirilir (lens distorsiyonu 0), tüm illüstrasyon köşeden köşeye keskin.', prompt: 'Vertical 4:5 overhead 90-degree flatlay photograph of completed circular botanical wooden jigsaw puzzle on dark walnut table with natural hand wearing oatmeal linen sleeve placing final piece for scale, ceramic mug in corner, 50mm f/5.6.' },
    { id: 'ig-ph-4', title: 'Hediye Kutusu Açılış & Paketleme Sunumu', usageSlot: 'Carousel Slayt 4 & Story Link Karesi', aspectRatio: '4:5', composition: 'Keten kaplı özel kutu yarı açık, içinde ipek kâğıt ve ahşap parçalar; hediye kartı sağ alt köşede.', lensAndAperture: '50mm f/2.5 · ISO 125 · 1/200', lighting: 'Yumuşak pencere ışığı, kutu içini aydınlatmak için önden 30° beyaz reflektör', propsAndSurface: 'Keten hediye kutusu, pamuk kurdele, kurutulmuş okaliptüs dalı', retouchNote: 'Keten kumaş dokusu korunur, beyazlar patlamadan sıcak krem tonunda dengelenir.', prompt: 'Vertical 4:5 editorial gift presentation photograph of an open linen keepsake box revealing handcrafted botanical wooden puzzle pieces wrapped in tissue paper, dried eucalyptus sprig, dark walnut table, soft morning window light, 50mm f/2.5.' },
  ],
  soundDesign: {
    musicDirection: 'Minimalist organik akustik: ilk 3 saniyede müzik yok (saf foley), 0:03.5’te sıcak felt piyano arpeji yumuşak girer, 0:15’te son parça tıkı için tamamen çekilir, 0:18.5’te akustik gitarla final sıcaklığına yükselir.',
    bpmRange: '74–82 BPM (Sakin nefes ritmi)',
    instruments: 'Yakın kayıt felt piyano, naylon telli akustik gitar, çok hafif sıcak analog pad',
    foleyLayers: [
      { timecode: '0:01.0', sound: 'Baykuş ahşap parçasının ceviz masadan kalkış sürtünmesi', micNote: 'Small-diaphragm condenser 12 cm yakın, 120 Hz HPF', levelDb: '-11 dB' },
      { timecode: '0:05.8', sound: 'İki 5 mm huş parçanın avuç içinde hafif çarpma tıkırtısı', micNote: 'Cardioid condenser 15 cm, doğal oda yankısı', levelDb: '-12 dB' },
      { timecode: '0:17.2', sound: 'Son parçanın yuvaya net kilitlenme "TIK" zirve sesi', micNote: 'Çift kayıt: yakın condenser + masa altı contact mic katmanı', levelDb: '-6 dB (Peak)' },
      { timecode: '0:19.0', sound: 'Parmak ucunun mat ahşap yüzeyde gezme fısıltısı', micNote: 'Yüksek gain, 6 kHz hafif hava (air) dokunuşu +2 dB', levelDb: '-14 dB' },
    ],
    mixTargetLufs: '-14 LUFS Integrated · True Peak -1.0 dBTP (Instagram Reels standardı)',
    dialogueDucking: 'Dış ses (VO) aktifken müzik -16 dB sidechain (attack 40ms, release 320ms) ile nefes alır.',
    transitionSfx: 'Yapay "whoosh" efektleri kullanılmaz; sahne geçişleri 0.3 sn önceden giren doğal ahşap sesleri (J-cut) ile bağlanır.',
  },
  postProduction: {
    editingRhythm: 'İlk kesme 0:02.0’de (parça kalkarken), ardından uzun nefesli sinematik kesmeler (4–7 sn). Her kesme el hareketinin doğal ivme noktasında (cut on action) yapılır.',
    transitionStyle: 'Sıfır yapay zoom/spin geçişi. Yalnızca temiz düz kesme (hard cut) ve 0:03.7 ile 0:21.7’de 6 karelik ses öncelikli J-cut.',
    speedRamps: 'Sahne 1 (0:00–0:04) %40 ağır çekim (60fps -> 24fps); Sahne 4 (0:15–0:22) kesinlikle %100 gerçek zamanlı bırakılır ki ahşap "tık" sesi doğallığını korusun.',
    colorGradingLut: 'Kodak 2383 Warm D60 Film Print Emulation (%35 yoğunluk)',
    colorNotes: 'Gölgelerde çok hafif sıcak kahve/kömür tonu, orta tonlarda huş ahşabının kremsi doğallığı ve adaçayı yeşili (#6C8263) doygunluğu +6; ten/el tonları vektörskop cilt hattında sabitlenir. %8 ince 35mm film greni.',
    typographyAndSafeZone: 'Alt %22 (Reels açıklama alanı) ve sağ %14 (beğeni/yorum ikonları) kesinlikle boş bırakılır. Ekran yazıları üst-orta güvenli alanda, temiz Plus Jakarta Sans Medium 38pt, %85 beyaz + ince gölge.',
    vfxAndMotionGraphics: 'Yalnızca 0:27’de 12 karelik yumuşak opaklık geçişiyle marka logosu ve alt satır CTA belirir; parlama veya zıplayan ikon animasyonu yok.',
    exportSpecs: '1080×1920 (9:16) · 24fps · H.264 High Profile · 20 Mbps VBR 2-Pass · Rec.709 · AAC 48kHz 320kbps Stereo',
  },
  deliverables: {
    adVariants: [
      { label: 'Varyant A — ASMR & Duyusal Kanca', angle: 'Ekran yorgunluğu / dijital detoks arayan kitle', hook: 'Telefonu 30 saniyeliğine unut: 5 mm ahşap baykuş parçasının yerine oturuşunu dinle.', primaryText: 'Akşamları ekrana bakmadan zihnini dinlendiren bir ritüel. 500 parçalık Botanik Ahşap Puzzle, sıradan karton yerine 5 mm lazer kesim huş ağacından ve 24 gizli doğa figüründen oluşur. Tamamlandığında duvarda veya masada sergilenen kalıcı bir tasarım objesi.', headline: '5 mm Lazer Kesim Botanik Ahşap Puzzle', cta: 'Koleksiyonu İncele' },
      { label: 'Varyant B — Hediye & Farklılaşma Kancası', angle: 'Özel tasarım hediye arayan alıcılar', hook: '“Her şeyi var, ne alacağım?” diyenler için kutusu açıldığı an şaşırtan tek hediye.', primaryText: 'Ham keten hediye kutusu, mis gibi ahşap dokusu ve içinden çıkan 24 gizli hayvan-bitki figürü. Standart hediyeler yerine hafta sonu keyfine ve kalıcı bir anıya dönüşen el yapımı Botanik Koleksiyonu şimdi sınırlı stokta.', headline: 'Unutulmayan Tasarım Hediye — Keten Kutulu', cta: 'Hediye Seçeneklerini Gör' },
      { label: 'Varyant C — Zanaat & Detay Kanıtı', angle: 'Kalite ve malzeme hassasiyeti yüksek tasarım takipçileri', hook: 'Karton değil, 5 mm gerçek huş ağacı: yakından bakınca farkı ilk saniyede anlıyorsun.', primaryText: 'Parlama yapmayan mat botanik baskı, keskin lazer kesim kilit uyumu ve her parçada farklı bir organik siluet. Botanik 500 Parça serisini yakından incele.', headline: 'El Yapımı Ahşap Zanaat — Botanik Seri', cta: 'Şimdi Keşfet' },
    ],
    postPlan: {
      format: '5 Slaytlık Yüksek Kaydetmeli Editoryal Carousel (4:5)',
      slides: [
        { slideNo: 1, visual: 'Fotoğraf 1 (Hero Altın Saat + dik duran baykuş parçası)', headline: 'Ekranı kapatıp masaya döneceğin 30 dakika.', body: 'Karton değil: 5 mm lazer kesim Botanik Ahşap Puzzle.' },
        { slideNo: 2, visual: 'Fotoğraf 2 (Makro 4 figürlü parça yan yana)', headline: 'Her parça aynı değil — içinde 24 gizli figür var.', body: 'Baykuş, eğrelti otu, orman mantarı ve yaprak siluetleri her adımda sürpriz yaratır.' },
        { slideNo: 3, visual: 'Fotoğraf 3 (Üstten tam kadraj + el ölçeği)', headline: 'Bittiğinde kutuya değil, yaşam alanına yakışır.', body: 'Parlama yapmayan mat baskı dokusuyla doğal ışıkta tablo gibi görünür.' },
        { slideNo: 4, visual: 'Fotoğraf 4 (Açık ham keten hediye kutusu)', headline: 'Paketlenmeye bile hazır hediye deneyimi.', body: 'Özel ham keten saklama kutusu ve hediye not kartıyla gönderilir.' },
        { slideNo: 5, visual: 'Sıcak gün batımı masa geneli + sade tipografi kapanışı', headline: 'Bu hafta sonu hangi parçadan başlamak istersin?', body: 'Sınırlı üretim Botanik seri biyografideki bağlantıda. Kaydetmeyi unutma.' },
      ],
      caption: 'Akşam 21.00’de ekranı bırakıp masada gerçek bir şeye dokunmak gibisi yok.\n\nBotanik 500 Parça serisini sıradan karton yapbozlardan ayıran 3 detay:\n1. 5 mm lazer kesim doğal huş ağacı — her kilitlenmede net ve tatmin edici ahşap dokusu.\n2. İçine gizlenmiş 24 özgün orman figürü (baykuş, mantar, eğrelti otu).\n3. Yansımasız mat baskı ve ham keten saklama kutusu.\n\nBu hafta sonu birlikte yapmak istediğin kişiyi yoruma etiketle veya hediye listen için kaydet.',
      hashtags: ['#ahsappuzzle', '#botanikpuzzle', '#tasarimhediye', '#elimalati', '#dijitaldetoks', '#woodenjigsaw', '#slowliving', '#evdekorasyonu'],
    },
    storySequence: [
      { frameNo: 1, goal: 'Merak & İlk Etkileşim', visualAction: 'Baykuş parçasını gün ışığında 3 sn döndüren dikey b-roll video', overlayText: 'Sence bu 500 parçalık puzzle’ın içinde kaç tane gizli doğa figürü var?', interactiveSticker: 'Anket: "10 tane" / "24 tane (Doğru)"' },
      { frameNo: 2, goal: 'Doku & Ses Kanıtı (ASMR)', visualAction: 'Sahne 4’ün ham 4 saniyelik kilitlenme klibi — sesi aç ikonuyla', overlayText: 'Sesi aç: 5 mm huş ahşabın o tatmin edici oturma sesi.', interactiveSticker: 'Emoji Kaydırıcı (Memnuniyet Barı)' },
      { frameNo: 3, goal: 'Paketleme & Hediye Algısı', visualAction: 'Fotoğraf 4 — açık ham keten kutu yakın planı', overlayText: 'Kendine akşam ritüeli ya da “ne alsam?” derdini bitiren hediye.', interactiveSticker: 'Anket: "Kendime alırım" / "Hediye ederim"' },
      { frameNo: 4, goal: 'Soru-Cevap & Güven', visualAction: 'Üstten tamamlanmış tablo fotoğrafı (hafif sıcak karartmalı zemin)', overlayText: 'Kargo, parça sayısı veya çerçeveleme hakkında merak ettiğin her şeyi sor.', interactiveSticker: 'Soru Kutusu (Q&A Sticker)' },
      { frameNo: 5, goal: 'Doğrudan Dönüşüm (CTA)', visualAction: 'Hero kapak fotoğrafı + sınırlı parti stok notu', overlayText: 'Botanik 500 Parça serisi sınırlı üretimle yayında.', interactiveSticker: 'Link Sticker: "Botanik Seriyi İncele →"' },
    ],
    platformExtra: {
      sectionTitle: 'Instagram Yayın Takvimi & Algoritma Notları',
      items: [
        { label: 'Yayın Sırası (72 Saat Kuralı)', detail: '1. Gün 19:30 Ana Reels → 2. Gün 12:30 5 Kare Story (Reels’i paylaşarak) → 3. Gün 18:30 5 Slayt Carousel Post.' },
        { label: 'İlk 60 Dakika Yorum Kancası', detail: 'Reels yayınlandıktan 2 dk sonra sabitlenmiş yorum bırak: “İçindeki 24 gizli figürden ilk hangisini fark ettin? 👇”' },
        { label: 'Profil Izgara Uyumu', detail: 'Reels kapağında 4:5 özel Hero fotoğrafını kullan; koyu ceviz zemin profil ızgarasında tutarlı editoryal ritim sağlar.' },
      ],
    },
  },
};

export const SEED_YOUTUBE_BOTANICAL_BIBLE: PlatformProductionBible = {
  platformId: 'youtube', generatedAt: '2026-11-29T10:35:00.000Z',
  projectTitle: 'Botanik 500 Parça — Makro ASMR & Altın Saat',
  campaignTitle: 'Bir Ahşap Puzzle Nasıl Tasarlanır? — 7 Dakikalık Mini Belgesel & 3 Shorts',
  summary: 'Atölye zanaatını, lazer kesim hassasiyetini ve tamamlanma ritüelini 16:9 sinematik belgesel formatında anlatan 7 dakikalık ana YouTube bölümü, A/B kamera kurulumu, 3 dikey Shorts kesiti ve tıklama odaklı thumbnail çekim planı.',
  direction: {
    creativeTreatment: 'İzleyiciye ürün satmak yerine bir tasarım objesinin arkasındaki düşünceyi ve emeği yaşatıyoruz. İlk 25 saniyede "neden 500 parçalık bir ahşap yapbozu tamamlamak 1 saatlik ekran süresinden daha fazla dopamin veriyor?" sorusuyla belgesel açılır; ardından 6 bölümlük sakin ama sürükleyici bir anlatı akar.',
    visualStyle: '16:9 anamorfik hisli geniş masa kompozisyonları, pencere ışığıyla şekillenen sıcak zanaat atölyesi derinliği ve keskin makro cutaway planlar.',
    colorTemperature: '5000K Gün Işığı Ana + 3200K Arka Plan Sıcak Masa Lambası (Sıcak/Doğal Derinlik)',
    pacingNote: '0:00–0:25 yüksek meraklı açılış (3 sn ortalama kesme), ana bölümlerde 6–9 sn nefesli belgesel ritmi + her 90 saniyede bir görsel pattern-interrupt (makro cutaway / ses değişimi).',
    targetAudience: 'Tasarım belgeselleri, zanaat videoları, cozy desk setup ve analog hobi içerikleri izleyen 24–45 yaş YouTube izleyicisi.',
    coreMessage: 'İyi tasarlanmış fiziksel bir obje, gürültülü dünyada zihni yavaşlatmanın en zarif yoludur.',
    keyHook: '500 parçalık tek bir ahşap dairenin içinde 24 gizli figür saklamak 4 ay sürdü — son parça oturduğunda neden herkes susuyor?',
    formatDeliverables: ['1x 7 dk 16:9 Ana Mini Belgesel (4K 24fps)', '3x 9:16 YouTube Shorts Kesiti (30–40 sn)', '3x A/B Test Thumbnail Fotoğraf Konsepti (16:9)', 'Tam Bölüm Zaman Damgaları & Açıklama SEO Paketi'],
  },
  castingAndWardrobe: {
    talentProfile: 'Marka kurucusu veya sakin diksiyonlu 30–38 yaş zanaatkar/anlatıcı. Kameraya konuşurken doğal göz teması kurar, masada çalışırken tamamen ürüne odaklanır.',
    actingDirection: 'A-Cam röportaj planlarında acele etmeden, sanki atölyeye gelen bir misafire kahve eşliğinde anlatıyormuş gibi konuşur. B-Cam makro çekimlerde tüm hareketler yavaş ve sessizdir.',
    wardrobeSpecs: 'Kömür gri veya koyu zeytin yeşili mat pamuk overshirt/atölye ceketi (#2E352D), içinde kırık beyaz dokulu tişört. İnce çizgili veya moiré yapacak desenler yasak.',
    hairMakeupHands: 'Alın ve burun parlaması için şeffaf mat pudra; eller temiz ve doğal, makro çekimler için nötr mat görünüm.',
    avoidList: 'Büyük marka logoları, hışırtı yapan naylon kumaşlar (yaka mikrofonunu bozar), parlak gözlük yansıması.',
    setDesignAndProps: [
      { item: 'Geniş Koyu Ceviz Atölye Masası', placement: 'Ön ve orta plan (A-Cam 3/4 açı, B-Cam overhead)', purpose: 'Tüm hikâyenin geçtiği ana sahne' },
      { item: 'Ham İllüstrasyon Eskizleri & Renk Numune Kartları', placement: 'Masanın sol arka köşesi', purpose: 'Tasarım sürecinin gerçek emeğini görsel kanıt olarak sunmak' },
      { item: 'Pirinç Masa Lambası (3200K Sıcak Ampul)', placement: 'Arka raf 1.8 m geride (bokeh nokta ışığı)', purpose: 'Karanlık arka planda sinematik derinlik ve sıcaklık katmak' },
    ],
  },
  scenes: [
    { id: 'yt-sc-1', number: 1, title: 'Cold Open — Son Parça Sesi & Soru', timecode: '0:00–0:25', durationSec: 25, shotType: 'Makro (ECU) → Orta Plan (MS) Kurgu', cameraAngle: '35° Makro + Göz Hizası A-Cam', lensSpec: '85mm Macro f/2.0 & 35mm f/1.8 · ISO 200', cameraMovement: 'Yavaş push-in (0:00–0:10) ardından kilitli göz hizası anlatım', fpsShutter: '24fps · 1/50', lightingSetup: 'Sol 45° 120cm Octabox (5000K) key light + arka sağdan saç/omuz ayrım ışığı (hair light)', blockingAction: 'İlk 8 saniyede yalnızca 3 farklı figürlü parçanın lazer kesim detayı ve tek bir oturma sesi; ardından anlatıcı masada başını kaldırıp izleyiciye bakar.', dialogueOrVo: '“Günde ortalama dört saat cam bir ekrana dokunuyoruz. Peki neden 5 milimetrelik tek bir ahşap parçanın yerine oturduğu o an, insanı bir anda susturuyor?”', deliveryTone: 'Belgesel anlatıcı sıcaklığı, ölçülü merak', onScreenText: 'Bölüm 01 · Dokunsal Sessizlik', soundCue: '0:04 keskin ahşap tıkı + 0:09 sıcak çello pizzicato girişi', keyframePrompt: 'Cinematic 16:9 widescreen documentary still of a craftsperson seated at a dark walnut workshop table with a botanical wooden jigsaw puzzle, soft golden side window light, warm tungsten desk lamp glowing in deep bokeh background, 35mm f/1.8 lens, Kodak film color grading.', motionPrompt: 'Cinematic 16:9 slow dolly-in across a dark walnut artisan desk toward intricate botanical wooden puzzle pieces, warm sunlight striping across matte wood grain, tranquil documentary camera rhythm.' },
    { id: 'yt-sc-2', number: 2, title: 'Tasarım & 24 Gizli Figürün Mimarisi', timecode: '0:25–2:00', durationSec: 95, shotType: '90° Overhead + 50mm Cutaway', cameraAngle: 'Tam Üstten B-Cam & 45° Yan Detay', lensSpec: '35mm f/2.8 (Overhead) · 85mm f/2.8 (Detay)', cameraMovement: 'Üstten sabit + elde kontrollü 15° kaydırma cutaway’leri', fpsShutter: '24fps · 1/50', lightingSetup: 'Diffused yan ana ışık, eskiz kâğıtlarında parlama olmaması için 45° açı', blockingAction: 'Anlatıcı elindeki botanik eskiz çizimini masa üzerine açar, ardından ahşap baykuş ve eğrelti otu parçalarını çizimdeki gerçek karşılıklarının yanına koyar.', dialogueOrVo: '“Klasik puzzle’lar aynı grid şablonunu tekrarlar. Biz her figürü illüstrasyonun doğal akışına göre elle çizdik; baykuş tam merkeze, yapraklar dış halkaya kilitleniyor.”', deliveryTone: 'Bilgilendirici, tutkulu ama abartısız', onScreenText: '24 Özel Kesim Figür · 0.1 mm Lazer Hassasiyeti', soundCue: 'Kâğıt açılma hışırtısı + ahşap parçaların masa üzerinde tek tek dizilme ritmi', keyframePrompt: 'Cinematic 16:9 overhead flatlay documentary shot comparing hand-drawn botanical sketch paper beside laser-cut wooden owl and fern puzzle pieces on a dark walnut studio workbench, warm natural daylight.', motionPrompt: 'Cinematic 16:9 overhead gentle lateral pan revealing botanical pencil sketches transitioning seamlessly into finished 5mm laser-cut birch wooden puzzle pieces laid out symmetrically.' },
    { id: 'yt-sc-3', number: 3, title: 'Malzeme Testi: Karton vs 5 mm Huş Ahşap', timecode: '2:00–3:45', durationSec: 105, shotType: 'Yakın Karşılaştırma Planı (CU)', cameraAngle: '20° Alçak Masa Açısı', lensSpec: '100mm Macro f/4.0 · ISO 250', cameraMovement: 'Kilitli tripod — kadrajın solunda ince karton, sağında 5 mm huş ahşap parça', fpsShutter: '60fps (parça düşme anında slow-mo) + 24fps', lightingSetup: 'Yan raking light ile 5 mm kalınlık gölgesini belirginleştirme', blockingAction: 'İki parça yan yana masaya bırakılır (ses farkı duyulur); ardından mat baskı yüzeyi pencere ışığına doğru eğilerek sıfır parlama kanıtlanır.', dialogueOrVo: '“Farkı gözünle değil önce kulağınla duyarsın. İnce karton sesiyle 5 milimetre huş ağacının tok ağırlığı arasında tamamen başka bir deneyim var.”', deliveryTone: 'Net, kanıta dayalı, objektif', onScreenText: 'Kalınlık · Mat Baskı · Kilit Direnci', soundCue: 'Sol/sağ stereo karşılaştırma: kuru karton tıkı vs tok huş ahşap sesi', keyframePrompt: 'Cinematic 16:9 macro side-by-side comparison shot on a dark walnut desk showing 5mm thick laser-cut birch wood puzzle piece standing upright with crisp wood layers illuminated by golden raking sunlight, shallow depth of field.', motionPrompt: 'Cinematic 16:9 slow-motion 100mm macro shot of a 5mm birch wooden puzzle piece gently landing on matte dark walnut desk with crisp tactile stability, warm sunlight grazing the beveled edges.' },
    { id: 'yt-sc-4', number: 4, title: 'Kesintisiz 90 Saniye Meditatif Kurulum (ASMR Bölümü)', timecode: '3:45–5:20', durationSec: 95, shotType: 'Zaman Atlamalı + Gerçek Zamanlı Makro', cameraAngle: '90° Overhead + 45° Yan Takip', lensSpec: '35mm f/2.8 & 85mm f/2.0', cameraMovement: 'Yavaş slider geçişleri ve ritmik parçadan parçaya kesmeler', fpsShutter: '24fps · 1/50', lightingSetup: 'Gün batımına doğru ışık sıcaklığı hafifçe derinleşir (zamanın akışı hissi)', blockingAction: 'Dış ses 90 saniyeliğine susar; izleyici yalnızca ellerin sakin ritmini, çerçevenin kapanışını ve son baykuş parçasının yerine kilitlenişini izler.', dialogueOrVo: '(Saf sinematik ASMR sekansı — konuşma yok)', deliveryTone: 'Tamamen görsel ve işitsel akış', onScreenText: 'Sessiz Kurulum Sekansı · Kulaklık Önerilir', soundCue: 'Sadece doğal parça foley katmanları + çok hafif uzak yağmur/oda ambiyansı', keyframePrompt: 'Cinematic 16:9 warm golden-hour studio shot of calm hands assembling the center of a circular botanical wooden jigsaw puzzle on a dark walnut table, ceramic teacup steaming softly in background, rich shadows.', motionPrompt: 'Cinematic 16:9 smooth slider move capturing unhurried human hands fitting three interlocking botanical wooden puzzle pieces flush into place during golden hour, authentic micro shadows.' },
    { id: 'yt-sc-5', number: 5, title: 'Keten Kutu, Sergileme & Kapanış Daveti', timecode: '5:20–6:40', durationSec: 80, shotType: 'Geniş Kurulum (WS) → Orta Yakın (MCU)', cameraAngle: 'Göz Hizası & Yüksek 3/4 Genel', lensSpec: '35mm f/2.0 · ISO 160', cameraMovement: 'Yavaş geri açılan final dolly hareketi', fpsShutter: '24fps · 1/50', lightingSetup: 'Sıcak akşamüstü ışığı + arka pirinç lamba dengesi', blockingAction: 'Tamamlanan puzzle duvar çerçevesi örneğinin ve ham keten hediye kutusunun yanında gösterilir; anlatıcı yorum sorusuyla videoyu kapatır.', dialogueOrVo: '“Bittiğinde kutuya kaldırmak zorunda değilsin. Eğer senin de akşamları ekranı kapatıp döndüğün bir analog ritüelin varsa yorumlarda paylaş — Botanik serinin tüm detaylarını açıklamaya bıraktım.”', deliveryTone: 'Samimi, topluluk odaklı, sakin kapanış', onScreenText: 'Botanik 500 Parça Koleksiyonu · Açıklamada', soundCue: 'Akustik gitar + sıcak yaylı final akoru 4 saniyede sönümlenir', keyframePrompt: 'Cinematic 16:9 wide establishing shot of completed botanical wooden jigsaw puzzle resting beside its engraved linen gift box on a sunlit walnut studio table, warm brass desk lamp in bokeh background.', motionPrompt: 'Cinematic 16:9 tranquil pull-back dolly revealing the completed botanical wooden jigsaw puzzle and linen keepsake box in a warm sunlit craft studio, gentle light shift, timeless documentary ending.' },
  ],
  photoPlan: [
    { id: 'yt-ph-1', title: 'Thumbnail Konsept A — Baykuş Parçası + El Kontrastı', usageSlot: 'Ana YouTube Thumbnail (16:9)', aspectRatio: '16:9', composition: 'Sağda büyük ve net baykuş figürü (parmak ucunda), solda hafif bulanık tamamlanmış daire ve üst-sol köşede en fazla 3 kelimelik metin boşluğu.', lensAndAperture: '50mm f/2.0 · ISO 100 · 1/320', lighting: 'Yüksek kontrastlı altın yan ışık — küçük mobil ekranda bile siluet anında okunur', propsAndSurface: 'Koyu ceviz zemin, sıcak kenar ışığı', retouchNote: 'Küçük ekranda okunurluk için baykuş kenarına +15 mikro kontrast ve +8 sıcaklık.', prompt: 'Widescreen 16:9 high-impact YouTube thumbnail photograph: dramatic macro close-up of artisan fingers holding a laser-cut wooden owl puzzle piece on right third with completed botanical puzzle softly blurred on left, crisp golden rim light, dark walnut background, no text.' },
    { id: 'yt-ph-2', title: 'Thumbnail Konsept B — 5 mm Kalınlık Split Karşılaştırma', usageSlot: 'A/B Test Thumbnail (16:9)', aspectRatio: '16:9', composition: 'İkiye bölünmüş masa kadrajı: sol tarafta ince sıradan karton, sağ tarafta altın ışıkta parlayan 5 mm ahşap figür.', lensAndAperture: '85mm Macro f/2.8 · ISO 100', lighting: 'Sol taraf soğuk nötr, sağ taraf sıcak altın saat ışığı', propsAndSurface: 'Mat ceviz masa, keskin orta ayırım', retouchNote: 'İki taraf arasındaki renk sıcaklığı farkı doğal ama ilk bakışta seçilebilir olmalı.', prompt: 'Widescreen 16:9 split lighting studio comparison photograph on dark walnut wood contrasting a thin flat cardboard puzzle piece on left in cool shade versus a thick 5mm laser-cut botanical wooden owl piece in warm golden light on right, 85mm macro.' },
  ],
  soundDesign: {
    musicDirection: 'Sinematik indie-belgesel (Nils Frahm / Ólafur Arnalds esintili): konuşma bölümlerinde minimal nabız, 3:45–5:20 ASMR bölümünde tamamen susarak sahneyi saf ahşap seslerine bırakır.',
    bpmRange: '70–84 BPM', instruments: 'Felt piyano, solo çello pizzicato, yumuşak akustik gitar, ince oda ambiyansı',
    foleyLayers: [
      { timecode: '0:04.0', sound: 'Açılış tekil ahşap kilitlenme sesi', micNote: 'Boom shotgun (MKH 416) 25 cm üstten', levelDb: '-8 dB' },
      { timecode: '2:18.0', sound: 'Karton vs 5 mm huş masa bırakış karşılaştırması', micNote: 'Stereo çift condenser — ham, kompresörsüz dinamik fark', levelDb: '-9 dB' },
      { timecode: '4:42.0', sound: 'ASMR sekansı final parça oturma sesi', micNote: 'Yakın condenser + hafif 1.2s doğal oda ambiyansı', levelDb: '-6 dB' },
    ],
    mixTargetLufs: '-14 LUFS Integrated · Diyalog -12 / -6 dB Peak (YouTube standart)',
    dialogueDucking: 'Anlatıcı konuşurken müzik -20 dB bandında kalır; nefes aralarında -14 dB’ye yükselir.',
    transitionSfx: 'Bölüm başlıklarında yumuşak organik ahşap dokunuş + 0.5 sn düşük frekans nefes geçişi.',
  },
  postProduction: {
    editingRhythm: 'Konuşma bölümlerinde her 6–8 saniyede bir A-Cam ↔ B-Cam/Makro geçişi; ASMR bölümünde daha uzun 10–12 saniyelik meditatif planlar.',
    transitionStyle: 'Temiz L-cut / J-cut ses köprüleri; 5 bölüm arasında 18 karelik siyah nefes + tipografik bölüm kartı.',
    speedRamps: 'Yalnızca malzeme testi düşüşünde (%40 slow-mo) ve montaj hızlandırmasında (%250, 2 sn).',
    colorGradingLut: 'FilmConvert Nitrate Kodak 5207 250D (%40) + Özel Sıcak Gölge Eğrisi',
    colorNotes: 'A-Cam ve B-Cam renk kartıyla eşleştirilir; ceviz masa tonları koyu çikolata çizgisinde sabit tutulur.',
    typographyAndSafeZone: '16:9 sol-alt üçte birde temiz Bricolage Grotesque bölüm başlıkları; alt %10 YouTube ilerleme çubuğu için boş.',
    vfxAndMotionGraphics: 'Bölüm 2’de lazer kesim çizgisini gösteren 1.5 saniyelik ince krem renkli çizgi overlay (track matte).',
    exportSpecs: '3840×2160 (4K UHD) · 24fps · H.264/ProRes 422 · 45 Mbps · Rec.709 · 48kHz 24-bit PCM/AAC',
  },
  deliverables: {
    adVariants: [{ label: 'YouTube In-Stream 15 sn (Skippable Öncesi Kanca)', angle: '5. saniyede atlamayı engelleyen ses + görsel kanıt', hook: 'İlk 5 saniye konuşma yok — sadece 5 mm ahşap baykuşun lazer kesim oturma sesi ve "Karton değil." yazısı.', primaryText: 'Ekran yorgunluğuna son veren 5 mm lazer kesim Botanik Ahşap Puzzle koleksiyonunu keşfet.', headline: '24 Gizli Figürlü Ahşap Puzzle', cta: 'Koleksiyonu Gör' }],
    postPlan: {
      format: 'YouTube Topluluk Gönderisi + 3 Shorts Kesit Planı',
      slides: [
        { slideNo: 1, visual: 'Shorts 1 (0:00–0:28): Karton vs 5 mm Huş ses & kalınlık testi', headline: 'Karton ile 5 mm huş ağacı arasındaki ses farkı', body: 'Bölüm 3’ten dikey 9:16 kesit — açıklamadan ana belgesele yönlendirir.' },
        { slideNo: 2, visual: 'Shorts 2 (0:00–0:32): 24 gizli figürden en zor 3 tanesini bul', headline: 'Bu 3 figürü 5 saniyede bulabilir misin?', body: 'Etkileşim ve yorum odaklı Shorts kesiti.' },
        { slideNo: 3, visual: 'Shorts 3 (0:00–0:25): Saf ASMR son 4 parça kapanışı', headline: 'Konuşma yok, sadece ahşap sesi.', body: 'Yüksek tamamlama oranlı ASMR Shorts.' },
      ],
      caption: 'Bir ahşap puzzle tasarlamak neden 4 ay sürer? Eskiz aşamasından 24 gizli doğa figürünün lazer kesimine ve 90 saniyelik kesintisiz ASMR kurulumuna kadar tüm hikâyeyi bu mini belgeselde anlattık.\n\n00:00 Dokunsal Sessizlik\n00:25 24 Gizli Figürün Tasarımı\n02:00 Karton vs 5 mm Huş Testi\n03:45 90 sn Saf ASMR Kurulumu\n05:20 Keten Kutu & Sergileme',
      hashtags: ['#ahşappuzzle', '#tasarım', '#zanaat', '#asmr', '#minibelgesel'],
    },
    storySequence: [
      { frameNo: 1, goal: 'Belgesel Duyurusu', visualAction: 'Atölye kamera kurulumu kamera arkası (BTS) karesi', overlayText: 'Yeni 7 dakikalık atölye belgeselimiz yayında.', interactiveSticker: 'YouTube Video Linki' },
      { frameNo: 2, goal: 'Topluluk Anketi', visualAction: 'Thumbnail A vs Thumbnail B yan yana', overlayText: 'Bir sonraki videoda hangi temayı tasarlayalım?', interactiveSticker: 'Anket: "Gece Gökyüzü" / "Japon Bahçesi"' },
    ],
    platformExtra: {
      sectionTitle: 'YouTube Bölüm Zaman Damgaları & SEO Başlık A/B Listesi',
      items: [
        { label: 'Başlık A (Merak & Hikâye)', detail: '500 Parçalık Ahşap Puzzle’ın İçine 24 Gizli Figür Saklamak (4 Aylık Tasarım Süreci)' },
        { label: 'Başlık B (ASMR & Zanaat)', detail: 'Karton Değil, 5 mm Huş Ağacı: El Yapımı Botanik Puzzle Nasıl Üretiliyor?' },
        { label: 'Bölüm Zaman Damgaları', detail: '00:00 Açılış · 00:25 24 Gizli Figür · 02:00 Karton vs Ahşap Testi · 03:45 Saf ASMR Kurulumu · 05:20 Paketleme' },
      ],
    },
  },
};

export function getSeedBlueprintsForProject(projectId: string): Partial<Record<PlatformId, PlatformProductionBible>> {
  if (projectId === 'PRJ-001' || projectId === 'PRJ-003') {
    return { instagram: SEED_INSTAGRAM_BOTANICAL_BIBLE, youtube: SEED_YOUTUBE_BOTANICAL_BIBLE };
  }
  return {
    instagram: {
      ...SEED_INSTAGRAM_BOTANICAL_BIBLE,
      projectTitle: 'Kedi Kütüphanesi 1000 Parça — Kış Hediye Hikâyesi',
      campaignTitle: 'Sıcak Abajur Altında Kedi Kütüphanesi — Instagram Kampanya İncili',
    },
  };
}
