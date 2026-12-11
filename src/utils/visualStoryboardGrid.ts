import {
  CAMERA_ANGLE_META,
  type CameraAngle,
  type ProductPhotoAnchor,
  type StudioProject,
  type StudioScene,
} from './studioEngine';
import {
  deriveSceneVisualEtsyTags,
  type SceneVisualEtsyAssistant,
} from './visualSceneEtsyTags';

export const STORYBOARD_2X2_PAGE_SIZE = 4;

export interface StoryboardStyleSummary {
  filename: string | null;
  materialCue: string;
  lightingCue: string;
  palette: string[];
}

export interface VisualStoryboardKeyframeCard {
  sceneId: string;
  sceneIndex: number;
  sceneCode: string;
  keyframeRefCode: string;
  durationSec: number;
  timecode: string;
  title: string;
  cameraAngle: CameraAngle;
  cameraAngleLabel: string;
  focalLabel: string;
  keyframeLabel: string;
  shotDescription: string;
  fullShotDescription: string;
  hasStyleReference: boolean;
  cropClass: string;
  toneClass: string;
  styleRoleTag: string | null;
  styleCue: string | null;
  paletteSwatches: string[];
  suggestedDirective: string;
  etsyAssistant: SceneVisualEtsyAssistant;
}

export interface VisualStoryboardGridModel {
  gridColumns: 2;
  gridRows: 2;
  pageSize: number;
  hasPhotoReference: boolean;
  styleSummary: StoryboardStyleSummary | null;
  cards: VisualStoryboardKeyframeCard[];
  sheets: VisualStoryboardKeyframeCard[][];
  totalSheets: number;
}

const ANGLE_CROP_VARIANTS: Record<CameraAngle, string[]> = {
  macro_closeup: [
    'object-[52%_58%] scale-[1.32]',
    'object-[38%_64%] scale-[1.36]',
    'object-[66%_48%] scale-[1.28]',
  ],
  overhead_flatlay: [
    'object-center scale-[1.06]',
    'object-[48%_42%] scale-[1.12]',
    'object-[56%_58%] scale-[1.08]',
  ],
  detail_pan: [
    'object-[24%_52%] scale-[1.24]',
    'object-[76%_46%] scale-[1.22]',
    'object-[34%_68%] scale-[1.26]',
  ],
  wide_establishing: [
    'object-center scale-[1.00]',
    'object-[50%_40%] scale-[1.04]',
    'object-[46%_56%] scale-[1.02]',
  ],
  dolly_push: [
    'object-[58%_46%] scale-[1.18]',
    'object-[42%_54%] scale-[1.22]',
    'object-[62%_62%] scale-[1.16]',
  ],
};

const ANGLE_FOCAL_LABELS: Record<CameraAngle, string> = {
  macro_closeup: 'Makro Doku',
  overhead_flatlay: '90° Üst Plan',
  detail_pan: 'Detay Pan',
  wide_establishing: 'Geniş Vitrin',
  dolly_push: 'Dolly Yakın',
};

const KEYFRAME_TONE_VARIANTS = [
  'brightness-[0.98] contrast-[1.06] saturate-[1.04]',
  'brightness-[1.02] contrast-[1.02] saturate-[0.96]',
  'brightness-[0.95] contrast-[1.08] saturate-[1.06]',
  'brightness-[1.00] contrast-[1.04] saturate-[1.00]',
] as const;

