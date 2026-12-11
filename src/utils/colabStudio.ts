/**
 * Colab Video Studio Integration Engine (Pure Logic & Safe Bridge Contracts).
 *
 * Connects any user-hosted Google Colab Video Studio notebook (via Ngrok, Cloudflare Tunnel,
 * Gradio Live, LocalTunnel, or localhost bridge) directly into the Prodüksiyon stage for:
 * - FLUX 3 Klein (High-speed photorealistic keyframe & product photography generation)
 * - MiniMax H3   (Image-to-Video & Text-to-Video cinematic motion generation)
 */

export type ColabEngineId = 'flux3_klein' | 'minimax_h3';

export type ColabAspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export type ColabCameraMotion =
  | 'subtle_dolly_in'
  | 'slow_orbit'
  | 'macro_pan_right'
  | 'handheld_natural'
  | 'topdown_drift'
  | 'static_living_still';

export interface ColabConnectionConfig {
  baseUrl: string;
  authToken: string;
  fluxEndpointPath: string;
  minimaxEndpointPath: string;
  healthEndpointPath: string;
}

export interface ColabGenerationParams {
  engine: ColabEngineId;
  sceneId: string;
  sceneTitle: string;
  prompt: string;
  negativePrompt: string;
  aspectRatio: ColabAspectRatio;
  /** FLUX 3 Klein specific */
  steps: number;
  guidanceScale: number;
  seed: number | null;
  /** MiniMax H3 specific */
  durationSec: 5 | 6 | 10;
  fps: 24 | 30;
  cameraMotion: ColabCameraMotion;
  /** Optional input frame (data URL or HTTPS URL) for I2I or MiniMax H3 I2V */
  referenceImageUrl: string | null;
}

export interface ColabStudioAsset {
  id: string;
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  engine: ColabEngineId;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  prompt: string;
  aspectRatio: ColabAspectRatio;
  seed: number | null;
  durationSec?: number;
  cameraMotion?: ColabCameraMotion;
  latencyMs?: number;
  createdAt: string;
}

export const COLAB_CONFIG_STORAGE_KEY = 'parca_colab_video_studio_config_v1';
export const COLAB_ASSETS_STORAGE_KEY = 'parca_colab_video_studio_assets_v1';

export const DEFAULT_COLAB_CONNECTION: ColabConnectionConfig = {
  baseUrl: '',
  authToken: '',
  fluxEndpointPath: '/generate/flux-klein',
  minimaxEndpointPath: '/generate/minimax-h3',
  healthEndpointPath: '/health',
};

export const COLAB_ENGINE_META: Record<
  ColabEngineId,
  {
    id: ColabEngineId;
    name: string;
    shortName: string;
    mediaType: 'image' | 'video';
    tagline: string;
    defaultPath: string;
  }
> = {
  flux3_klein: {
    id: 'flux3_klein',
    name: 'FLUX 3 Klein',
    shortName: 'FLUX 3 Klein',
    mediaType: 'image',
    tagline: 'Hızlı yüksek kaliteli ürün fotoğrafı, sahne açılış karesi ve keyframe üretimi',
    defaultPath: '/generate/flux-klein',
  },
  minimax_h3: {
    id: 'minimax_h3',
    name: 'MiniMax H3',
    shortName: 'MiniMax H3',
    mediaType: 'video',
    tagline: 'FLUX keyframe’ini veya metni sinematik kamera hareketli 5–10 sn videoya dönüştür',
    defaultPath: '/generate/minimax-h3',
  },
};

export const COLAB_CAMERA_MOTION_LABELS: Record<ColabCameraMotion, { label: string; cue: string }> = {
  subtle_dolly_in: { label: 'Yavaş Yaklaşma (Dolly In)', cue: 'smooth slow dolly push-in toward subject' },
  slow_orbit: { label: 'Yumuşak Yörünge (Orbit)', cue: 'gentle 15-degree orbital camera arc around hero product' },
  macro_pan_right: { label: 'Makro Yatay Kaydırma', cue: 'slow macro lateral pan highlighting surface texture' },
  handheld_natural: { label: 'Doğal El Kamerası', cue: 'subtle organic handheld micro-motion, authentic lifestyle feel' },
  topdown_drift: { label: 'Üstten Süzülme (Flatlay)', cue: 'calm top-down overhead drift over table composition' },
  static_living_still: { label: 'Sabit Kamera · Canlı Işık', cue: 'locked tripod frame with natural shifting ambient light and gentle movement' },
};

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
]);

