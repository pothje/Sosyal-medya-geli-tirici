import type { StudioProject, StudioScene } from './studioEngine';
import { CAMERA_ANGLE_META, VIDEO_ENGINE_META } from './studioEngine';
import {
  type ProjectVoiceProfile,
  buildVoiceDirectiveBlock,
  getVoiceTonePresetMeta,
  resolveProjectVoiceProfile,
} from './studioVoiceProfile';

export type StudioSubAgentId = 'sanat_set' | 'goruntu_kamera' | 'isik_renk' | 'kurgu_hareket' | 'ses_foley' | 'master_prompt';

export interface StudioSubAgentMeta {
  id: StudioSubAgentId;
  step: number;
  name: string;
  shortName: string;
  roleTitle: string;
  specialty: string;
  handoffReceives: string;
  handoffDelivers: string;
}

export interface SubAgentSpecItem { label: string; value: string; }

export interface SubAgentRunOutput {
  agentId: StudioSubAgentId;
  summary: string;
  specs: SubAgentSpecItem[];
  promptDirectives: string;
  continuityLocks: string[];
  completedAt: string;
  model?: string;
}

export interface MasterPromptPack {
  firstFramePrompt: string;
  videoMotionPrompt: string;
  audioPrompt: string;
  negativePrompt: string;
  targetModelNotes: string;
  qaChecklist: string[];
}

export interface SceneStudioPipeline {
  themeBrief: string;
  agents: Partial<Record<StudioSubAgentId, SubAgentRunOutput>>;
  masterPack: MasterPromptPack | null;
  updatedAt: string;
}

export const STUDIO_SUBAGENT_CATALOG: StudioSubAgentMeta[] = [
  { id: 'sanat_set', step: 1, name: 'Sanat Yönetmeni & Set Tasarımı', shortName: 'Sanat & Set', roleTitle: 'Production Designer', specialty: 'Malzeme fiziği, zemin dokusu, prop katmanları, el/kostüm ve renk sürekliliği', handoffReceives: 'Ürün fotoğrafı & sahne teması', handoffDelivers: 'Kilitli set geometrisi, malzeme dokusu ve prop listesi' },
  { id: 'goruntu_kamera', step: 2, name: 'Görüntü Yönetmeni (DOP & Optik)', shortName: 'Kamera & Optik', roleTitle: 'Director of Photography', specialty: 'Sinema lensi, odak düzlemi, kadraj matematiği, diyafram ve fiziksel rig hareketi', handoffReceives: 'Sanat & Set katmanları', handoffDelivers: 'Lens mm/T-stop, kadraj oranı, odak kaydırma ve kamera vektörü' },
  { id: 'isik_renk', step: 3, name: 'Işık Şefi (Gaffer) & Colorist', shortName: 'Işık & Renk', roleTitle: 'Gaffer & Colorist', specialty: 'Key/fill/rim ışık oranı, Kelvin sıcaklığı, yüzey yansıma kontrolü ve filmik LUT', handoffReceives: 'Set dokusu + DOP optik planı', handoffDelivers: 'Işık şeması, kontrast oranı, gölge yoğunluğu ve renk profili' },
  { id: 'kurgu_hareket', step: 4, name: 'Hareket Yönetmeni & Kurgu Uzmanı', shortName: 'Hareket & Kurgu', roleTitle: 'Motion & Edit Director', specialty: 'Saniye saniye mikro-beat koreografisi, katı cisim fiziği ve AI video stabilite kuralları', handoffReceives: 'Set + Kamera + Işık kilitleri', handoffDelivers: 'Zaman damgalı hareket akışı, fizik kısıtları ve geçiş kesmesi' },
  { id: 'ses_foley', step: 5, name: 'Ses Tasarımcısı & Foley Sanatçısı', shortName: 'Ses & Foley', roleTitle: 'Sound & Foley Designer', specialty: 'Yakın mikrofon temas foleyleri, oda tınısı, ASMR frekans dengesi ve sessizlik draması', handoffReceives: 'Mikro-beat hareket zamanlaması', handoffDelivers: 'Katmanlı ses tasarımı, foley zamanlaması ve ses üretim promptu' },
  { id: 'master_prompt', step: 6, name: 'Baş Prompt Mimarı (Final Sentez)', shortName: 'Master Prompt', roleTitle: 'Master Prompt Architect', specialty: '5 branşın kilitlerini Wan 2.1, Kling, Veo, Runway ve Higgsfield için sinematik prompta çevirir', handoffReceives: 'Tüm 5 uzman branşın kilitli teknik çıktıları', handoffDelivers: 'Üretime hazır İlk Kare, I2V Hareket, Ses ve Negatif Master Promptlar' },
];

