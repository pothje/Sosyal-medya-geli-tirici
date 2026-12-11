import { CAMERA_ANGLE_META, StudioProject, VIDEO_ENGINE_META, evaluateDurationTarget } from './studioEngine';

export type ProjectExportFormat = 'pdf' | 'png';

export interface ProjectSheetSceneRow {
  indexLabel: string;
  title: string;
  timecodeLabel: string;
  angleLabel: string;
  durationLabel: string;
  visualNote: string;
  imagePrompt: string;
  motionPrompt: string;
  audioCue: string;
}

export interface ProjectSheetModel {
  brandLine: string;
  projectId: string;
  title: string;
  engineLabel: string;
  aspectRatio: string;
  totalDurationSec: number;
  durationStatusLabel: string;
  sceneCount: number;
  generatedDateLabel: string;
  concept: string;
  hook: string;
  visualAnchor: string;
  negativePrompt: string;
  productPhotoUrl: string | null;
  productPhotoSummary: string | null;
  palette: string[];
  scenes: ProjectSheetSceneRow[];
  etsyTags: string[];
}

const TR_MAP: Record<string, string> = { ç: 'c', Ç: 'c', ğ: 'g', Ğ: 'g', ı: 'i', İ: 'i', ö: 'o', Ö: 'o', ş: 's', Ş: 's', ü: 'u', Ü: 'u' };

export function buildProjectExportFilename(project: Pick<StudioProject, 'id' | 'title'>, format: ProjectExportFormat): string {
  const safeId = (project.id || 'PRJ').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'PRJ';
  const slug = (project.title || 'studyo-paketi').replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_MAP[c] ?? c).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'senaryo-paketi';
  return `${safeId}-${slug}-senaryo.${format}`;
}

export function buildProjectExportSheetModel(project: StudioProject, now: Date = new Date()): ProjectSheetModel {
  const engineMeta = VIDEO_ENGINE_META[project.targetEngine];
  const durationEval = evaluateDurationTarget(project.scenes, 30);
  const scenes: ProjectSheetSceneRow[] = durationEval.segments.map((seg, idx) => {
    const sc = project.scenes[idx];
    return {
      indexLabel: String(idx + 1).padStart(2, '0'),
      title: sc?.title?.trim() || `Sahne ${idx + 1}`,
      timecodeLabel: seg.timecode,
      angleLabel: sc ? CAMERA_ANGLE_META[sc.cameraAngle]?.shortLabel ?? 'Makro' : 'Makro',
      durationLabel: `${sc?.durationSec ?? 0} sn`,
      visualNote: sc?.visualNote?.trim() || '—',
      imagePrompt: sc?.imagePrompt?.trim() || '',
      motionPrompt: sc?.motionPrompt?.trim() || '',
      audioCue: sc?.audioCue?.trim() || '',
    };
  });
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return {
    brandLine: 'ParçaStrateji · Editoryal Video Üretim & Prompt Kağıdı',
    projectId: project.id || 'PRJ',
    title: project.title?.trim() || 'İsimsiz Video Projesi',
    engineLabel: engineMeta.label,
    aspectRatio: project.aspectRatio,
    totalDurationSec: durationEval.totalSec,
    durationStatusLabel: durationEval.label,
    sceneCount: scenes.length,
    generatedDateLabel: `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()}`,
    concept: project.concept?.trim() || '—',
    hook: project.hook?.trim() || '—',
    visualAnchor: project.visualAnchor?.trim() || '—',
    negativePrompt: project.negativePrompt?.trim() || '',
    productPhotoUrl: project.productPhoto?.url ?? null,
    productPhotoSummary: project.productPhoto?.analysisSummary ?? null,
    palette: project.productPhoto?.palette ?? [],
    scenes,
    etsyTags: project.etsySeo?.tags.map((t) => t.tag) ?? [],
  };
}

const PAGE_W = 1240, A4_H = 1754, MX = 72, MT = 64, MB = 72, CW = PAGE_W - MX * 2;
const F_SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
const F_SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const F_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const C = { bg: '#F8F9FA', card: '#FFFFFF', surface: '#EFF1F4', border: '#DCE0E6', borderStrong: '#BFC6D1', ink: '#0E1116', body: '#323842', muted: '#616977', accent: '#C96828', sage: '#1F8A68' };

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const clean = (text || '').trim();
  if (!clean) return ['—'];
  const lines: string[] = [];
  for (const para of clean.split(/\r?\n/)) {
    if (!para.trim()) continue;
    let cur = '';
    for (const word of para.trim().split(/\s+/)) {
      const cand = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(cand).width <= maxW) cur = cand;
      else if (!cur) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxW && slice) { lines.push(slice); slice = ch; }
          else slice += ch;
        }
        cur = slice;
      } else { lines.push(cur); cur = word; }
    }
    if (cur) lines.push(cur);
  }
  return lines.length ? lines : ['—'];
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const drawBox = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, r = 6) => {
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.stroke();
};