const STYLE_ROLE_TAGS = [
  'Doku & Malzeme Ref',
  'Işık & Atmosfer Ref',
  'Renk & Kontrast Ref',
  'Kompozisyon Ref',
] as const;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function formatSecClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function truncateClean(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxChars) return normalized;
  const sliced = normalized.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const base =
    lastSpace > Math.floor(maxChars * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,.;:\-–—]+$/, '').trim()}…`;
}

function sanitizePalette(palette: string[] | undefined): string[] {
  if (!Array.isArray(palette)) return [];
  const unique: string[] = [];
  for (const entry of palette) {
    const clean = typeof entry === 'string' ? entry.trim() : '';
    if (HEX_COLOR_RE.test(clean) && !unique.includes(clean)) {
      unique.push(clean);
    }
    if (unique.length >= 4) break;
  }
  return unique;
}

function buildShotDescriptions(scene: StudioScene): {
  short: string;
  full: string;
} {
  const angleLabel = CAMERA_ANGLE_META[scene.cameraAngle]?.shortLabel ?? 'Sinematik Plan';
  const artSummary = scene.studioPipeline?.agents?.sanat_set?.summary?.trim();
  const visualNote = scene.visualNote?.trim();

  const raw =
    visualNote ||
    artSummary ||
    `${angleLabel} kadrajında ${scene.title.toLowerCase()} görsel odak planı.`;

  const normalized = raw.replace(/\s+/g, ' ').trim();
  return {
    short: truncateClean(normalized, 88),
    full: truncateClean(normalized, 190),
  };
}

function deriveSceneStyleCue(
  index: number,
  photo: ProductPhotoAnchor,
  visualAnchor: string
): { roleTag: string; cue: string } {
  const roleTag = STYLE_ROLE_TAGS[index % STYLE_ROLE_TAGS.length];
  const material = truncateClean(photo.materialNotes || '', 64);
  const lighting = truncateClean(photo.lightingMood || '', 64);
  const analysis = truncateClean(photo.analysisSummary || '', 64);
  const anchor = truncateClean(visualAnchor || '', 64);

  const slots = [
    material || analysis || anchor,
    lighting || material || anchor,
    analysis || lighting || material,
    anchor || material || lighting,
  ];
  const picked = slots[index % slots.length] || 'Ürün fotoğrafı görsel stil kilidi';

  return { roleTag, cue: picked };
}

function buildSuggestedDirective(
  sceneCode: string,
  title: string,
  focalLabel: string,
  styleCue: string | null
): string {
  if (styleCue) {
    return `${sceneCode} (${title}) için ${focalLabel.toLowerCase()} kadrajında "${styleCue}" referansını koruyarak set ve doku kilidi oluştur.`;
  }
  return `${sceneCode} (${title}) için ${focalLabel.toLowerCase()} kadrajında sinematik set, yüzey dokusu ve görsel denge kur.`;
}

function chunkInto2x2Sheets(
  cards: VisualStoryboardKeyframeCard[]
): VisualStoryboardKeyframeCard[][] {
  if (cards.length === 0) return [];
  const sheets: VisualStoryboardKeyframeCard[][] = [];
  for (let i = 0; i < cards.length; i += STORYBOARD_2X2_PAGE_SIZE) {
    sheets.push(cards.slice(i, i + STORYBOARD_2X2_PAGE_SIZE));
  }
  return sheets;
}

/**
 * Resolves which 2x2 storyboard sheet index contains the currently selected scene.
 */
export function getStoryboardSheetIndexForScene(
  sheets: VisualStoryboardKeyframeCard[][],
  sceneId: string
): number {
  if (sheets.length === 0) return 0;
  const found = sheets.findIndex((sheet) =>
    sheet.some((card) => card.sceneId === sceneId)
  );
  return found >= 0 ? found : 0;
}

/**
 * Transforms project scenes + uploaded product photo metadata into a 2x2
 * Visual Designer storyboard grid model. When no photo is present, cards display
 * clean 'Görsel Keyframe' viewfinder placeholders; when a photo is uploaded,
 * every 2x2 cell auto-populates with distinct optical framing crops, palette swatches,
 * and derived product style references.
 */
export function buildVisualStoryboardGrid(
  project: Pick<StudioProject, 'scenes' | 'productPhoto' | 'visualAnchor' | 'aspectRatio'> &
    Partial<Pick<StudioProject, 'title' | 'concept'>>
): VisualStoryboardGridModel {
  const photo = project.productPhoto ?? null;
  const hasPhotoReference = Boolean(photo && photo.url);
  const palette = sanitizePalette(photo?.palette);

  const styleSummary: StoryboardStyleSummary | null =
    hasPhotoReference && photo
      ? {
          filename: photo.filename || null,
          materialCue: truncateClean(
            photo.materialNotes ||
              photo.analysisSummary ||
              'Ürün malzeme ve yüzey referansı',
            72
          ),
          lightingCue: truncateClean(
            photo.lightingMood || 'Doğal stüdyo yan ışık dengesi',
            58
          ),
          palette,
        }
      : null;

  let cursorSec = 0;
  const cards: VisualStoryboardKeyframeCard[] = (project.scenes ?? []).map(
    (scene, idx) => {
      const startSec = cursorSec;
      const duration = Math.max(1, Number(scene.durationSec) || 4);
      cursorSec += duration;

      const angle: CameraAngle = CAMERA_ANGLE_META[scene.cameraAngle]
        ? scene.cameraAngle
        : 'macro_closeup';
      const crops = ANGLE_CROP_VARIANTS[angle];
      const cropClass = crops[idx % crops.length];
      const toneClass = KEYFRAME_TONE_VARIANTS[idx % KEYFRAME_TONE_VARIANTS.length];
      const focalLabel = ANGLE_FOCAL_LABELS[angle];
      const sceneCode = `S${String(idx + 1).padStart(2, '0')}`;
      const keyframeRefCode = `KF-${String(idx + 1).padStart(2, '0')}`;
      const title = scene.title || `Sahne ${idx + 1}`;
      const descriptions = buildShotDescriptions(scene);

      const derivedStyle =
        hasPhotoReference && photo
          ? deriveSceneStyleCue(idx, photo, project.visualAnchor)
          : null;

      const etsyAssistant = deriveSceneVisualEtsyTags(scene, idx, {
        title: project.title ?? '',
        concept: project.concept ?? '',
        visualAnchor: project.visualAnchor,
        productPhoto: project.productPhoto,
      });

      return {
        sceneId: scene.id,
        sceneIndex: idx,
        sceneCode,
        keyframeRefCode,
        durationSec: duration,
        timecode: `${formatSecClock(startSec)}–${formatSecClock(cursorSec)}`,
        title,
        cameraAngle: angle,
        cameraAngleLabel: CAMERA_ANGLE_META[angle].shortLabel,
        focalLabel,
        keyframeLabel: 'Görsel Keyframe',
        shotDescription: descriptions.short,
        fullShotDescription: descriptions.full,
        hasStyleReference: hasPhotoReference,
        cropClass,
        toneClass,
        styleRoleTag: derivedStyle?.roleTag ?? null,
        styleCue: derivedStyle?.cue ?? null,
        paletteSwatches: hasPhotoReference ? palette : [],
        suggestedDirective: buildSuggestedDirective(
          sceneCode,
          title,
          focalLabel,
          derivedStyle?.cue ?? null
        ),
        etsyAssistant,
      };
    }
  );

  const sheets = chunkInto2x2Sheets(cards);

  return {
    gridColumns: 2,
    gridRows: 2,
    pageSize: STORYBOARD_2X2_PAGE_SIZE,
    hasPhotoReference,
    styleSummary,
    cards,
    sheets,
    totalSheets: sheets.length,
  };
}