const VALID_AGENT_IDS = new Set<string>(STUDIO_SUBAGENT_CATALOG.map((a) => a.id));
export const isValidSubAgentId = (value: unknown): value is StudioSubAgentId => typeof value === 'string' && VALID_AGENT_IDS.has(value);
export const getSubAgentMeta = (agentId: StudioSubAgentId): StudioSubAgentMeta => STUDIO_SUBAGENT_CATALOG.find((a) => a.id === agentId) ?? STUDIO_SUBAGENT_CATALOG[0];

export function computePipelineProgress(pipeline?: SceneStudioPipeline | null) {
  const agents = pipeline?.agents ?? {};
  let completedCount = 0;
  let nextAgentId: StudioSubAgentId | null = null;
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    if (agents[meta.id]) completedCount += 1;
    else if (!nextAgentId) nextAgentId = meta.id;
  }
  return { completedCount, totalCount: STUDIO_SUBAGENT_CATALOG.length, isComplete: completedCount === STUDIO_SUBAGENT_CATALOG.length && Boolean(pipeline?.masterPack), nextAgentId };
}

function truncateClean(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function deriveShortSceneTheme(scene: StudioScene) {
  const camMeta = CAMERA_ANGLE_META[scene.cameraAngle];
  const p = scene.studioPipeline;
  return {
    frameTheme: truncateClean(p?.themeBrief?.trim() || scene.visualNote?.trim() || scene.title?.trim() || 'Ürün odaklı yakın açılış karesi', 88),
    motionTheme: truncateClean(p?.agents?.kurgu_hareket?.summary?.trim() || (camMeta ? `${camMeta.shortLabel} · ${scene.durationSec} sn kontrollü akış` : `${scene.durationSec} sn kontrollü kamera hareketi`), 78),
    audioTheme: truncateClean(p?.agents?.ses_foley?.summary?.trim() || scene.audioCue?.trim() || 'Yakın mikrofon doğal temas sesi', 74),
  };
}

const AGENT_INSTRUCTIONS: Record<StudioSubAgentId, string> = {
  sanat_set: `BRANŞ: 01. Sanat Yönetmeni & Set Tasarımı (Production Designer).
UZMANLIK SKILL:
- Yüzey ve malzeme mikro-fiziği (ör. 5mm lazer kesim huş kenar yanığı, mat kağıt lifi, koyu ceviz masa damarları, sıfır plastik parlama).
- Ön plan / orta plan / arka plan derinlik katmanları (foreground occlusion, hero subject placement, uncluttered negative space).
- İnsan eli, tırnak/cilt doğallığı, kol manşeti/kumaş dokusu ve tamamlayıcı prop seçimi.
- Ürün fotoğrafının gerçek renk paletine sadık renk senaryosu (color script).
ÇIKTI: 5 net teknik spec maddesi (Zemin & Doku, Ürün Mikro Detayı, Katmanlama, Prop & Kostüm, Renk Senaryosu), 2-3 continuityLocks ve güçlü İngilizce production-design promptDirectives.`,
  goruntu_kamera: `BRANŞ: 02. Görüntü Yönetmeni — DOP & Optik Uzmanı (Director of Photography).
UZMANLIK SKILL:
- Sanat Yönetmeninin kurduğu seti gerçek sinema kamerası ve lens optiğiyle kadrajla (ör. ARRI Alexa Mini LF veya 35mm film emülasyonu, 85mm Macro T2.8, 50mm Cooke Anamorphic vb.).
- Net alan derinliği (DOF), odak kaydırma (rack focus) başlangıç-bitiş mesafesi, enstantane açısı (180° shutter) ve kare hızı (24fps / 48fps slow-motion).
- Gerçek fiziksel kamera rig hareketi (motorize makro slider, overhead probe rig, subtle handheld micro-breathing — asla belirsiz "kamera yaklaşır" deme).
- Dikey 9:16 veya yatay 16:9 kadrajda üst/alt güvenli alan (safe zone) ve kompozisyon geometrisi.
ÇIKTI: 5 teknik spec maddesi (Kamera & Lens, Diyafram & Odak, Kadraj & Kompozisyon, Rig & Hareket Vektörü, Optik Karakter), 2-3 continuityLocks ve teknik İngilizce cinematography promptDirectives.`,
  isik_renk: `BRANŞ: 03. Işık Şefi (Gaffer) & Colorist.
UZMANLIK SKILL:
- Set ve optik planına göre motivasyonlu ışık şeması (pencere yan ışığı, pratik masa lambası, negative fill ile kontrast kontrolü).
- Kesin Kelvin değerleri (ör. 3400K sıcak yan key light, 5200K yumuşak ortam fill), ışık kontrast oranı (ör. 4:1 veya 3:1).
- Mat baskı yüzeyinde parlama önleme (flag/diffusion), lazer kesim ahşap kenarlarında raking light ile mikro gölge kabartması.
- Colorist reçetesi: filmik highlight roll-off, gölge tabanı, Kodak 2383 / Portra ton karakteri ve ince organik film greni.
ÇIKTI: 5 teknik spec maddesi (Ana Işık / Key, Dolgu & Negatif Fill, Kelvin & Kontrast, Yüzey Yansıma Kontrolü, Color Grade & LUT), 2-3 continuityLocks ve teknik İngilizce lighting/color promptDirectives.`,
  kurgu_hareket: `BRANŞ: 04. Hareket Yönetmeni & Kurgu Uzmanı (Motion & Edit Director).
UZMANLIK SKILL:
- Sahnenin tam süresini (ör. 4s veya 6s) kronolojik mikro-beat'lere böl (0.0s-1.5s, 1.5s-3.0s, 3.0s-4.0s).
- AI video modellerinin (Wan 2.1, Kling, Veo, Runway Gen-4, MiniMax, LTX) bozulmadan üretebileceği katı cisim fiziği (rigid-body stability: ahşap parça bükülmez, parmak sayısı sabit, desen kaymaz, tek net hareket ekseni).
- Giriş/çıkış kurgu kesme ritmi (match-cut, motion-blur bridge, hold on impact).
ÇIKTI: 5 teknik spec maddesi (0-2 sn Açılış Beat, Orta Aksiyon Beat, Kapanış & Tutma Beat, Katı Cisim Fiziği, Kurgu Geçişi), 2-3 continuityLocks ve kronolojik İngilizce motion choreography promptDirectives.`,
  ses_foley: `BRANŞ: 05. Ses Tasarımcısı & Foley Sanatçısı (Sound & Foley Designer).
UZMANLIK SKILL:
- Hareket Yönetmeninin mikro-beat zamanlamasına milisaniye uyumlu çok katmanlı ses mimarisi.
- Yakın kondenser mikrofon kontakt foleyleri (kuru huş ahşap sürtünmesi, 2.5–4 kHz net oturma "tık" sesi, parmak ucu mat yüzey teması).
- Oda tınısı / atmosfer tabanı, dinamik kontrast için darbeden 0.3 sn önce nefes/sessizlik boşluğu ve mastering seviyesi (-14 LUFS).
ÇIKTI: 5 teknik spec maddesi (Ana Temas Foley, İkincil Doku Sesi, Oda Ambiyansı, Sessizlik & Ritim Draması, Miks & Mikrofon), 2-3 continuityLocks ve İngilizce audio/SFX promptDirectives.`,
  master_prompt: `BRANŞ: 06. Baş Prompt Mimarı (Master Prompt Architect — Final Video Model Sentezleyicisi).
UZMANLIK SKILL:
- Önceki 5 uzman branşın (Sanat & Set, DOP/Optik, Işık & Renk, Hareket & Kurgu, Ses & Foley) TÜM kilitli kararlarını eksiksiz birleştir.
- Çıktıların gerçek üretim kalitesinde (Higgsfield Cinema, Wan 2.1, Kling 2.1, Veo 3, Runway Gen-4, Sora) doğrudan yüksek kaliteli sonuç verecek kadar yoğun, fiziksel, optik ve kronolojik olsun.
- masterPack.firstFramePrompt: 110-160 kelimelik, son derece detaylı, optik lens + ışık yönü + malzeme mikro-fiziği + kompozisyon + renk tonu içeren İngilizce İlk Kare (T2I) Master Promptu. Sıfır boş sıfat ("amazing", "8k", "masterpiece" YASAK).
- masterPack.videoMotionPrompt: 110-160 kelimelik, zaman dilimli (0s -> mid -> end), kamera rig hareket vektörü + katı cisim etkileşimi + parmak/ahşap ağırlığı + odak geçişi + ışık kararlılığı içeren İngilizce I2V Hareket Master Promptu.
- masterPack.audioPrompt: 40-70 kelimelik senkronize İngilizce SFX / Foley / ASMR üretim promptu.
- masterPack.negativePrompt: Fizik ve doku bozulmalarını engelleyen hedefli İngilizce negatif prompt.
- masterPack.targetModelNotes: Seçili video motorunda en iyi sonucu almak için 2-3 cümlelik Türkçe uygulama tavsiyesi (CFG/motion bucket/seed vb.).
- masterPack.qaChecklist: Render öncesi kontrol edilecek 3 kısa Türkçe kalite kuralı.`,
};

export function buildSubAgentSystemInstruction(agentId: StudioSubAgentId, voiceProfile?: ProjectVoiceProfile | null, directorNote?: string | null): string {
  return `${buildVoiceDirectiveBlock(voiceProfile, directorNote)}\n\nSen kullanıcının gerçek ürününü somut ve doğal şekilde planlayan uzman bir prodüksiyon yol arkadaşısın. SADECE kendi branşına odaklan, yapay reklam sloganı veya süslü ajans jargonu kullanma. ASLA "cinematic masterpiece, 8k, ultra realistic, trending on artstation" gibi ucuz AI klişeleri kullanma. Bunun yerine gerçek fizik, optik, malzeme davranışı ve sade, anlaşılır Türkçe özetler ver. Yanıtı kesinlikle istenen JSON şemasında döndür; summary, specs ve continuityLocks alanlarını doğal, abartısız ve net Türkçe yaz, promptDirectives (ve masterPack promptları) alanını ise AI video/görsel modellerinin en yüksek kaliteyle anladığı temiz İngilizce fiziksel tanım diliyle yaz.\n${AGENT_INSTRUCTIONS[agentId]}`;
}

export function buildSubAgentUserPrompt(project: StudioProject, scene: StudioScene, agentId: StudioSubAgentId, directorNote?: string): string {
  const meta = getSubAgentMeta(agentId);
  const engineMeta = VIDEO_ENGINE_META[project.targetEngine];
  const cameraMeta = CAMERA_ANGLE_META[scene.cameraAngle];
  const pipeline = scene.studioPipeline;
  const voice = resolveProjectVoiceProfile(project);
  const voiceMeta = getVoiceTonePresetMeta(voice.preset);

  const lines: string[] = [
    `KONUŞMA TONU KİLİDİ: ${voiceMeta.label}${voice.customNote ? ` — "${voice.customNote}"` : ''}`,
    `AKTİF BRANŞ: ${meta.step}. ${meta.name} (${meta.roleTitle})`,
    `PROJE: ${project.title}`,
    `HEDEF VİDEO MOTORU: ${engineMeta.label} (${engineMeta.styleHint})`,
    `KADRAJ ORANI: ${project.aspectRatio}`,
    `ANA KANCA: ${project.hook || 'Belirtilmedi'}`,
    `KONSEPT: ${project.concept || 'Belirtilmedi'}`,
  ];

  if (project.productPhoto) {
    lines.push(
      `ÜRÜN FOTOĞRAFI ANALİZİ: ${project.productPhoto.analysisSummary}`,
      `MALZEME & DOKU: ${project.productPhoto.materialNotes}`,
      `IŞIK ATMOSFERİ: ${project.productPhoto.lightingMood}`,
      `RENK PALETİ: ${project.productPhoto.palette.join(', ')}`
    );
  } else if (project.visualAnchor) lines.push(`GÖRSEL ÇAPA: ${project.visualAnchor}`);

  lines.push(
    '', '--- HEDEF SAHNE ÖZET TEMASI ---',
    `Sahne Başlığı: ${scene.title}`, `Süre: ${scene.durationSec} saniye`,
    `Ön Kamera Yönü: ${cameraMeta?.label ?? scene.cameraAngle}`,
    `Kullanıcı Onaylı Kısa Tema: ${pipeline?.themeBrief || scene.visualNote || scene.title}`,
    `Mevcut Kısa Görsel Not: ${scene.visualNote || 'Yok'}`, `Mevcut Kısa Ses Notu: ${scene.audioCue || 'Yok'}`
  );

  const completedPrior = STUDIO_SUBAGENT_CATALOG.filter((a) => a.step < meta.step)
    .map((a) => ({ meta: a, output: pipeline?.agents?.[a.id] }))
    .filter((e): e is { meta: StudioSubAgentMeta; output: SubAgentRunOutput } => Boolean(e.output));

  if (completedPrior.length > 0) {
    lines.push('', '--- ÖNCEKİ UZMAN BRANŞLARDAN GELEN KİLİTLİ HANDOFF ---');
    for (const { meta: m, output: o } of completedPrior) {
      lines.push(`[0${m.step}. ${m.name}]`, `Özet: ${o.summary}`, ...o.specs.map((s) => `- ${s.label}: ${s.value}`));
      if (o.continuityLocks.length) lines.push(`Süreklilik Kilitleri: ${o.continuityLocks.join(' | ')}`);
      lines.push(`Teknik Prompt Direktifleri: ${o.promptDirectives}`, '');
    }
  } else {
    lines.push('', 'Not: İlk branş olarak çalışıyorsun; ürün fotoğrafı ve sahne temasından kendi branşının temel kilitlerini sıfırdan kur.');
  }

  if (directorNote?.trim()) lines.push('', `YÖNETMENİN BU BRANŞA ÖZEL NOTU: ${directorNote.trim()}`);
  lines.push('', agentId === 'master_prompt'
    ? 'Yukarıdaki tüm branş kilitlerini sentezleyip üretime hazır, son derece yüksek kaliteli Master Prompt paketini (masterPack dahil) üret.'
    : `Sadece ${meta.name} branşının derin uzmanlığıyla teknik kararlarını, süreklilik kilitlerini ve İngilizce prompt direktiflerini üret.`);
  return lines.join('\n');
}

const cleanStr = (val: unknown, fallback: string, maxLen: number) => (typeof val === 'string' && val.trim() ? val.trim() : fallback).slice(0, maxLen);
const cleanStrArray = (val: unknown, maxItems: number, maxLen: number): string[] =>
  Array.isArray(val) ? val.map((i) => (typeof i === 'string' ? i.trim().slice(0, maxLen) : '')).filter(Boolean).slice(0, maxItems) : [];

export function normalizeSubAgentResponse(raw: unknown, agentId: StudioSubAgentId, model?: string): { agentOutput: SubAgentRunOutput; masterPack?: MasterPromptPack } {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const meta = getSubAgentMeta(agentId);
  const specs: SubAgentSpecItem[] = (Array.isArray(rec.specs) ? rec.specs : [])
    .map((item) => {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const label = cleanStr(obj.label, '', 60), value = cleanStr(obj.value, '', 260);
      return label && value ? { label, value } : null;
    })
    .filter((x): x is SubAgentSpecItem => Boolean(x))
    .slice(0, 6);

  const agentOutput: SubAgentRunOutput = {
    agentId,
    summary: cleanStr(rec.summary, `${meta.name} teknik kurgu ve süreklilik kararlarını tamamladı.`, 340),
    specs: specs.length > 0 ? specs : [{ label: meta.shortName, value: meta.handoffDelivers }],
    promptDirectives: cleanStr(rec.promptDirectives, '', 900),
    continuityLocks: cleanStrArray(rec.continuityLocks, 4, 180),
    completedAt: new Date().toISOString(),
    model,
  };
  if (agentId !== 'master_prompt') return { agentOutput };

  const mp = rec.masterPack && typeof rec.masterPack === 'object' ? (rec.masterPack as Record<string, unknown>) : rec;
  return {
    agentOutput,
    masterPack: {
      firstFramePrompt: cleanStr(mp.firstFramePrompt, agentOutput.promptDirectives, 1600),
      videoMotionPrompt: cleanStr(mp.videoMotionPrompt, agentOutput.promptDirectives, 1600),
      audioPrompt: cleanStr(mp.audioPrompt, '', 600),
      negativePrompt: cleanStr(mp.negativePrompt, 'warped geometry, morphing wood grain, deformed fingers, glossy plastic glare, temporal flicker, AI gibberish text', 600),
      targetModelNotes: cleanStr(mp.targetModelNotes, 'Düşük hareket sapması için ilk kareyi referans görsel (I2V anchor) olarak kilitleyin.', 420),
      qaChecklist: cleanStrArray(mp.qaChecklist, 4, 160),
    },
  };
}

export function sanitizeSceneStudioPipeline(raw: unknown): SceneStudioPipeline | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const rawAgents = rec.agents && typeof rec.agents === 'object' ? (rec.agents as Record<string, unknown>) : {};
  const agents: Partial<Record<StudioSubAgentId, SubAgentRunOutput>> = {};
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    const entry = rawAgents[meta.id];
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const normalized = normalizeSubAgentResponse(e, meta.id, typeof e.model === 'string' ? e.model : undefined);
    agents[meta.id] = { ...normalized.agentOutput, completedAt: typeof e.completedAt === 'string' && e.completedAt.trim() ? e.completedAt.trim() : normalized.agentOutput.completedAt };
  }

  let masterPack: MasterPromptPack | null = null;
  if (rec.masterPack && typeof rec.masterPack === 'object') {
    const mp = rec.masterPack as Record<string, unknown>;
    const firstFrame = cleanStr(mp.firstFramePrompt, '', 1600), motion = cleanStr(mp.videoMotionPrompt, '', 1600);
    if (firstFrame || motion) {
      masterPack = {
        firstFramePrompt: firstFrame, videoMotionPrompt: motion,
        audioPrompt: cleanStr(mp.audioPrompt, '', 600), negativePrompt: cleanStr(mp.negativePrompt, '', 600),
        targetModelNotes: cleanStr(mp.targetModelNotes, '', 420), qaChecklist: cleanStrArray(mp.qaChecklist, 4, 160),
      };
    }
  }
  const themeBrief = cleanStr(rec.themeBrief, '', 240);
  if (!themeBrief && !Object.keys(agents).length && !masterPack) return undefined;
  return { themeBrief, agents, masterPack, updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt.trim() ? rec.updatedAt.trim() : new Date().toISOString() };
}