const drawLines = (ctx: CanvasRenderingContext2D, lines: string[], x: number, y: number, lh: number, font: string, color: string) => {
  ctx.font = font; ctx.fillStyle = color;
  for (const line of lines) { ctx.fillText(line, x, y); y += lh; }
  return y;
};

const loadImageSafe = (url: string): Promise<HTMLImageElement | null> => new Promise((resolve) => {
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img); img.onerror = () => resolve(null);
  img.src = url;
});

interface RenderBlock { height: number; draw: (ctx: CanvasRenderingContext2D, topY: number) => void; }

function buildBlocks(mCtx: CanvasRenderingContext2D, model: ProjectSheetModel, productImg: HTMLImageElement | null): RenderBlock[] {
  const blocks: RenderBlock[] = [];
  mCtx.font = `600 32px ${F_SERIF}`;
  const titleLines = wrapText(mCtx, model.title, CW);
  blocks.push({
    height: 140 + titleLines.length * 40,
    draw: (ctx, topY) => {
      let y = topY;
      ctx.font = `600 13px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.fillText(model.brandLine.toUpperCase(), MX, y + 14);
      const stamp = `${model.projectId} · ${model.generatedDateLabel}`;
      ctx.fillStyle = C.muted; ctx.fillText(stamp, PAGE_W - MX - ctx.measureText(stamp).width, y + 14);
      y += 26;
      ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(MX, y); ctx.lineTo(PAGE_W - MX, y); ctx.stroke();
      y = drawLines(ctx, titleLines, MX, y + 50, 40, `600 32px ${F_SERIF}`, C.ink) - 24;
      drawBox(ctx, MX, y, CW, 62, C.surface);
      const cells = [['HEDEF MOTOR', model.engineLabel], ['EN-BOY ORANI', model.aspectRatio], ['SAHNE SAYISI', `${model.sceneCount} Sahne`], ['SÜRE HEDEFİ', `${model.totalDurationSec} / 30 sn`]];
      const cw = CW / cells.length;
      cells.forEach(([k, v], i) => {
        const cx = MX + i * cw;
        if (i > 0) { ctx.strokeStyle = C.border; ctx.beginPath(); ctx.moveTo(cx, y + 10); ctx.lineTo(cx, y + 52); ctx.stroke(); }
        ctx.font = `500 11px ${F_MONO}`; ctx.fillStyle = C.muted; ctx.fillText(k, cx + 16, y + 23);
        ctx.font = `600 15px ${F_SANS}`; ctx.fillStyle = C.ink; ctx.fillText(v, cx + 16, y + 46);
      });
    },
  });

  const thumbW = productImg ? 168 : 0, thumbGap = productImg ? 20 : 0, colW = CW - thumbW - thumbGap;
  mCtx.font = `600 15px ${F_SANS}`; const hookLines = wrapText(mCtx, model.hook, colW - 28);
  mCtx.font = `400 14px ${F_SANS}`; const conceptLines = wrapText(mCtx, model.concept, colW - 28);
  mCtx.font = `400 13px ${F_MONO}`; const anchorLines = wrapText(mCtx, model.visualAnchor, colW - 28);
  const coreH = Math.max(106 + hookLines.length * 22 + conceptLines.length * 20 + anchorLines.length * 19, productImg ? 196 : 120);

  blocks.push({
    height: coreH + 20,
    draw: (ctx, topY) => {
      drawBox(ctx, MX, topY, CW, coreH, C.card);
      let x = MX + 16;
      if (productImg) {
        const boxH = Math.min(168, coreH - 28);
        ctx.save(); drawRoundedRect(ctx, x, topY + 14, thumbW, boxH, 4); ctx.clip();
        const sc = Math.max(thumbW / productImg.width, boxH / productImg.height);
        ctx.drawImage(productImg, x + (thumbW - productImg.width * sc) / 2, topY + 14 + (boxH - productImg.height * sc) / 2, productImg.width * sc, productImg.height * sc);
        ctx.restore();
        ctx.strokeStyle = C.border; drawRoundedRect(ctx, x, topY + 14, thumbW, boxH, 4); ctx.stroke();
        model.palette.slice(0, 5).forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(x + i * 32, topY + 22 + boxH, 26, 10); });
        x += thumbW + thumbGap;
      }
      let y = topY + 24;
      ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.fillText('İLK 3 SANİYE KANCASI', x, y);
      y = drawLines(ctx, hookLines, x, y + 20, 22, `600 15px ${F_SANS}`, C.ink) + 8;
      ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.muted; ctx.fillText('KONSEPT', x, y);
      y = drawLines(ctx, conceptLines, x, y + 18, 20, `400 14px ${F_SANS}`, C.body) + 8;
      ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.sage; ctx.fillText('GÖRSEL TUTARLILIK ÇIPASI (STYLE ANCHOR)', x, y);
      drawLines(ctx, anchorLines, x, y + 18, 19, `400 13px ${F_MONO}`, C.body);
    },
  });

  blocks.push({
    height: 44,
    draw: (ctx, topY) => {
      ctx.font = `600 20px ${F_SERIF}`; ctx.fillStyle = C.ink; ctx.fillText('Sahne Akışı & AI Video Prompt Paketi', MX, topY + 22);
      const right = `${model.sceneCount} Sahne · ${model.totalDurationSec} sn`;
      ctx.font = `600 13px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.fillText(right, PAGE_W - MX - ctx.measureText(right).width, topY + 22);
      ctx.strokeStyle = C.borderStrong; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(MX, topY + 34); ctx.lineTo(PAGE_W - MX, topY + 34); ctx.stroke();
    },
  });

  for (const scene of model.scenes) {
    const innerW = CW - 32;
    mCtx.font = `400 14px ${F_SANS}`; const noteLines = wrapText(mCtx, scene.visualNote, innerW);
    mCtx.font = `400 12.5px ${F_MONO}`;
    const imgLines = scene.imagePrompt ? wrapText(mCtx, scene.imagePrompt, innerW - 18) : [];
    const motLines = scene.motionPrompt ? wrapText(mCtx, scene.motionPrompt, innerW - 18) : [];
    const cardH = 70 + noteLines.length * 20 + (imgLines.length ? 38 + imgLines.length * 18 : 0) + (motLines.length ? 38 + motLines.length * 18 : 0) + (scene.audioCue ? 26 : 0);

    blocks.push({
      height: cardH + 14,
      draw: (ctx, topY) => {
        drawBox(ctx, MX, topY, CW, cardH, C.card);
        ctx.fillStyle = C.surface; ctx.fillRect(MX + 1, topY + 1, CW - 2, 34);
        ctx.font = `600 13px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.fillText(`SAHNE ${scene.indexLabel} · ${scene.timecodeLabel}`, MX + 14, topY + 22);
        ctx.font = `600 14px ${F_SANS}`; ctx.fillStyle = C.ink; ctx.fillText(scene.title, MX + 215, topY + 22);
        const rightMeta = `${scene.angleLabel} · ${scene.durationLabel}`;
        ctx.font = `500 12px ${F_MONO}`; ctx.fillStyle = C.muted; ctx.fillText(rightMeta, PAGE_W - MX - 14 - ctx.measureText(rightMeta).width, topY + 22);

        let y = drawLines(ctx, noteLines, MX + 16, topY + 54, 20, `400 14px ${F_SANS}`, C.body) + 6;
        if (imgLines.length) {
          ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.muted; ctx.fillText('İLK KARE (IMAGE) PROMPT', MX + 16, y + 10);
          y = drawLines(ctx, imgLines, MX + 24, y + 26, 18, `400 12.5px ${F_MONO}`, C.ink) + 8;
        }
        if (motLines.length) {
          ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.fillText(`I2V HAREKET PROMPT (${model.engineLabel.toUpperCase()})`, MX + 16, y + 10);
          y = drawLines(ctx, motLines, MX + 24, y + 26, 18, `400 12.5px ${F_MONO}`, C.ink) + 8;
        }
        if (scene.audioCue) {
          ctx.font = `500 12px ${F_SANS}`; ctx.fillStyle = C.sage; ctx.fillText(`Ses / ASMR: ${scene.audioCue}`, MX + 16, y + 8);
        }
      },
    });
  }

  if (model.negativePrompt || model.etsyTags.length) {
    mCtx.font = `400 12.5px ${F_MONO}`;
    const negLines = model.negativePrompt ? wrapText(mCtx, model.negativePrompt, CW - 32) : [];
    const tagLines = model.etsyTags.length ? wrapText(mCtx, model.etsyTags.join(', '), CW - 32) : [];
    const boxH = 20 + (negLines.length ? 36 + negLines.length * 18 : 0) + (tagLines.length ? 34 + tagLines.length * 18 : 0);
    blocks.push({
      height: boxH + 12,
      draw: (ctx, topY) => {
        drawBox(ctx, MX, topY, CW, boxH, C.surface);
        let y = topY + 24;
        if (negLines.length) {
          ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.muted; ctx.fillText('NEGATİF PROMPT', MX + 16, y);
          y = drawLines(ctx, negLines, MX + 16, y + 20, 18, `400 12.5px ${F_MONO}`, C.body) + 10;
        }
        if (tagLines.length) {
          ctx.font = `600 11px ${F_MONO}`; ctx.fillStyle = C.sage; ctx.fillText(`ETSY 13 SEO ETİKETİ (${model.etsyTags.length})`, MX + 16, y);
          drawLines(ctx, tagLines, MX + 16, y + 20, 18, `400 12.5px ${F_MONO}`, C.ink);
        }
      },
    });
  }
  return blocks;
}

function createPageCanvas(height: number, pageBlocks: RenderBlock[], model: ProjectSheetModel, pageNum: number, totalPages: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D bağlamı oluşturulamadı.');
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, PAGE_W, height);
  let y = MT;
  for (const b of pageBlocks) { b.draw(ctx, y); y += b.height; }
  const footY = height - 32;
  ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(MX, footY - 16); ctx.lineTo(PAGE_W - MX, footY - 16); ctx.stroke();
  ctx.font = `400 12px ${F_MONO}`; ctx.fillStyle = C.muted;
  ctx.fillText(`ParçaStrateji · ${model.projectId} · ${model.engineLabel} (${model.aspectRatio})`, MX, footY);
  const pt = `Sayfa ${pageNum} / ${totalPages}`;
  ctx.fillText(pt, PAGE_W - MX - ctx.measureText(pt).width, footY);
  return canvas;
}

export async function renderProjectSheetCanvases(project: StudioProject, mode: 'paginated' | 'single'): Promise<HTMLCanvasElement[]> {
  if (typeof document === 'undefined') throw new Error('Tarayıcı ortamı bulunamadı.');
  if (document.fonts?.ready) { try { await document.fonts.ready; } catch { /* fallback */ } }
  const model = buildProjectExportSheetModel(project);
  const productImg = model.productPhotoUrl ? await loadImageSafe(model.productPhotoUrl) : null;
  const mCanvas = document.createElement('canvas'); mCanvas.width = PAGE_W; mCanvas.height = 100;
  const mCtx = mCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas 2D bağlamı oluşturulamadı.');
  const blocks = buildBlocks(mCtx, model, productImg);

  if (mode === 'single') {
    const h = Math.max(A4_H, MT + blocks.reduce((s, b) => s + b.height, 0) + MB + 24);
    return [createPageCanvas(h, blocks, model, 1, 1)];
  }
  const usableH = A4_H - MT - MB;
  const pages: RenderBlock[][] = [[]];
  let curH = 0;
  for (const b of blocks) {
    if (curH > 0 && curH + b.height > usableH) { pages.push([b]); curH = b.height; }
    else { pages[pages.length - 1].push(b); curH += b.height; }
  }
  return pages.map((pb, i) => createPageCanvas(A4_H, pb, model, i + 1, pages.length));
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportProjectAsPng(project: StudioProject): Promise<{ filename: string; width: number; height: number }> {
  const [canvas] = await renderProjectSheetCanvases(project, 'single');
  const filename = buildProjectExportFilename(project, 'png');
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG oluşturulamadı.'))), 'image/png'));
  triggerBlobDownload(blob, filename);
  return { filename, width: canvas.width, height: canvas.height };
}

export async function exportProjectAsPdf(project: StudioProject): Promise<{ filename: string; pageCount: number }> {
  const canvases = await renderProjectSheetCanvases(project, 'paginated');
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  canvases.forEach((canvas, idx) => {
    if (idx > 0) doc.addPage('a4', 'portrait');
    doc.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });
  const filename = buildProjectExportFilename(project, 'pdf');
  triggerBlobDownload(doc.output('blob'), filename);
  return { filename, pageCount: canvases.length };
}