function isPrivateLanIpv4(hostname: string): boolean {
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/**
 * Validates and normalizes a Colab Video Studio endpoint URL.
 * Allows HTTPS public tunnels (ngrok, trycloudflare, gradio.live, loca.lt, custom HTTPS domains)
 * and explicit localhost/127.0.0.1 for local Mac/PC bridge users, while strictly blocking
 * cloud metadata IPs and internal private LAN SSRF targets.
 */
export function validateColabEndpointUrl(rawUrl: string): {
  ok: true;
  normalizedBaseUrl: string;
} | {
  ok: false;
  error: string;
} {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {
      ok: false,
      error: 'Lütfen Colab Video Studio sunucu URL’sini girin (ör. https://xxxx.ngrok-free.app).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Geçerli bir URL girin (https:// veya yerel http://localhost:PORT).',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return {
      ok: false,
      error: 'Güvenlik için yalnızca HTTPS Colab tünel adresleri (ngrok / cloudflare / gradio) veya http://localhost desteklenir.',
    };
  }

  if (BLOCKED_METADATA_HOSTS.has(hostname) || isPrivateLanIpv4(hostname)) {
    return {
      ok: false,
      error: 'Dahili ağ veya bulut metadata adreslerine bağlantı engellendi.',
    };
  }

  return {
    ok: true,
    normalizedBaseUrl: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`,
  };
}

export function normalizeEndpointPath(rawPath: string | undefined, fallback: string): string {
  const cleaned = String(rawPath ?? '').trim();
  if (!cleaned) return fallback;
  if (cleaned.includes('..') || cleaned.includes('://')) return fallback;
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function buildColabTargetUrl(baseUrl: string, endpointPath: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = normalizeEndpointPath(endpointPath, '/');
  return `${cleanBase}${cleanPath}`;
}

/**
 * Builds the standardized JSON payload sent to the user's Colab Video Studio API
 * for either FLUX 3 Klein or MiniMax H3.
 */
export function buildColabGeneratePayload(params: ColabGenerationParams): Record<string, unknown> {
  const motionMeta = COLAB_CAMERA_MOTION_LABELS[params.cameraMotion] ?? COLAB_CAMERA_MOTION_LABELS.subtle_dolly_in;

  if (params.engine === 'flux3_klein') {
    return {
      model: 'flux-3-klein',
      engine: 'flux3_klein',
      scene_id: params.sceneId,
      prompt: params.prompt.trim(),
      negative_prompt: params.negativePrompt.trim(),
      aspect_ratio: params.aspectRatio,
      steps: Math.max(4, Math.min(50, Math.round(params.steps))),
      guidance_scale: Math.max(1, Math.min(15, Number(params.guidanceScale) || 3.5)),
      seed: params.seed,
      reference_image: params.referenceImageUrl || null,
    };
  }

  return {
    model: 'minimax-h3',
    engine: 'minimax_h3',
    scene_id: params.sceneId,
    prompt: `${params.prompt.trim()}${motionMeta.cue ? `, ${motionMeta.cue}` : ''}`,
    negative_prompt: params.negativePrompt.trim(),
    aspect_ratio: params.aspectRatio,
    duration_sec: params.durationSec,
    fps: params.fps,
    camera_motion: params.cameraMotion,
    first_frame_image: params.referenceImageUrl || null,
    seed: params.seed,
  };
}

/**
 * Extracts a usable image/video URL or data URI from common Colab FastAPI / Gradio response shapes.
 */
export function extractColabMediaOutput(
  payload: unknown,
  expectedType: 'image' | 'video'
): { mediaUrl: string; seed: number | null } | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const seed = typeof obj.seed === 'number' && Number.isFinite(obj.seed) ? obj.seed : null;

  const directKeys =
    expectedType === 'video'
      ? ['video_url', 'videoUrl', 'media_url', 'mediaUrl', 'url', 'output_url']
      : ['image_url', 'imageUrl', 'media_url', 'mediaUrl', 'url', 'output_url'];

  for (const k of directKeys) {
    const val = obj[k];
    if (typeof val === 'string' && (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('data:'))) {
      return { mediaUrl: val, seed };
    }
  }

  const base64Keys =
    expectedType === 'video'
      ? ['video_base64', 'videoBase64', 'base64']
      : ['image_base64', 'imageBase64', 'base64'];

  const mime = expectedType === 'video' ? 'video/mp4' : 'image/png';
  for (const k of base64Keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim().length > 24) {
      const cleaned = val.trim();
      const mediaUrl = cleaned.startsWith('data:') ? cleaned : `data:${mime};base64,${cleaned}`;
      return { mediaUrl, seed };
    }
  }

  return null;
}

/**
 * Ready-to-paste FastAPI bridge snippet so the user can plug their existing
 * Google Colab Video Studio (FLUX 3 Klein + MiniMax H3) directly into this app in 60 seconds.
 */
export function buildColabBridgeSnippet(): string {
  return `# Colab Video Studio — ParçaStrateji Köprü Hücresi (FastAPI + Ngrok/Cloudflare)
# Mevcut FLUX 3 Klein ve MiniMax H3 fonksiyonlarınızı aşağıdaki 2 uç noktaya bağlayın:

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel
from typing import Optional

app = FastAPI()
BRIDGE_TOKEN = ""  # İsteğe bağlı güvenlik anahtarı

def verify_auth(authorization: Optional[str]):
    if BRIDGE_TOKEN and authorization != f"Bearer {BRIDGE_TOKEN}":
        raise HTTPException(status_code=401, detail="Yetkisiz istek")

class FluxRequest(BaseModel):
    prompt: str
    negative_prompt: str = ""
    aspect_ratio: str = "9:16"
    steps: int = 20
    guidance_scale: float = 3.5
    seed: Optional[int] = None
    reference_image: Optional[str] = None

class MinimaxRequest(BaseModel):
    prompt: str
    negative_prompt: str = ""
    aspect_ratio: str = "9:16"
    duration_sec: int = 5
    fps: int = 24
    camera_motion: str = "subtle_dolly_in"
    first_frame_image: Optional[str] = None
    seed: Optional[int] = None

@app.get("/health")
def health(authorization: Optional[str] = Header(default=None)):
    verify_auth(authorization)
    return {"ok": True, "models": ["flux-3-klein", "minimax-h3"]}

@app.post("/generate/flux-klein")
def gen_flux(req: FluxRequest, authorization: Optional[str] = Header(default=None)):
    verify_auth(authorization)
    # image_b64 = run_flux3_klein(req.prompt, ...)
    return {"image_base64": "...", "seed": req.seed or 42}

@app.post("/generate/minimax-h3")
def gen_minimax(req: MinimaxRequest, authorization: Optional[str] = Header(default=None)):
    verify_auth(authorization)
    # video_url_or_b64 = run_minimax_h3(req.prompt, first_frame=req.first_frame_image, ...)
    return {"video_url": "https://...", "seed": req.seed or 42}`;
}

export function loadColabConfig(): ColabConnectionConfig {
  if (typeof window === 'undefined') return DEFAULT_COLAB_CONNECTION;
  try {
    const raw = window.localStorage.getItem(COLAB_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_COLAB_CONNECTION;
    const parsed = JSON.parse(raw) as Partial<ColabConnectionConfig>;
    return {
      baseUrl: String(parsed.baseUrl ?? ''),
      authToken: String(parsed.authToken ?? ''),
      fluxEndpointPath: normalizeEndpointPath(parsed.fluxEndpointPath, DEFAULT_COLAB_CONNECTION.fluxEndpointPath),
      minimaxEndpointPath: normalizeEndpointPath(parsed.minimaxEndpointPath, DEFAULT_COLAB_CONNECTION.minimaxEndpointPath),
      healthEndpointPath: normalizeEndpointPath(parsed.healthEndpointPath, DEFAULT_COLAB_CONNECTION.healthEndpointPath),
    };
  } catch {
    return DEFAULT_COLAB_CONNECTION;
  }
}

export function saveColabConfig(config: ColabConnectionConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COLAB_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadColabAssets(projectId?: string): ColabStudioAsset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COLAB_ASSETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const all = parsed as ColabStudioAsset[];
    return projectId ? all.filter((a) => a.projectId === projectId) : all;
  } catch {
    return [];
  }
}

export function saveColabAsset(asset: ColabStudioAsset): ColabStudioAsset[] {
  const existing = loadColabAssets();
  const next = [asset, ...existing.filter((a) => a.id !== asset.id)].slice(0, 60);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COLAB_ASSETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors on large base64 assets
    }
  }
  return next.filter((a) => a.projectId === asset.projectId);
}

export function removeColabAsset(assetId: string, projectId: string): ColabStudioAsset[] {
  const next = loadColabAssets().filter((a) => a.id !== assetId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COLAB_ASSETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  return next.filter((a) => a.projectId === projectId);
}