export function buildSeedFirstScenePipeline(): SceneStudioPipeline {
  const ts = '2026-11-30T10:00:00.000Z';
  const rows: Array<[StudioSubAgentId, string, [string, string][], string, string[]]> = [
    ['sanat_set', '5 mm lazer kesim huş ahşap parçanın koyu mat ceviz zemin üzerinde maksimum doku kontrastı vermesi için üç katmanlı masaüstü set kurgulandı.', [
      ['Zemin & Doku', 'Yağlı mat koyu ceviz masa, ince doğal damarlar, yansımasız yüzey'],
      ['Ürün Mikro Detayı', '5 mm kalınlık, hafif karamelize lazer kesim kenar, mat pigment baskı'],
      ['Katmanlama', 'Ön solda yumuşak flulaşmış ahşap kutu köşesi, merkezde baykuş parçası, arkada tamamlanmış puzzle kenarı'],
      ['Prop & Kostüm', 'Doğal temiz tırnaklı el, krem rengi keten gömlek manşeti kadraj kenarında'],
      ['Renk Senaryosu', '#2E1B13 koyu ceviz · #C49D6A sıcak amber · #F1ECE1 mat krem vurgu'],
    ], 'matte oiled dark walnut tabletop with fine organic wood grain, 5mm laser-cut Baltic birch owl-shaped wooden puzzle piece with delicate toasted-caramel beveled edges and zero-glare matte botanical ink finish, soft out-of-focus foreground birch keepsake box edge, natural artisan fingertips with unpolished nails and cream woven linen cuff barely entering frame', ['Baskı yüzeyi tamamen mat kalmalı; plastik parlama yasak', 'Ahşap parça kalınlığı 5 mm ve keskin geometrik bevel kenarlı kalmalı']],
    ['goruntu_kamera', '85 mm sinema makro lens ve T2.8 diyaframla parçanın kesim kalınlığını vurgulayan kontrollü motorize slider yaklaşımı planlandı.', [
      ['Kamera & Lens', 'ARRI Alexa Mini LF emülasyonu · 85mm Laowa/Cooke Macro Prime'],
      ['Diyafram & Odak', 'T2.8 sığ alan derinliği; ön ahşap kenardan parça baskısına yumuşak rack focus'],
      ['Kadraj & Kompozisyon', '9:16 dikey, 35° yüksek yakın açı, üst %22 tipografi için sakin boşluk'],
      ['Rig & Hareket Vektörü', 'Motorize makro slider üzerinde 6 cm ultra-yavaş ileri push-in (0.15 m/sn)'],
      ['Optik Karakter', '180° shutter açısı, 24fps, yumuşak köşe vinyeti, sıfır dijital keskinleştirme'],
    ], 'shot on ARRI Alexa Mini LF with 85mm cinema macro prime lens at T2.8, 35-degree high macro close-up angle in vertical 9:16 framing with clean uncluttered upper-third negative space, 180-degree shutter at 24fps, shallow depth of field with creamy bokeh falloff, motorized micro-slider slow forward push-in with delicate rack focus onto the laser-cut bevel', ['Ani zoom veya el titremesi yok; sadece sabit eksenli motorize makro kayma', 'Üst 1/3 kadrajda metin güvenliği için sade koyu zemin korunmalı']],
    ['isik_renk', '3600K gün batımı yan pencere ışığı ve karşı tarafta siyah flag (negative fill) ile ahşap kenar dokusunu kabartan 4:1 sinematik kontrast kuruldu.', [
      ['Ana Işık (Key)', 'Soldan 15° alçak açılı difüzörlü pencere yan ışığı (raking light)'],
      ['Dolgu & Negatif Fill', 'Sağda siyah kadife flag ile 4:1 kontrast, gölgelerde detay kaybı yok'],
      ['Kelvin & Kontrast', '3600K sıcak altın key ışık · 5000K yumuşak ortam tavan dolgusu'],
      ['Yansıma Kontrolü', 'Polarize filtre açısı ile mat illüstrasyonda 0 specular glare'],
      ['Color Grade & LUT', 'Kodak 2383 sıcak filmik eğri, yumuşak highlight roll-off, ince 35mm gren'],
    ], 'motivated 3600K low-angle golden-hour window raking key light from frame left diffused through sheer linen, subtle negative fill on frame right creating a refined 4:1 contrast ratio, crisp micro-shadows carving the 5mm wooden puzzle bevels, zero specular glare on matte artwork, Kodak 2383 filmic warm color grade with soft highlight roll-off and fine organic 35mm grain', ['Işık yönü sahne boyunca soldan sabit kalmalı; yapay neon veya tepe ışığı yok', 'Sıcak amber vurgular ile koyu ceviz gölgeler arasında yumuşak geçiş korunmalı']],
    ['kurgu_hareket', '4 saniyelik sahne 3 net mikro-beat’e ayrıldı; parmak ağırlığı ve ahşap katı cisim fiziği bozulma yapmayacak tek eksenli dönüşle kilitlendi.', [
      ['0.0–1.2 sn (Açılış)', 'Kamera makro slider ile yaklaşırken parmaklar ahşap parçayı hafifçe kavrar'],
      ['1.2–2.8 sn (Dönüş)', 'Parça gün batımı ışığına doğru 25° yavaşça çevrilir; lazer kesim kenar parlar'],
      ['2.8–4.0 sn (Kapanış)', 'Parça ceviz masaya 2 cm mesafede duraklar; odak baskı detayında kilitlenir'],
      ['Katı Cisim Fiziği', 'Sıfır bükülme/morphing; ahşap parça sert katı kütle olarak sabit konturda hareket eder'],
      ['Kurgu Geçişi', 'Parçanın aşağı inme ivmesiyle 2. sahnedeki yuva yerleştirme hareketine match-cut'],
    ], '0.0s-1.2s: slow motorized macro push-in as artisan fingertips gently lift the rigid 5mm wooden owl piece off the matte walnut surface. 1.2s-2.8s: fingers smoothly tilt the solid piece 25 degrees toward the warm side sunlight so the toasted laser-cut bevel edge catches a crisp amber rim highlight while the matte illustration remains completely rigid and undistorted. 2.8s-4.0s: gentle deceleration holding steady above the table with rack focus locked onto the botanical ink texture, subtle floating dust motes in the sunbeam', ['5 parmak anatomisi ve parça silüeti tüm karelerde sabit kalmalı', 'Tek yavaş dönüş ekseni — hızlı el sallama veya kamera kırılması yasak']],
    ['ses_foley', 'Yakın kondenser mikrofonla kaydedilmiş kuru ahşap parça teması, hafif kumaş fısıltısı ve son 0.4 saniyede dramatik nefes boşluğu tasarlandı.', [
      ['Ana Temas Foley', '0.6 sn’de kuru huş ahşabın ceviz masadan kalkış sürtünmesi (2.8 kHz netlik)'],
      ['İkincil Doku Sesi', '1.8 sn’de parmak ucunun mat kağıt yüzeyine mikro dokunuşu + keten manşet hışırtısı'],
      ['Oda Ambiyansı', 'Çok düşük (-42 dB) sıcak ahşap atölye oda tınısı, sıfır sokak gürültüsü'],
      ['Sessizlik Draması', '3.6 sn’de tüm ambiyans hafifçe çekilerek bir sonraki sahnedeki "tık" sesine alan açar'],
      ['Miks & Mikrofon', 'Binaural yakın mikrofon ASMR hissi, -14 LUFS dengeli dinamik'],
    ], 'close-mic binaural ASMR foley: crisp dry Baltic birch wooden puzzle piece gently lifting from a solid walnut desk at 0.6s, delicate fingertip brush against matte textured paper and soft linen cuff rustle at 1.8s, ultra-quiet warm sunlit studio room tone underneath, subtle breath of silence at 3.6s before cut, zero background music', ['Müzik bu ilk 4 saniyede girmemeli; yalnızca gerçek dokunsal ASMR foley hakim olmalı']],
    ['master_prompt', '5 branşın tüm optik, malzeme, ışık, katı cisim fiziği ve ses kilitleri Wan 2.1 / Kling / Veo için sıfır-klişe sinematik Master Prompt paketinde birleştirildi.', [
      ['Sentezlenen Branş', '5/5 uzman departman (Sanat, DOP, Işık, Hareket, Ses)'],
      ['Optik & Işık Kilidi', '85mm Macro T2.8 · 3600K yan raking light · 4:1 kontrast · Kodak 2383'],
      ['Fizik Kilidi', 'Sert 5 mm ahşap silüet, tek eksen 25° eğim, sabit 24fps slider'],
      ['Hazır Çıktı', 'İlk Kare (T2I) + I2V Hareket + ASMR Ses + Negatif Prompt'],
    ], 'Synthesized 5-department studio master prompt pack ready for Wan 2.1, Kling 2.1, Veo 3, Runway Gen-4, and Higgsfield Cinema.', ['İlk kareyi I2V referans görseli olarak kilitleyin', 'Hareket yoğunluğunu düşük-orta (motion 3-4/10) seviyesinde tutun']],
  ];
  const agents = Object.fromEntries(rows.map(([agentId, summary, specs, promptDirectives, continuityLocks]) => [
    agentId, { agentId, summary, specs: specs.map(([label, value]) => ({ label, value })), promptDirectives, continuityLocks, completedAt: ts },
  ])) as Partial<Record<StudioSubAgentId, SubAgentRunOutput>>;
  return {
    themeBrief: 'Koyu ceviz masada 5 mm lazer kesim baykuş figürlü ahşap parçanın gün batımı yan ışığında parmak uçlarıyla hafifçe çevrilerek dokusunun gösterilmesi.',
    agents,
    masterPack: {
      firstFramePrompt: 'Vertical 9:16 cinema macro still shot on ARRI Alexa Mini LF with an 85mm macro prime lens at T2.8, 35-degree high close-up angle. On an oiled matte dark walnut tabletop with fine natural grain, natural artisan fingertips with unpolished nails delicately hold a solid 5mm laser-cut Baltic birch owl-shaped wooden jigsaw puzzle piece, revealing its toasted-caramel beveled wood edge and zero-glare matte botanical ink illustration. A soft out-of-focus birch keepsake box edge anchors the lower-left foreground while the upper third remains uncluttered dark walnut negative space for vertical typography. Motivated 3600K low-angle golden-hour window raking light from frame left diffused through sheer linen carves tactile micro-shadows along the wood bevels, balanced by soft negative fill on the right for a 4:1 contrast ratio. Kodak 2383 warm filmic color grade, natural highlight roll-off, fine organic 35mm film grain.',
      videoMotionPrompt: '24fps 180-degree shutter vertical 9:16 cinema macro I2V shot. 0.0s–1.2s: A motorized macro slider glides forward smoothly 6cm as natural artisan fingertips lift the rigid 5mm laser-cut wooden owl puzzle piece cleanly off the matte dark walnut desk without bending or distorting its silhouette. 1.2s–2.8s: The fingers slowly tilt the solid wooden piece 25 degrees toward the 3600K golden window light on frame left, letting warm amber highlights skim across the toasted wood bevel while the matte botanical print stays completely glare-free and rock-steady. 2.8s–4.0s: Motion decelerates gently into a calm hover 2cm above the table as the 85mm T2.8 lens completes a subtle rack focus from the foreground bevel edge onto the crisp printed ink texture, with faint sunlit dust motes drifting softly in the steady beam.',
      audioPrompt: 'Close-mic binaural ASMR studio foley: subtle dry friction of a 5mm birch wooden puzzle piece lifting off solid walnut wood at 0.6s, faint tactile fingertip graze on matte paper and soft linen sleeve whisper at 1.8s, ultra-quiet warm afternoon room tone at -42dB, tapering into a clean 0.4s breath of silence before the cut. No music.',
      negativePrompt: 'warped puzzle silhouette, bending wood, morphing illustration pattern, extra or fused fingers, glossy plastic sheen, harsh overhead flash, flickering shadows, handheld jitter, sudden zoom, CGI wax skin, watermark, gibberish text',
      targetModelNotes: 'İlk Kare Promptu ile referans görseli oluşturduktan sonra Wan 2.1 / Kling / Runway Gen-4 I2V modunda hareket şiddetini %35–45 bandında tutun; böylece 5 mm ahşap kenar geometrisi ve baskı deseni sıfır bozulmayla korunur.',
      qaChecklist: ['Ahşap parça kenarları eğilmeden sert 5 mm geometride kalıyor mu?', 'Mat baskı yüzeyinde yapay parlama olmadan soldan sıcak yan ışık görünüyor mu?', 'Üst %22 kadraj alanı kanca metni için temiz ve sakin mi?'],
    },
    updatedAt: ts,
  };
}
