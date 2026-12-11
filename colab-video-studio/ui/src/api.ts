// Motor servisiyle (studio serve) konusan ince katman. Tum yollar ayni kaynaktan.

export type License = { name: string; url?: string; warning?: string | null; note?: string | null };
export type ModelInfo = {
  draft_preset?: string | null;
  id: string;
  display_name: string;
  license: License;
  gated?: boolean;
  repo?: string | null;
  audio: boolean;
  modes: string[];
  presets: string[];
  min_vram_gb?: number;
  base_weights_gb: number;
  defaults: Record<string, unknown>;
  constraints: {
    fps: number; dim_multiple: number; frame_base: number; frame_step: number;
    min_frames: number; max_frames: number; default_frames: number;
  };
  mode_inputs: Record<string, { required: InputKey[]; optional: InputKey[] }>;
  components?: ModelComponent[]; shared_gb?: number | null;
};

export type ModelComponent = {
  id: string; label: string; what: string; when: string; gb: number; ready: boolean;
  default?: boolean; core?: boolean; modes?: string[]; presets?: string[]; requires?: string[]; preset_modes?: string[]; opt_in?: boolean;
};
export type InputKey = "first" | "last" | "control" | "ref";
export type BlenderCameraPreset =
  | "scene" | "dolly_in" | "dolly_out" | "table_orbit" | "orbit_360" | "hero_reveal"
  | "macro_sweep" | "crane_up" | "crane_down" | "topdown_spiral" | "whip_pan"
  | "crash_zoom" | "arc_low_angle" | "pedestal_rise" | "slider_lateral"
  | "handheld_breathe" | "bullet_freeze";
export type DirectorConfig = {
  camera_body?: string;
  lens?: string;
  aperture?: string;
  lighting?: string;
  pacing?: string;
  motion?: string;
  bundle?: string;
};
export type DirectorOption = { id: string; label: string; short: string; prompt: string };
export type DirectorMotion = {
  id: string; label: string; category: string; short: string; prompt: string;
  blender_preset: BlenderCameraPreset | null; recommended_mode: string; camera_lora_key: string | null;
};
export type DirectorBundle = { id: string; label: string; short: string; config: DirectorConfig };
export type DirectorCatalog = {
  camera_bodies: DirectorOption[];
  lenses: DirectorOption[];
  apertures: DirectorOption[];
  lighting_moods: DirectorOption[];
  pacing_modes: DirectorOption[];
  motion_categories: { id: string; label: string }[];
  camera_motions: DirectorMotion[];
  blender_presets: { id: BlenderCameraPreset; label: string; category: string; short: string }[];
  bundles: DirectorBundle[];
};
export type StagingBackdrop = { id: string; label: string; top: [number, number, number]; horizon: [number, number, number]; bottom: [number, number, number]; prompt_hint: string };
export type StagingAspect = { id: string; label: string; width?: number; height?: number; ratio?: null };
export type StagingMeta = { backdrops: StagingBackdrop[]; aspects: StagingAspect[] };
export type FabricWrapTemplate = {
  id: string;
  label: string;
  product_type: string;
  default_material: "plush" | "woven";
  description: string;
  available: boolean;
};
export type FabricWrapOutput = {
  id: string;
  template: string;
  label: string;
  material: "plush" | "woven";
  path: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  seconds: number;
};
export type MiniAppField = {
  key: string; label: string; type: "image" | "scene" | "text" | "select" | "number" | "toggle";
  required?: boolean; default?: string | number | boolean; options?: string[];
};
export type MiniAppSpec = {
  id: string; order?: number; name: string; category: string; badge?: string; kind: string;
  gpu?: string; est_cu?: number; motion_id?: string; description: string;
  director?: DirectorConfig; inputs: MiniAppField[]; source?: "builtin" | "custom"; has_comfy_graph?: boolean;
};
export type Shot = {
  id: string; name?: string; mode: string; length?: number; prompt: string;
  first?: string; last?: string; control?: string; ref?: string;
  realism_people?: boolean | null; upscale_2k?: boolean | null;
  audio?: string; audio_caption?: string | null; audio_lock?: boolean; chained_from?: string;
  refs?: string[]; ref_tags?: Record<string, string>; ref_handles?: Record<string, string>; ref_videos?: string[]; ref_audios?: string[]; mask?: string;
  ref_image_size?: "match" | "max"; scene_id?: string;
  director?: DirectorConfig; camera_lora?: string; camera_lora_strength?: number;
  cloud_engine?: string;
  composite?: {
    beauty: string; mask: string; shadow?: string | null; occluder_mask?: string | null;
    shadow_strength?: number; grain?: number; temporal_smooth?: number; relight?: boolean;
  } | null;
  post?: {
    deflicker?: boolean; upscale?: number; upscaler?: "lanczos" | "seedvr2";
    seedvr2_model?: "3b_fp8" | "7b_fp8"; seedvr2_batch?: number;
    target_fps?: number | null; color_grade?: string; sharpen?: number;
  } | null;
  seed?: number; preset?: string; steps?: number; cfg?: number; shift?: number; nag?: number; negative?: string;
  [k: string]: unknown;
};
export type RenderSpec = {
  id: string; scene: string; type?: "still" | "animation"; pass?: "beauty" | "graybox" | "depth" | "mask" | "shadow";
  frame?: number; start?: number; end?: number; fps?: number; samples?: number;
  engine?: "cycles" | "scene"; resolution?: "project" | "scene";
  width?: number; height?: number; protect?: string[]; camera?: string;
  camera_preset?: BlenderCameraPreset;
  images?: Record<string, string>; show?: string[]; hide?: string[];
};
export type RetouchSpec = {
  base: string; mask: string; instruction: string; grow?: number; denoise?: number; refs?: string[];
};
export type RetouchView = {
  queued: boolean; instruction: string; base: string; mask: string;
  base_url: string | null; mask_url: string | null; grow: number; denoise: number; refs: string[];
};
export type PhotoVersion = {
  id: string; label: string; kind: "current" | "old" | "retouch_base";
  path: string; url: string; raw_url?: string;
  mask_url?: string | null; instruction?: string | null;
  created_at: string; mtime?: number; bytes: number; active: boolean;
};
export type RetouchEnhanceResult = {
  engine: "claude" | "local";
  improved_instruction: string;
  diagnosis: string;
  mask_feedback: string;
  warnings: string[];
  suggested_refs: string[];
  suggested_grow: number;
  mask_info: {
    coverage_pct: number;
    bbox: number[] | null;
    has_hollow_holes: boolean;
    hole_ratio: number;
    warnings: string[];
  };
};
export type PhotoBox = { bbox: [number, number, number, number]; desc: string };
export type WorkspaceVideoItem = {
  id: string;
  project: string;
  shot_id: string;
  shot_name: string;
  run_id: string | null;
  version_label: string;
  kind: "version" | "current" | "draft";
  active: boolean;
  model: string;
  preset?: string | null;
  steps?: number | null;
  seed?: number | null;
  realism_people?: boolean | null;
  upscale_2k?: boolean | null;
  audio_lock?: boolean;
  note?: string;
  prompt?: string;
  created_at?: string | null;
  url: string;
};

export type PhotoHistoryItem = {
  run_id: string; label: string; note?: string; model: string | null; profile: string | null;
  variant: "distilled" | "base"; upsample_prompt: boolean;
  seed: number | null; megapixels: number | null; boxes: number; refs: number;
  prompt: string; full_prompt?: string; bytes: number; seconds: number | null; gpu: string | null;
  sha256: string | null; created_at: string | null; active: boolean; has_graph: boolean; url: string | null;
};
export type PhotoSpec = {
  id: string; name?: string; layout?: string | null; refs?: string[]; ref_tags?: Record<string, string>; ref_handles?: Record<string, string>; prompt: string;
  boxes?: PhotoBox[]; seed?: number; megapixels?: number; upscale?: number; denoise?: number;
  variant?: "distilled" | "base" | "full" | "turbo"; upsample_prompt?: boolean;
  edit_mode?: "standard" | "multi_angle" | "relight" | "next_scene" | "any_angle" | "outpaint_360" | "remove_bg" | "moge_depth";
  lightning?: boolean;
  lora?: string; lora_strength?: number;
  cloud_engine?: string;
  restore?: { source: string; masks: string[]; shadow?: string; shadow_strength?: number; grain?: number }; lock?: string[]; base?: string; area?: string[]; overlays?: string[];
  director?: DirectorConfig;
  retouch?: RetouchSpec;
};
export type ProjectFile = {
  project: string; model: string; width: number; height: number; fps?: number; notes?: string;
  defaults?: Record<string, unknown>; shots: Shot[]; renders?: RenderSpec[]; photos?: PhotoSpec[]; scenes?: SceneSpec[];
  auto_qc?: boolean; post?: Record<string, unknown> | null; edit?: Record<string, unknown> | null;
  components?: string[] | null; [k: string]: unknown;
};
export type AssetSlotPick = { asset_id: string; ref_id?: string | null; note?: string };
export type ScenePipelineMode = "photo_only" | "multi_engine" | "direct_ref" | "direct_control";
export type SceneMotionIntensity = "subtle" | "medium" | "dynamic";
export type SceneSpec = {
  id: string; name: string; pipeline_mode: ScenePipelineMode; target_model: string;
  main_character?: AssetSlotPick | null; extra_characters?: AssetSlotPick[];
  main_product?: AssetSlotPick | null; secondary_objects?: AssetSlotPick[];
  environment?: AssetSlotPick | null; visual_style?: AssetSlotPick | null;
  lighting?: AssetSlotPick | null; camera?: AssetSlotPick | null;
  action_prompt: string; soundscape?: string; music?: string;
  camera_movement: string; motion_intensity: SceneMotionIntensity;
  duration_s: number; preset?: string | null; seed?: number | null;
  ref_image_size?: "match" | "max";
  control_video?: string | null; mask_video?: string | null; layout_image?: string | null;
  photo_variant?: "distilled" | "base"; upsample_prompt?: boolean; boxes?: PhotoBox[];
};
export type SceneBuilderMeta = {
  roles: Record<string, { label: string; category: LibraryCategoryId; directive: string }>;
  camera_presets: { id: string; label: string; prompt: string }[];
  motion_presets: { id: string; label: string; prompt: string }[];
  model_budgets: Record<string, { max_refs: number; ideal_max: number; native_ref: boolean; audio: boolean }>;
  pipeline_modes: { id: ScenePipelineMode; label: string; hint: string }[];
};
export type SceneRefMapItem = {
  index: number; tag: string; role: string; role_label: string;
  asset_id: string; asset_name: string; category: LibraryCategoryId;
  ref_id: string | null; ref_kind: string | null; ref_slot: string | null; ref_url: string | null;
  instruction: string; anchor: string;
  deterministic_protection?: DeterministicProtection;
};
export type SceneCompilePreview = {
  scene: SceneSpec; target_model: string; target_model_name: string; pipeline_mode: ScenePipelineMode;
  frames: number; fps: number; actual_seconds: number;
  slot_budget: { used: number; selected: number; max: number; ideal_max: number };
  has_protected_product: boolean;
  reference_map: SceneRefMapItem[];
  compiled_photo_prompt: string; compiled_video_prompt: string;
  warnings: string[];
  policy_blocks?: string[];
};
export type Asset = { name: string; path: string; url: string; bytes: number; duration_s?: number };
export type ShotHistoryItem = {
  run_id: string; label: string; note?: string; model: string | null; profile: string | null;
  seed: number | null; preset: string | null; steps?: number | null; sampler?: string | null;
  realism_people?: boolean | null; upscale_2k?: boolean | null; audio_lock?: boolean;
  mode: string | null; prompt: string; full_prompt?: string;
  bytes: number; seconds: number | null; gpu: string | null; sha256: string | null;
  created_at: string | null; active: boolean; has_graph: boolean; url: string | null;
};
export type ProjectRevisionItem = {
  rev_id: string; version: number; current: boolean; created_at: string; created_ts: number;
  model: string | null; shot_count: number; photo_count: number; components: string[];
  diffs: string[]; bytes: number;
};
export type TrashProjectItem = {
  trash_id: string; name: string; model: string | null; shots: number; photos: number;
  deleted_ts: number; deleted_at: string;
};
export type QcReport = {
  score: number; verdict: "pass" | "warn" | "fail"; summary: string;
  mean_ssim: number; min_ssim: number; mean_delta_e: number; sharpness_ratio: number;
  frames_checked: number; total_frames: number;
  beauty_source: string; mask_source: string | null; checked_at: string;
};
export type ShotView = {
  /** awaiting_render: eksik girdilerin hepsi tanımlı bir Blender çıktısından gelecek (önce render alınır). */
  id: string; state: "fresh" | "pending" | "missing_input" | "awaiting_render"; frames: number; seconds: number;
  settings: Record<string, unknown>;
  inputs: Partial<Record<InputKey, { ref: string; exists: boolean; url: string | null; render?: string | null }>>;
  output: { url: string; bytes: number; created_at?: string; gen_seconds?: number; stale: boolean; raw_url?: string | null; qc?: QcReport | null } | null;
  drafts?: DraftView[];
};
/** Taslak klip (05_outputs/drafts): shot'ın belirli bir seed ile taslak kalitesinde üretilmiş hâli. */
export type DraftView = { seed: number; url: string; bytes: number; created_at?: string; gen_seconds?: number; stale: boolean };
export type RenderView = {
  id: string; scene: string; implicit: boolean; type: "still" | "animation"; pass: "beauty" | "graybox" | "depth" | "mask" | "shadow";
  frame: number | null; start: number | null; end: number | null; fps: number | null; samples: number | null;
  target: string; state: "fresh" | "pending"; url: string | null; bytes: number | null;
  seconds: number | null; frames: number | null; rendered_at: string | null;
};
/** Fotoğraf modeliyle üretilecek kare (project.json `photos`); çıktı 04_assets/keyframes/<id>.png. */
export type PhotoView = {
  id: string; name: string | null; state: "fresh" | "pending" | "missing_input" | "awaiting_render"; error: string | null;
  stale_reason?: string | null; profile?: string | null;
  inputs: { key: string; ref: string; exists: boolean; url: string | null; render: boolean; photo?: string | null }[];
  target: string; boxes: number; url: string | null; created_at: string | null; gen_seconds: number | null;
  /** Teslimlik görsel (ürün geri oturtulmuş + bindirmeler): 05_outputs/gorseller/<id>.jpg */
  final_url?: string | null; restore?: boolean; overlays?: number;
  retouch?: RetouchView | null;
  versions?: PhotoVersion[];
  drafts?: DraftView[];
};
/** Fotoğraf projelerinin varsayılan `model` değeri (motor: catalog.PHOTO_ADAPTERS). */
export const PHOTO_MODEL_ID = "flux3_klein";
export const PHOTO_MODEL_NAME = "FLUX 3 Image Klein";
export type PhotoModel = {
  id: string; name: string; gb: number; gated: boolean; repo: string; license: License;
  profiles?: Record<string, { gb: number; min_vram_gb: number; variant: string; note: string }>;
  supports_t2i?: boolean; supports_boxes?: boolean; supports_upsampler?: boolean;
  constraints?: {
    dim_multiple: number; max_refs: number; min_megapixels: number; max_megapixels: number;
    default_megapixels: number; max_upscale: number;
  };
};
export type Note = {
  id: string; shot: string; text: string; status: "open" | "review_requested" | "resolved"; severity?: "low" | "medium" | "high";
  created_at: string; resolution: string | null; resolved_at: string | null;
};
/** Hazır shot tarifi; prompt içindeki {product} ürün tarifiyle doldurulur. */
export type ShotTemplate = { id: string; label: string; what: string; mode: string; needs: string; prompt: string; sound?: string };
export type ImportReport = {
  kind: "catalog" | "project" | "folder"; projects: string[]; errors: { product: string; error: string }[];
  created?: string[]; updated?: string[]; unchanged?: string[]; renders?: number; photos?: number;
  warnings?: string[];
};
export type RunEstimate = { gb: number; seconds: number; cu: number };
export type ProjectDetail = {
  download?: { pending_gb: number; by_shot: Record<string, number> };
  estimate?: { gpu: string; rate: number; budget_cu: number; pending: RunEstimate; by_shot: Record<string, RunEstimate> };
  name: string; dir: string; valid: boolean; errors: string[]; project: ProjectFile | null;
  awaiting_render?: string[];
  photos?: PhotoView[]; photo_model?: PhotoModel;
  /** Fotoğraf projesi: video modeli ve shot yok; yalnız Sahne + Fotoğraf aşamaları. */
  photo_only?: boolean;
  model: ModelInfo | null; shots: ShotView[]; scenes: { name: string; bytes: number }[]; renders: RenderView[];
  assets: Record<"keyframes" | "references" | "control" | "scenes", Asset[]> & { designs?: Asset[]; audio?: Asset[]; deliverables?: Asset[]; blender_videos?: Asset[] };
  notes: Note[];
  final?: FinalView | null;
  cu_spent_total?: number;
};
export type VoiceoverTrackOpt = {
  file?: string | null;
  lines?: { id: string; text: string; voice?: string | null; file?: string | null; start_s?: number | null }[];
  engine?: "auto" | "file" | "breeze_tts" | "voicestudio" | "macos_say" | "edge_tts";
  voice?: string | null;
  lang?: "tr" | "en";
};
export type EditOptions = {
  transition: "cut" | "fade"; transition_s: number; keep_audio: boolean; music: string | null; music_volume: number;
  music_duck_db?: number; clip_audio_volume?: number | null;
  voiceover?: VoiceoverTrackOpt | null;
  captions?: { enabled: boolean; timing?: "lines" | "transcribe"; burn_in?: boolean } | null;
  targets?: ("etsy" | "social")[] | null;
  beat_sync?: boolean;
  end_card: boolean; end_card_s: number; aspects: string[]; fit: "crop" | "blur";
};
export type FinalOutput = { aspect: string; file: string; width: number; height: number; bytes: number; seconds: number; url: string; target?: "etsy" | "social" };
/** Son kurgu: 05_outputs/final altındaki dosyalar ve kullanılan ayarlar. */
export type FinalView = { created_at: string; options: EditOptions; clips: string[]; missing: string[]; outputs: FinalOutput[] };
export type Brand = { name: string; tagline: string; cta: string; color: string; background: string; logo: string | null };
export type ClaudeStatus = {
  found: boolean; exe: string | null; registered: boolean; skill_installed: boolean;
  skill_path: string; mcp_name: string; manual_command: string;
};
export type ReviewStart = { notes: Note[]; claude_found: boolean; job: Job | null; prompt: string };
export type ProjectSummary = {
  name: string; valid: boolean; model: string | null; model_label?: string | null; width: number | null; height: number | null;
  shots: number; rendered: number; thumb: string | null; thumbs?: string[]; updated_at: number;
  layers?: { final: string | null; frame: string | null; graybox: string | null };
  purpose?: string | null; pending_shots?: number; pending_renders?: number; scenes?: number; renders?: number;
  photos?: number; ready_photos?: number; pending_photos?: number; photo_only?: boolean;
  cu_spent_total?: number;
};
export type DeliveredItem = {
  id: string; project: string; name: string; rel: string; url: string;
  kind: "image" | "video"; bytes: number; ts: number;
};
export type Telemetry = {
  t: number;
  cpu: number | null;
  cpu_cores?: number | null;
  ram_used: number | null;
  ram_total: number | null;
  disk_used: number | null;
  disk_total: number | null;
  gpu: {
    name: string;
    util: number;
    vram_used: number;
    vram_total: number;
    temp: number;
    power_w?: number | null;
    power_limit_w?: number | null;
  } | null;
};
export type KeptSessionInfo = {
  name: string;
  gpu: string;
  model: string;
  profile?: string | null;
  expires: number;
};
export type SessionTelemetryEntry = {
  source: "job" | "kept" | "session";
  job_id: string | null;
  project: string | null;
  projects?: string[];
  kind: Job["kind"] | null;
  session: string | null;
  gpu_label?: string | null;
  gpu_info: GpuInfo | string | null;
  telemetry: Telemetry | null;
  session_started_at?: number | null;
  gpu_rate?: number | null;
  cu_live?: number;
  phase?: string | null;
  kept?: KeptSessionInfo | null;
};
export type SessionTelemetry = {
  connected: boolean;
  source: "job" | "session" | null;
  job_id: string | null;
  session: string | null;
  gpu_info: GpuInfo | string | null;
  telemetry: Telemetry | null;
  kept: KeptSessionInfo | null;
  kept_sessions?: KeptSessionInfo[];
  max_concurrent_sessions?: number;
  sessions?: SessionTelemetryEntry[];
};
export type GpuInfo = { name?: string; vram_gb?: number; bucket?: string | null; ram_gb?: number; disk_free_gb?: number; cpu_count?: number };
export type JobItem = {
  id: string; state: string; progress?: number; step?: number; steps?: number;
  frames_done?: number; frames_total?: number | null; type?: string; error?: string;
};
export type JobStatus = {
  phase: string; message?: string; local?: boolean;
  jobs?: JobItem[];
  outputs?: JobItem[];
};
export type RunPlanStage = {
  stage: "render" | "photo" | "video" | "media";
  label: string;
  items: string[];
  skipped: number;
  gpu: string;
  rate_per_hour: number;
  model: string | null;
  profile: string | null;
  gb: number;
  est_seconds: number;
  est_cu: number;
  blocked: boolean;
  block_reason: string | null;
};
export type RunPlan = {
  plan_id: string;
  expires_at: number;
  kind: "render" | "photo" | "generate" | "pipeline" | "media";
  projects: string[];
  draft: boolean;
  force: boolean;
  stages: RunPlanStage[];
  total_items: number;
  total_seconds: number;
  total_cu: number;
  balance_cu: number | null;
  max_cu_per_job: number;
  exceeds_cap: boolean;
  insufficient_balance: boolean;
  nothing_to_do: boolean;
  warnings: string[];
  fallback_gpu?: string | null;
  gpu_options: { id: string; rate_per_hour: number }[];
};
export type StageTiming = { started_at?: number; seconds?: number };
export type Job = {
  id: string; kind: "generate" | "render" | "pipeline" | "photo" | "media" | "cloud" | "resume" | "review"; project: string; projects: string[]; params: Record<string, unknown>;
  state: "queued" | "running" | "done" | "error" | "cancelled"; cancelling: boolean;
  status: JobStatus | null; lines: string[]; line_count: number; error: string | null; error_code: string | null;
  gpu: GpuInfo | string | null; telemetry: Telemetry | null; history: (number | null)[][];
  delivered?: DeliveredItem[];
  stage_times?: Record<string, StageTiming>;
  session_started_at?: number | null;
  session_name?: string | null;
  gpu_rate?: number | null;
  cu_live?: number | null;
  result: {
    done?: string[]; failed?: { id?: string; name?: string; error?: string }[]; skipped?: string[];
    cu_spent?: number; cu_isolated?: boolean; est_usd_spent?: number; seconds?: number; summary?: string;
    planned_stages?: string[]; completed_stages?: string[]; remaining_stages?: string[];
  } | null;
  created_at: number; started_at: number | null; finished_at: number | null;
};
export type Doctor = {
  colab: {
    found: boolean; logged_in: boolean; exe?: string | null; error?: string | null;
    balance?: number; rate_per_hour?: number; active?: number; sessions?: string[];
  };
  blender: { found: boolean; version?: string | null; exe?: string };
  ffmpeg: { found: boolean; install?: string | null };
};
export type LoginSnap = { state: "idle" | "starting" | "need_code" | "verifying" | "done" | "failed" | "cancelled"; url: string | null; error: string | null; balance: number | null };
export type HfStatus = {
  connected: boolean; name: string | null; role: string | null; token_name: string | null; error: string | null;
  token_page: string; repos: { repo: string; ok: boolean; gated: boolean; url: string; error: string | null }[];
};
export type Accounts = {
  colab: Doctor["colab"] & { login: LoginSnap };
  hf: HfStatus;
  claude: { found: boolean; logged_in: boolean; plan: string | null; method: string | null; error: string | null; registered: boolean; skill_installed: boolean; manual_command: string };
};
export type Settings = {
  onboarded: boolean;
  drive_backup: { enabled: boolean; path: string | null; folder: string };
  wait_capacity_min: number; render_gpu: string; photo_gpu?: string; photo_draft_gpu?: string; generate_gpu: string; fallback_gpu?: string | null; webhook_url: string | null; max_cu_per_job: number; max_concurrent_sessions?: number; keep_session_min: number; brand: Brand;
  library_dir?: string | null;
  local_comfy_url?: string | null;
  voicestudio_url?: string | null;
  breeze_tts_url?: string | null;
  ui_mode?: "simple" | "pro";
};
export type ActiveSession = {
  session: string; run_id: string; gpu: string; model: string; profile?: string;
  projects: string[]; started_at: number;
};
export type EtsyExportResult = {
  dir: string; abs_dir: string; zip: string | null; abs_zip: string | null; zip_url?: string;
  photo_count: number; has_video: boolean;
  photos: { id: string; file: string; width: number; height: number; bytes: number; etsy_ok: boolean }[];
  video: { file: string; width?: number; height?: number; duration?: number; bytes: number; trimmed_to_etsy_limit?: boolean } | null;
  warnings: string[];
};
export type LibraryCategoryId = "characters" | "products" | "environments" | "props" | "visual_styles" | "lighting" | "camera";
export type LibrarySlotMeta = { id: string; label: string; prompt_hint: string };
export type LibraryCategoryMeta = { id: LibraryCategoryId; prefix: string; label: string; singular: string; hint: string; slots: LibrarySlotMeta[] };
export type LibraryRef = {
  id: string; slot: string; file: string; kind: "image" | "video" | "audio" | "blend";
  sha256: string; bytes: number; width: number | null; height: number | null;
  caption: string; variation: string | null; created_at: string; exists: boolean; url: string | null;
};
export type LibraryVariation = { id: string; name: string; notes: string };
export type VisualCharacteristics = { identity_anchor: string; palette: string[]; materials: string; extra: Record<string, string> };
export type DeterministicProtection = { enabled: boolean; protect_objects: string[]; print_slot: string; blender_template: string | null };
export type SoulIdentity = {
  trigger_word: string; lora_file: string | null; lora_strength: number;
  lora_target: "flux3_klein" | "flux2_dev" | "qwen_edit" | "qwen_image21" | "wan22" | "ltx25";
  turnaround_project: string | null; trained_at: string | null;
};
export type QwenEditPreset = { id: string; label: string; short: string; prompt: string };
export type QwenEditMeta = { model: string; display_name: string; angles: QwenEditPreset[]; relights: QwenEditPreset[] };
export type SmartMaskResult = {
  method: string; coverage_pct: number; bbox: number[] | null; width: number; height: number;
  mask_data_url: string; saved_path: string | null; saved_url?: string;
};
export type VoiceOption = {
  id: string;
  label: string;
  lang: string;
  engine: "breeze_tts" | "voicestudio" | "edge_tts" | "macos_say" | "windows_sapi";
  kind?: "profile" | "preset" | "design";
  has_ref_text?: boolean;
  gender?: string;
};
export type BreezeTtsProfile = {
  id: string;
  name: string;
  lang: string;
  has_ref_text: boolean;
  is_demo?: boolean;
};
export type BreezeTtsStatus = {
  installed: boolean;
  running: boolean;
  starting?: boolean;
  url?: string | null;
  reason?: string | null;
  device?: string | null;
  dtype?: string | null;
  sample_rate?: number;
  pid?: number | null;
  profiles?: BreezeTtsProfile[];
};
export type VoiceStudioTtsModel = {
  id: string;
  label: string;
  available: boolean;
  supports_cloning: boolean;
  supports_freeform_instruct: boolean;
  sample_rate: number;
};
export type LocalVoiceEngineInfo = {
  id: "chatterbox" | "qwen3_tts" | "seed_vc";
  label: string;
  installed: boolean;
  v2_ready?: boolean;
  installing: boolean;
  message: string;
  error?: string | null;
  dir: string;
  python: string;
  default_model?: string;
  models?: { id: string; label: string }[];
  repo?: string;
};

export type LocalVoiceEnginesStatus = {
  chatterbox: LocalVoiceEngineInfo;
  qwen3_tts: LocalVoiceEngineInfo;
  seed_vc: LocalVoiceEngineInfo;
};

export type VoiceStudioStatus = {
  running: boolean;
  url?: string | null;
  reason?: string | null;
  active_tts?: string | null;
  active_asr?: string | null;
  asr_installed?: boolean;
  device?: string | null;
  tts_models?: VoiceStudioTtsModel[];
};
export type VoiceTimelineCueInput = {
  id?: string;
  start_s: number;
  text: string;
  instruct?: string;
  voice?: string;
  file?: string;
};
export type VoiceTimelineCueMeta = {
  id: string;
  text: string;
  start_s: number;
  end_s: number;
  duration_s: number;
  instruct?: string | null;
};
export type VoiceoverResult = {
  path: string; url?: string; engine: string; model?: string; segments?: number; voice: string; lang?: string;
  duration_s: number; bytes: number; sample_rate: number; text?: string;
  timeline?: VoiceTimelineCueMeta[];
  overlaps?: string[];
  warnings?: string[];
  params?: {
    mode?: string;
    model?: string;
    speed?: number;
    num_step?: number | null;
    guidance_scale?: number | null;
    instruct?: string | null;
    description?: string | null;
    duration?: number | null;
    total_duration_s?: number | null;
    seed?: number | null;
    denoise?: boolean;
    preprocess_prompt?: boolean;
  };
};
export type AdCampaignPreset = {
  id: string; name: string; subtitle: string; default_aspect: string;
  export_aspects: string[]; recommended_model: string; total_duration_s: number;
  est_cu: number; badge: string; default_seedvr2?: boolean;
};
export type AdHookOption = { id: string; label: string; angle: string; text: string; visual_cue: string };
export type AdStoryboardShot = {
  id: string; name: string; role: string; duration_s: number; mode: string;
  director: DirectorConfig; prompt: string; sound: string; vo_line: string; use_avatar?: boolean;
};
export type AdCampaignPreview = {
  product_name: string; description: string; brand_name: string; price_tag: string;
  url: string; url_info?: { fetched: boolean; warning?: string | null; image_url?: string } | null;
  goal: string; preset: AdCampaignPreset; aspect: string; dimensions: number[];
  lang: string; product_image: string; avatar_image: string; recommended_model: string;
  default_seedvr2: boolean; est_cu: number; hooks: AdHookOption[]; selected_hook: string;
  shots: AdStoryboardShot[]; full_vo_script: string; overlay_badges: string[];
};
export type LibraryScope = "global" | "project";
export type LibraryAsset = {
  schema_version: number; id: string; category: LibraryCategoryId; scope?: LibraryScope; name: string; description: string;
  visual_characteristics: VisualCharacteristics; deterministic_protection: DeterministicProtection;
  soul_identity?: SoulIdentity;
  tags: string[]; created_at: string; updated_at: string; associated_projects: string[];
  default_ref_id: string | null; references: LibraryRef[]; variations: LibraryVariation[];
  ref_count: number; image_count: number; thumb_url: string | null;
};
export type LibraryListResp = {
  root: string; total: number; counts: Record<LibraryCategoryId, number>;
  project_counts?: Record<string, number>;
  tags: string[]; categories: LibraryCategoryMeta[]; assets: LibraryAsset[];
};
export type ProjectLibrarySlot = {
  category: LibraryCategoryId; label: string; singular: string; hint: string;
  core: boolean; ready: boolean; assigned: LibraryAsset[]; available_global: LibraryAsset[];
};
export type ProjectLibrarySchema = {
  project: string; total_assigned: number; project_specific_count: number; global_assigned_count: number;
  readiness_score: number; core_ready: number; core_total: number;
  slots: ProjectLibrarySlot[]; project_counts: Record<string, number>;
};
export type RunRow = {
  id: string; kind: Job["kind"]; projects: string[]; state: Job["state"]; started_at: number | null; finished_at: number | null;
  seconds: number | null; cu_spent: number | null; gpu: string | null; vram_gb: number | null; peak_vram_gb: number | null;
  clips: number; renders: number; failed: number; outputs: string[];
};
type Agg = { runs: number; clips: number; renders: number; seconds: number; cu: number };
export type Stats = {
  runs: RunRow[]; totals: { all: Agg; week: Agg };
  projects: {
    name: string; model: string | null; clips_ready: number; clips_total: number;
    photos_ready?: number; photos_total?: number;
    video_seconds: number; gen_seconds: number;
    avg_gen_seconds: number | null; renders_ready: number; renders_total: number; render_seconds: number;
  }[];
};
export type RunKind = "generate" | "render" | "pipeline" | "photo" | "media" | "cloud";
export type CloudProviderStatus = {
  id: "fal" | "gemini" | "openai"; label: string; subtitle: string; key_page: string;
  placeholder: string; connected: boolean; source: "keychain" | "env" | null;
  hint: string | null; models_count: number;
};
export type CloudModelInfo = {
  id: string; name: string; provider: "fal" | "gemini" | "openai"; kind: "video" | "photo";
  badge: string; audio: boolean; est_usd_per_unit: number; unit_label: string;
  note: string; durations?: number[] | null; default_duration_s?: number | null; ready: boolean;
};
export type CloudCatalog = {
  providers: CloudProviderStatus[];
  video_models: CloudModelInfo[];
  photo_models: CloudModelInfo[];
};
export type CloudEstimate = {
  kind: "video" | "photo"; count: number; est_usd_total: number; ready: boolean;
  missing_providers: string[];
  items: { id: string; engine: string; engine_name: string; provider: string; est_usd: number; ready: boolean }[];
};
export type ScheduleItem = {
  id: string; kind: RunKind; projects: string[]; at: number; at_text: string;
  state: "waiting" | "started" | "cancelled" | "missed" | "failed"; job: string | null; error?: string;
};
export type StudioTheme =
  | "anthracite_glass"
  | "atelier_darkroom"
  | "apple_pro"
  | "cinema_blue"
  | "golden_hour"
  | "neon_set"
  | "quiet_night";
export type AIProviderId = "gemini" | "claude" | "openai" | "ollama";
export type AIModelEntry = { id: string; label: string; vision: boolean; tier: string };
export type AIProviderStatus = {
  id: AIProviderId;
  label: string;
  short: string;
  requires_key: boolean;
  supports_vision: boolean;
  configured: boolean;
  source: "keychain" | "env" | "local" | "none";
  key_hint: string | null;
  key_url: string;
  default_model: string;
  default_vision_model: string;
  models: AIModelEntry[];
  ollama_reachable: boolean | null;
  ollama_error: string | null;
};
export type AIConfig = {
  provider: AIProviderId;
  model: string;
  vision_provider: AIProviderId;
  vision_model: string;
  ollama_url: string;
  language: "tr" | "en";
  auto_lint: boolean;
};
export type AIStatus = { ready: boolean; config: AIConfig; providers: AIProviderStatus[] };
export type AILintIssue = { code: string; severity: string; message: string };
export type AIRefineResult = {
  refined_prompt: string;
  changes_summary: string;
  used_handles: string[];
  lint_warnings: AILintIssue[];
  provider: string;
  model: string;
  latency_ms: number;
};
export type AISchematicPin = { handle: string; x: number; y: number; note?: string; role?: string };
export type AISchematicResult = {
  mode: "ai" | "deterministic_fallback";
  photo_prompt: string;
  schematic_spec: string;
  video_cuts: { cut: string; motion: string; audio: string }[];
  used_handles: string[];
  lint_warnings: AILintIssue[];
  provider: string;
  model: string;
  latency_ms: number;
};
export type AIVisionQcScore = {
  file: string;
  overall: number;
  anatomy: number;
  lighting: number;
  product_fidelity: number;
  realism: number;
  issues: string[];
};
export type AIVisionQcResult = {
  best_index: number;
  verdict: string;
  scores: AIVisionQcScore[];
  single_variable_fix_prompt: string;
  fix_lint_warnings: AILintIssue[];
  provider: string;
  model: string;
  latency_ms: number;
};
export type AIChatResult = { reply: string; provider: string; model: string; latency_ms: number };
export type OptimizationMode = "pure" | "smart" | "draft";
export type OptimizationConfig = {
  mode: OptimizationMode;
  hardware_fast_flags: boolean;
  sage_attention: boolean;
  regional_compile: boolean;
  compile_min_batch: number;
  batch_sort: boolean;
  parallel_bootstrap: boolean;
  seedvr2_dynamic_vram: boolean;
  sam2_autocast: boolean;
  nvenc_encode: boolean;
  blender_adaptive: boolean;
  lora_cache_io: boolean;
  persistent_cache_dir: string | null;
};
export type OptimizationModeMeta = {
  id: OptimizationMode; label: string; short: string; badge: string; quality_guarantee: string; summary: string;
};
export type EngineOptRow = {
  id: string; name: string; category: "photo" | "video" | "media" | "3d" | "training";
  recommended_gpu: "T4" | "L4" | "A100" | "G4" | "H100"; alt_gpu: string;
  quality_guarantee: string; speedup: string; cu_saving: string;
  techniques: string[]; note: string;
};
export type GpuTierInfo = {
  name: string; vram_gb: number; cu_per_hour: number; native_fp8: boolean; optix_rt: boolean; best_for: string;
};
export type OptimizationPayload = {
  optimization: OptimizationConfig;
  modes: Record<OptimizationMode, OptimizationModeMeta>;
  engines: EngineOptRow[];
  gpu_tiers: Record<string, GpuTierInfo>;
  studio_theme: StudioTheme;
};
export type HardwareAdvice = {
  recommended_gpu: string; gpu_info: GpuTierInfo; item_count: number;
  compile_supported?: boolean; compile_will_activate: boolean; batch_sort_active: boolean;
  mode: OptimizationMode; quality_guarantee: string; reason: string;
};
export type AuditCheck = {
  id: string; category: string; label: string; status: "ok" | "warn" | "fail"; detail: string;
};
export type AuditCategory = {
  id: string; label: string; ok: number; warn: number; fail: number; total: number; checks: AuditCheck[];
};
export type SystemAuditReport = {
  ok: boolean; score: number; passed: number; warned: number; failed: number; total: number;
  duration_ms: number; timestamp: string; categories: AuditCategory[]; checks: AuditCheck[];
};
export type SettingsResp = { settings: Settings; drive_candidates: string[] };

export class ApiFault extends Error {
  details: string[];
  status: number;
  constructor(status: number, message: string, details: string[] = []) {
    const cleanDetails = (details || []).map((x) => String(x || "").trim()).filter(Boolean);
    super(cleanDetails.length > 0 ? `${message}: ${cleanDetails.join(" · ")}` : message);
    this.status = status;
    this.details = cleanDetails;
  }
}

async function call<T>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: raw ? { "Content-Type": "application/octet-stream" } : body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiFault(0, "Motor servisine ulaşılamıyor. `studio serve` çalışıyor mu?");
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* JSON degil */ }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; details?: string[] };
    throw new ApiFault(res.status, d.error || `istek başarısız (${res.status})`, d.details || []);
  }
  return data as T;
}

export type StartOpts = {
  plan_id?: string;
  only?: string[]; force?: boolean; gpu?: string; fallback_gpu?: string | null; wait_capacity_min?: number; draft?: boolean; seeds?: number[];
  stages?: string[];
  task?: "qc" | "composite" | "post" | "edit" | "sam2_track";
  shot_id?: string; beauty?: string; mask?: string; shadow?: string;
  shadow_strength?: number; grain?: number; temporal_smooth?: number; relight?: boolean; samples?: number;
  deflicker?: boolean; upscale?: number; upscaler?: "lanczos" | "seedvr2";
  seedvr2_model?: "3b_fp8" | "7b_fp8"; seedvr2_batch?: number;
  target_fps?: number | null; color_grade?: string; sharpen?: number;
  edit_options?: Partial<EditOptions>;
  video?: string; points?: { x: number; y: number; label: 0 | 1 }[]; frame_idx?: number; attach_to_shot?: boolean;
  kind?: "video" | "photo"; engine?: string;
};

export const api = {
  state: () => call<{ version: string; workspace: string; busy: boolean }>("GET", "/api/state"),
  doctor: (fresh = false) => call<Doctor>("GET", `/api/doctor${fresh ? "?fresh=1" : ""}`),
  catalog: () => call<{ models: ModelInfo[]; photo_models?: PhotoModel[]; shot_templates?: ShotTemplate[] }>("GET", "/api/catalog"),
  projects: () => call<{ projects: ProjectSummary[] }>("GET", "/api/projects"),
  project: (name: string) => call<ProjectDetail>("GET", `/api/projects/${name}`),
  create: (b: { name: string; model: string; width: number; height: number; delivery?: string; components?: string[] }) => call<ProjectDetail>("POST", "/api/projects", b),
  importFolder: (path: string, name?: string, update?: boolean) => call<ProjectDetail>("POST", "/api/projects/import", { path, name, update }),
  /** Katalog klasoru, tek proje ya da icinde bircok proje olan klasor: hepsini tek seferde ekler / gunceller. */
  importMany: (path: string, update?: boolean) => call<ImportReport>("POST", "/api/projects/import-many", { path, update }),
  save: (name: string, data: ProjectFile) => call<ProjectDetail>("PUT", `/api/projects/${name}`, data),
  archiveProject: (name: string) => call<{ archived: string; trash_path: string }>("DELETE", `/api/projects/${encodeURIComponent(name)}`),
  runPlan: (name: string, b: { kind: "render" | "photo" | "generate" | "pipeline" | "media"; only?: string[]; force?: boolean; draft?: boolean; seeds?: number[]; gpu?: string; stages?: string[]; task?: string; shot_id?: string; upscaler?: string }) =>
    call<RunPlan>("POST", `/api/projects/${encodeURIComponent(name)}/run-plan`, b),
  batchRunPlan: (projects: string[], b: { kind: "render" | "photo" | "generate" | "pipeline"; force?: boolean; gpu?: string; stages?: string[] }) =>
    call<RunPlan>("POST", "/api/batch/run-plan", { projects, ...b }),
  addPhoto: (name: string, fields: Partial<PhotoSpec>) =>
    call<{ photo: PhotoSpec; state: PhotoView | null; errors: string[] }>("POST", `/api/projects/${encodeURIComponent(name)}/photos`, fields),
  patchPhoto: (name: string, pid: string, fields: Partial<PhotoSpec>) =>
    call<{ photo: PhotoSpec; state: PhotoView | null; errors: string[] }>("PATCH", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(pid)}`, fields),
  deletePhoto: (name: string, pid: string) =>
    call<{ removed: string; photos: string[] }>("DELETE", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(pid)}`),
  addShot: (name: string, fields: Partial<Shot> & { video_model?: string }) =>
    call<{ shot: Shot; state: ShotView | null; upgraded_from: string | null; detail: ProjectDetail }>("POST", `/api/projects/${encodeURIComponent(name)}/shots`, fields),
  patchShot: (name: string, pid: string, fields: Partial<Shot>) =>
    call<{ shot: Shot; state: ShotView | null; errors: string[] }>("PATCH", `/api/projects/${encodeURIComponent(name)}/shots/${encodeURIComponent(pid)}`, fields),
  deleteShot: (name: string, pid: string) =>
    call<{ removed: string; shots: string[] }>("DELETE", `/api/projects/${encodeURIComponent(name)}/shots/${encodeURIComponent(pid)}`),
  addRender: (name: string, fields: Partial<RenderSpec> & { id: string }) =>
    call<{ render: RenderSpec; state: RenderView | null; errors: string[] }>("POST", `/api/projects/${encodeURIComponent(name)}/renders`, fields),
  deleteRender: (name: string, pid: string) =>
    call<{ removed: string; renders: string[] }>("DELETE", `/api/projects/${encodeURIComponent(name)}/renders/${encodeURIComponent(pid)}`),
  start: (name: string, kind: RunKind, b: StartOpts) => call<Job>("POST", `/api/projects/${name}/${kind}`, b),
  batch: (kind: RunKind, projects: string[], b: { plan_id?: string; force?: boolean; gpu?: string; fallback_gpu?: string | null; wait_capacity_min?: number } = {}) =>
    call<Job>("POST", "/api/batch", { kind, projects, ...b }),
  batchPatch: (b: {
    projects: string[]; photo_model?: string; megapixels?: number; upscale?: number;
    seed_mode?: "keep" | "fixed" | "sequential" | "random"; seed?: number;
    preset?: string; length?: number; nag?: number; steps?: number; cfg?: number; shift?: number;
  }) => call<{ updated: string[]; failed: { project: string; error: string }[] }>("POST", "/api/batch/patch", b),
  addNote: (name: string, shot: string, text: string, severity: Note["severity"] = "medium") =>
    call<Note>("POST", `/api/projects/${name}/notes`, { shot, text, severity }),
  stats: () => call<Stats>("GET", "/api/stats"),
  updateNote: (name: string, id: string, b: { status?: Note["status"]; text?: string; resolution?: string }) =>
    call<Note>("POST", `/api/projects/${name}/notes/${id}`, b),
  review: (name: string, shot: string, run: boolean) => call<ReviewStart>("POST", `/api/projects/${name}/review`, { shot, run }),
  claude: (fresh = false) => call<ClaudeStatus>("GET", `/api/claude${fresh ? "?fresh=1" : ""}`),
  claudeConnect: () => call<ClaudeStatus>("POST", "/api/claude/connect", {}),
  claudeLogin: () => call<{ started: boolean }>("POST", "/api/accounts/claude/login", {}),
  accounts: (fresh = false) => call<Accounts>("GET", `/api/accounts${fresh ? "?fresh=1" : ""}`),
  colabLogin: () => call<LoginSnap>("POST", "/api/accounts/colab/login", {}),
  colabLoginState: () => call<LoginSnap>("GET", "/api/accounts/colab/login"),
  colabLoginCode: (code: string) => call<LoginSnap>("POST", "/api/accounts/colab/login/code", { code }),
  colabLoginCancel: () => call<LoginSnap>("POST", "/api/accounts/colab/login/cancel", {}),
  colabLogout: () => call<{ removed: boolean }>("POST", "/api/accounts/colab/logout", {}),
  hfConnect: (token: string) => call<HfStatus>("POST", "/api/accounts/hf", { token }),
  hfClear: () => call<HfStatus>("POST", "/api/accounts/hf/clear", {}),
  openUrl: (url: string) => call<{ opened: boolean }>("POST", "/api/open", { url }),
  stopSession: (name: string) => call<{ stopped: boolean; colab: Doctor["colab"] }>("POST", "/api/sessions/stop", { name }),
  settings: () => call<SettingsResp>("GET", "/api/settings"),
  edit: (name: string, options: Partial<EditOptions>) => call<{ final: FinalView | null; lines: string[] }>("POST", `/api/projects/${name}/edit`, options),
  ffmpegInstall: () => call<{ started: boolean; command: string }>("POST", "/api/tools/ffmpeg/install", {}),
  saveSettings: (patch: Partial<Omit<Settings, "drive_backup" | "brand">> & { drive_backup?: Partial<Settings["drive_backup"]>; brand?: Partial<Brand> }) =>
    call<SettingsResp>("PUT", "/api/settings", patch),
  duplicate: (name: string, b: { name: string; width: number; height: number; delivery?: string }) =>
    call<ProjectDetail>("POST", `/api/projects/${name}/duplicate`, b),
  schedule: () => call<{ items: ScheduleItem[] }>("GET", "/api/schedule"),
  scheduleAdd: (kind: RunKind, projects: string[], at: string) => call<ScheduleItem>("POST", "/api/schedule", { kind, projects, at }),
  scheduleCancel: (id: string) => call<ScheduleItem>("POST", `/api/schedule/${id}/cancel`, {}),
  webhookTest: () => call<{ sent: boolean }>("POST", "/api/settings/webhook-test", {}),
  jobs: () => call<{ jobs: Job[] }>("GET", "/api/jobs"),
  cancel: (id: string) => call<Job>("POST", `/api/jobs/${id}/cancel`),
  upload: (name: string, kind: string, file: File, as?: string) =>
    call<Asset>("POST", `/api/projects/${name}/assets/${kind}/${encodeURIComponent(safeName(as ?? file.name))}`, undefined, file),
  copyAssetFromProject: (targetProject: string, b: { source_project: string; rel_path: string; kind?: string; as_name?: string }) =>
    call<Asset & { kind: string; project: string }>("POST", `/api/projects/${encodeURIComponent(targetProject)}/assets/copy-from`, b),
  retouchPhoto: (name: string, photoId: string, b: {
    mask_png_b64: string; instruction: string; grow?: number; denoise?: number; refs?: string[]; keep_base?: boolean;
  }) => call<ProjectDetail>("POST", `/api/projects/${name}/photos/${encodeURIComponent(photoId)}/retouch`, b),
  clearRetouch: (name: string, photoId: string, revert = false) =>
    call<ProjectDetail>("POST", `/api/projects/${name}/photos/${encodeURIComponent(photoId)}/retouch/clear`, { revert }),
  selectPhotoVersion: (name: string, photoId: string, path: string) =>
    call<ProjectDetail>("POST", `/api/projects/${name}/photos/${encodeURIComponent(photoId)}/versions/select`, { path }),
  enhanceRetouch: (name: string, photoId: string, b: {
    mask_png_b64: string; instruction: string; refs?: string[]; keep_base?: boolean;
  }) => call<RetouchEnhanceResult>("POST", `/api/projects/${name}/photos/${encodeURIComponent(photoId)}/retouch/enhance`, b),
  photoHistory: (name: string, photoId: string) =>
    call<{ photo_id: string; history: PhotoHistoryItem[] }>("GET", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/history`),
  photoHistoryRestore: (name: string, photoId: string, runId: string, restoreSettings = false) =>
    call<{ result: { restored: boolean; run_id: string; settings_restored: boolean }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/history/${encodeURIComponent(runId)}/restore`,
      { restore_settings: restoreSettings },
    ),
  photoHistoryNote: (name: string, photoId: string, runId: string, note: string) =>
    call<{ updated: boolean; run_id: string; note: string }>(
      "PATCH", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/history/${encodeURIComponent(runId)}`,
      { note },
    ),
  photoHistoryDelete: (name: string, photoId: string, runId: string) =>
    call<{ result: { deleted: boolean }; detail: ProjectDetail }>(
      "DELETE", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/history/${encodeURIComponent(runId)}`,
    ),
  photoComfyGraph: (name: string, photoId: string) =>
    call<{ photo_id: string; model: string; profile: string; digest: string; inputs: Record<string, string>; graph: Record<string, unknown> }>(
      "GET", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/comfy-graph`,
    ),
  savePhotoToLibrary: (name: string, photoId: string, b: {
    asset_id?: string; category?: LibraryCategoryId; name?: string; description?: string;
    slot?: string; caption?: string; tags?: string[]; use_final?: boolean;
  }) => call<{ asset: LibraryAsset; created: boolean }>(
    "POST", `/api/projects/${encodeURIComponent(name)}/photos/${encodeURIComponent(photoId)}/save-to-library`, b,
  ),
  library: (opts: { category?: string; q?: string; tag?: string; project?: string; scope?: string } = {}) => {
    const qs = new URLSearchParams();
    if (opts.category && opts.category !== "all") qs.set("category", opts.category);
    if (opts.q?.trim()) qs.set("q", opts.q.trim());
    if (opts.tag?.trim()) qs.set("tag", opts.tag.trim());
    if (opts.project?.trim()) qs.set("project", opts.project.trim());
    if (opts.scope && opts.scope !== "all") qs.set("scope", opts.scope);
    const s = qs.toString();
    return call<LibraryListResp>("GET", `/api/library${s ? `?${s}` : ""}`);
  },
  libraryProjectSchema: (project: string) =>
    call<ProjectLibrarySchema>("GET", `/api/library/project-schema/${encodeURIComponent(project)}`),
  libraryAssignProject: (id: string, project: string, assign = true) =>
    call<{ asset: LibraryAsset; schema: ProjectLibrarySchema }>(
      "POST", `/api/library/${encodeURIComponent(id)}/projects`, { project, assign },
    ),
  librarySyncBrandKit: (project = "library_brand_kit") =>
    call<{
      project: string; synced_count: number; missing_count: number;
      synced: { asset_id: string; name: string; photo_id: string; slot: string; image_count: number }[];
      missing: { asset_id: string; name: string; photo_id: string; slot: string }[];
    }>("POST", "/api/library/sync-brand-kit", { project }),
  libraryAsset: (id: string) => call<LibraryAsset>("GET", `/api/library/${encodeURIComponent(id)}`),
  libraryCreate: (b: {
    category: LibraryCategoryId; name: string; description?: string; tags?: string[];
    scope?: LibraryScope;
    visual_characteristics?: Partial<VisualCharacteristics>;
    deterministic_protection?: Partial<DeterministicProtection>;
    soul_identity?: Partial<SoulIdentity>;
    associated_projects?: string[];
  }) => call<LibraryAsset>("POST", "/api/library", b),
  libraryUpdate: (id: string, patch: {
    name?: string; description?: string; tags?: string[]; scope?: LibraryScope;
    visual_characteristics?: Partial<VisualCharacteristics>;
    deterministic_protection?: Partial<DeterministicProtection>;
    soul_identity?: Partial<SoulIdentity>;
    associated_projects?: string[]; default_ref_id?: string | null;
  }) => call<LibraryAsset>("PATCH", `/api/library/${encodeURIComponent(id)}`, patch),
  libraryDelete: (id: string) => call<{ deleted: boolean; id: string; category: LibraryCategoryId }>("DELETE", `/api/library/${encodeURIComponent(id)}`),
  libraryUploadRef: (id: string, file: File, opts: { slot?: string; caption?: string; variation?: string } = {}) => {
    const qs = new URLSearchParams();
    if (opts.slot) qs.set("slot", opts.slot);
    if (opts.caption) qs.set("caption", opts.caption);
    if (opts.variation) qs.set("variation", opts.variation);
    const s = qs.toString();
    return call<LibraryAsset>("POST", `/api/library/${encodeURIComponent(id)}/refs/${encodeURIComponent(safeName(file.name))}${s ? `?${s}` : ""}`, undefined, file);
  },
  libraryUpdateRef: (id: string, refId: string, patch: { slot?: string; caption?: string; variation?: string; clear_variation?: boolean; set_default?: boolean }) =>
    call<LibraryAsset>("PATCH", `/api/library/${encodeURIComponent(id)}/refs/${encodeURIComponent(refId)}`, patch),
  libraryDeleteRef: (id: string, refId: string) =>
    call<LibraryAsset>("DELETE", `/api/library/${encodeURIComponent(id)}/refs/${encodeURIComponent(refId)}`),
  libraryAddVariation: (id: string, name: string, notes = "") =>
    call<LibraryAsset>("POST", `/api/library/${encodeURIComponent(id)}/variations`, { name, notes }),
  libraryDeleteVariation: (id: string, varId: string) =>
    call<LibraryAsset>("DELETE", `/api/library/${encodeURIComponent(id)}/variations/${encodeURIComponent(varId)}`),
  libraryImportProject: (project: string, opts: { name?: string; category?: LibraryCategoryId } = {}) =>
    call<LibraryAsset>("POST", "/api/library/import-project", { project, ...opts }),
  libraryUseInProject: (id: string, refId: string, project: string, kind = "references") =>
    call<Asset & { asset_id: string; ref_id: string; category: LibraryCategoryId }>(
      "POST", `/api/library/${encodeURIComponent(id)}/refs/${encodeURIComponent(refId)}/use-in-project`, { project, kind },
    ),
  libraryImportRefFromProject: (id: string, b: { project: string; rel_path: string; slot?: string; caption?: string }) =>
    call<LibraryAsset>("POST", `/api/library/${encodeURIComponent(id)}/import-ref`, b),
  sceneBuilderMeta: () => call<SceneBuilderMeta>("GET", "/api/scene-builder/meta"),
  scenePreview: (project: string, scene: SceneSpec) =>
    call<SceneCompilePreview>("POST", `/api/projects/${encodeURIComponent(project)}/scenes/preview`, { scene }),
  sceneApply: (project: string, scene: SceneSpec, switchProjectModel = true, allowUnprotectedRef = false) =>
    call<{ result: { scene_id: string; shot_id: string | null; photo_id: string | null; compiled: SceneCompilePreview }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/scenes/apply`,
      { scene, switch_project_model: switchProjectModel, allow_unprotected_ref: allowUnprotectedRef },
    ),
  sceneDelete: (project: string, sceneId: string) =>
    call<ProjectDetail>("DELETE", `/api/projects/${encodeURIComponent(project)}/scenes/${encodeURIComponent(sceneId)}`),
  renderVideoPack: (project: string, b: { scene: string; prefix?: string; protect: string[]; start?: number; end?: number; fps?: number; samples?: number; include_shadow?: boolean; camera_preset?: string }) =>
    call<{ added: string[]; detail: ProjectDetail }>("POST", `/api/projects/${encodeURIComponent(project)}/renders/video-pack`, b),
  shotQc: (project: string, shotId: string, b: { beauty: string; mask?: string; samples?: number }) =>
    call<{ qc: QcReport; detail: ProjectDetail }>("POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/qc`, b),
  shotComposite: (project: string, shotId: string, b: {
    beauty: string; mask: string; shadow?: string; occluder_mask?: string; shadow_strength?: number; grain?: number; temporal_smooth?: number; relight?: boolean;
  }) => call<{ composite: { frames: number; bytes: number; qc: QcReport | null }; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/composite`, b,
  ),
  shotCompositeRevert: (project: string, shotId: string) =>
    call<{ reverted: boolean; detail: ProjectDetail }>("POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/composite/revert`, {}),
  shotHistory: (project: string, shotId: string) =>
    call<{ shot_id: string; history: ShotHistoryItem[] }>("GET", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/history`),
  shotHistoryRestore: (project: string, shotId: string, runId: string, restoreSettings = false) =>
    call<{ result: { restored: boolean; run_id: string; settings_restored: boolean }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/history/${encodeURIComponent(runId)}/restore`,
      { restore_settings: restoreSettings },
    ),
  shotHistoryVary: (project: string, shotId: string, runId: string, seed?: number) =>
    call<{ result: { shot_id: string; run_id: string; old_seed: number | null; new_seed: number }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/history/${encodeURIComponent(runId)}/vary`,
      seed != null ? { seed } : {},
    ),
  shotHistoryNote: (project: string, shotId: string, runId: string, note: string) =>
    call<{ updated: boolean; run_id: string; note: string }>(
      "PATCH", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/history/${encodeURIComponent(runId)}`,
      { note },
    ),
  shotHistoryDelete: (project: string, shotId: string, runId: string) =>
    call<{ result: { deleted: boolean }; detail: ProjectDetail }>(
      "DELETE", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/history/${encodeURIComponent(runId)}`,
    ),
  projectHistory: (project: string) =>
    call<{ project: string; history: ProjectRevisionItem[] }>(
      "GET", `/api/projects/${encodeURIComponent(project)}/history`,
    ),
  projectHistoryRestore: (project: string, revId: string) =>
    call<{ result: { restored: boolean; rev_id: string }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/history/${encodeURIComponent(revId)}/restore`,
      {},
    ),
  projectHistoryFork: (project: string, revId: string, newName: string) =>
    call<{ result: { forked: boolean; name: string }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/history/${encodeURIComponent(revId)}/fork`,
      { name: newName },
    ),
  renameProject: (name: string, newName: string) =>
    call<ProjectDetail>("POST", `/api/projects/${encodeURIComponent(name)}/rename`, { name: newName }),
  trashList: () => call<{ items: TrashProjectItem[] }>("GET", "/api/trash"),
  trashRestore: (trashId: string, name?: string) =>
    call<{ restored: string; detail: ProjectDetail }>(
      "POST", `/api/trash/${encodeURIComponent(trashId)}/restore`, name ? { name } : {},
    ),
  trashDelete: (trashId: string) =>
    call<{ purged: string }>("DELETE", `/api/trash/${encodeURIComponent(trashId)}`),
  trashEmpty: () => call<{ purged_count: number }>("DELETE", "/api/trash"),
  shotComfyGraph: (project: string, shotId: string) =>
    call<{ shot_id: string; model: string; profile: string; digest: string; inputs: Record<string, string>; graph: Record<string, unknown> }>(
      "GET", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/comfy-graph`,
    ),
  localComfyStatus: (url?: string) =>
    call<{ online: boolean; url: string; comfyui_version?: string; device?: string; vram_gb?: number | null; error?: string }>(
      "GET", `/api/local-comfy/status${url ? `?url=${encodeURIComponent(url)}` : ""}`,
    ),
  shotSendLocalComfy: (project: string, shotId: string, url?: string) =>
    call<{ submitted: boolean; url: string; prompt_id?: string; number?: number; uploaded_inputs: string[] }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/send-local-comfy`,
      url ? { url } : {},
    ),
  shotPost: (project: string, shotId: string, b: {
    deflicker?: boolean; upscale?: number; upscaler?: "lanczos" | "seedvr2";
  seedvr2_model?: "3b_fp8" | "7b_fp8"; seedvr2_batch?: number;
  target_fps?: number | null; color_grade?: string; sharpen?: number;
  }) => call<{ post: { width: number; height: number; fps: number; bytes: number; run_id: string }; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/post`, b,
  ),
  fsReveal: (b: { project?: string; rel?: string; library?: boolean; path?: string }) =>
    call<{ opened: boolean; path: string }>("POST", "/api/fs/reveal", b),
  fsPick: (kind: "folder" | "image" | "file", title?: string) =>
    call<{ path: string | null; cancelled: boolean }>("POST", "/api/fs/pick", { kind, title }),
  activeSession: () =>
    call<{ active: ActiveSession | null; sessions?: ActiveSession[] }>("GET", "/api/sessions/active"),
  sessionTelemetry: (probe = false) =>
    call<SessionTelemetry>("GET", `/api/sessions/telemetry${probe ? "?probe=1" : ""}`),
  setProjectModels: (name: string, b: { video_model?: string; photo_model?: string }) =>
    call<ProjectDetail>("POST", `/api/projects/${encodeURIComponent(name)}/models`, b),
  resumeSession: (stopWhenDone = true, session?: string) =>
    call<Job>("POST", "/api/sessions/resume", {
      stop_when_done: stopWhenDone,
      ...(session ? { session } : {}),
    }),
  puzzleBlueprints: () => call<{
    blueprints: Record<string, { id: string; name: string; thickness_m: number; default_orientation: string; sizes: Record<string, { pieces: number; label: string }> }>;
    scene_packs: Record<string, string[]>;
    scenes: Record<string, { title: string; kind: string; surface: string; note?: string }>;
  }>("GET", "/api/puzzle/blueprints"),
  buildPuzzleScene: (project: string, b: {
    artwork: string; preset?: string; cols?: number; rows?: number; only?: string;
    samples?: number; render_local_preview?: boolean; register_renders?: boolean;
    engine?: "v3" | "v0"; blueprint?: string; orientation?: "auto" | "portrait" | "landscape";
    scene_pack?: string; scenes?: string[]; include_box?: boolean; box_label?: string; box_title?: string;
    register_lock_passes?: boolean;
  }) => call<{ puzzle: { engine?: string; scenes: string[]; registered_renders: string[]; previews: string[]; box_label?: string | null; seconds: number }; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/blender/puzzle`, b,
  ),
  createBoxLabel: (project: string, b: {
    artwork: string; title?: string; pieces?: number; blueprint?: string; label_id?: string; bg_hex?: string; text_color?: string;
  }) => call<{ label: { id: string; path: string; url: string; title: string; width: number; height: number; bytes: number }; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/etsy/box-label`, b,
  ),
  preparePrintFile: (project: string, b: {
    artwork: string; blueprint?: string; pieces?: string; orientation?: "auto" | "portrait" | "landscape";
    apply_clahe?: boolean; clahe_clip?: number; out_name?: string;
  }) => call<{ print_file: { path: string; url: string; finished_cm: string; print_px: [number, number]; upscale_ratio: number; contrast_before: { low_contrast_pct: number }; contrast_after: { low_contrast_pct: number }; warnings: string[] } }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/etsy/print-file`, b,
  ),
  etsyMobileQc: (project: string, b: { photo_id?: string; image_path?: string; thumb_px?: number } = {}) =>
    call<{ mobile_qc: { score: number; verdict: string; sheet_path: string; sheet_url: string; items: { id: string; score: number; verdict: string; width: number; height: number; issues: string[] }[]; honesty_warnings: string[] } }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/etsy/mobile-qc`, b,
    ),
  previewRenderLocal: (project: string, renderId: string, opts: { samples?: number; max_dim?: number; frame?: number } = {}) =>
    call<{ preview: { render_id: string; path: string; url: string; width: number; height: number; frame: number; pass: string; samples: number; seconds: number } }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/renders/${encodeURIComponent(renderId)}/preview-local`, opts,
    ),
  createOverlay: (project: string, b: {
    id: string; style?: string; title?: string; subtitle?: string; ribbon?: string; badges?: string[];
    accent?: string; surface?: string; text_color?: string; position?: "bottom" | "top"; attach_photo_id?: string;
  }) => call<{ overlay: { id: string; path: string; url: string; width: number; height: number; bytes: number; attached_to: string | null; deliverable: string | null }; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/overlays/create`, b,
  ),
  exportEtsyPack: (project: string, opts: { include_square?: boolean; include_video?: boolean; make_zip?: boolean; max_video_s?: number } = {}) =>
    call<{ export: EtsyExportResult }>("POST", `/api/projects/${encodeURIComponent(project)}/export/etsy`, opts),
  directorCatalog: () => call<DirectorCatalog>("GET", "/api/director/catalog"),
  directorCompose: (b: { prompt?: string; director: DirectorConfig; kind?: "video" | "photo" }) =>
    call<{ director: DirectorConfig; clause: string; prompt: string; blender_preset: BlenderCameraPreset | null }>(
      "POST", "/api/director/compose", b,
    ),
  stagingMeta: () => call<StagingMeta>("GET", "/api/staging/meta"),
  stagingCutout: (project: string, b: { source_ref: string; mode?: "auto" | "flood" | "none"; tolerance?: number; feather?: number }) =>
    call<{ cutout: { path: string; url: string; width: number; height: number; method: string; coverage_pct: number }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/staging/cutout`, b,
    ),
  stagingApply: (project: string, b: {
    product_ref: string; photo_id?: string; name?: string; width?: number; height?: number;
    x?: number; y?: number; scale?: number; rotation?: number; flip_x?: boolean;
    cutout_mode?: "auto" | "flood" | "none"; cutout_tolerance?: number;
    backdrop?: string; backdrop_image?: string;
    shadow_angle?: number; shadow_distance?: number; shadow_blur?: number; shadow_opacity?: number;
    scene_prompt?: string; product_desc?: string; director?: DirectorConfig; lock_product?: boolean;
  }) => call<{
    staged: { photo_id: string; layout: string; mask: string; shadow: string; layout_url: string; mask_url: string; shadow_url: string; bbox: number[]; cutout_method: string; photo: PhotoSpec };
    detail: ProjectDetail;
  }>("POST", `/api/projects/${encodeURIComponent(project)}/staging/apply`, b),
  fabricWrapTemplates: () => call<{ templates: FabricWrapTemplate[] }>("GET", "/api/fabric-wrap/templates"),
  runFabricWrap: (project: string, b: {
    design: string; templates: string[]; material?: "auto" | "plush" | "woven"; prefix?: string;
  }) => call<{ outputs: FabricWrapOutput[]; detail: ProjectDetail }>(
    "POST", `/api/projects/${encodeURIComponent(project)}/fabric-wrap`, b,
  ),
  miniapps: (category?: string) =>
    call<{ categories: { id: string; label: string }[]; apps: MiniAppSpec[]; custom_dir: string }>(
      "GET", `/api/miniapps${category && category !== "all" ? `?category=${encodeURIComponent(category)}` : ""}`,
    ),
  miniappApply: (project: string, appId: string, inputs: Record<string, unknown>) =>
    call<{
      applied: { app_id: string; app_name: string; created_photos: string[]; created_shots: string[]; created_renders: string[]; exported_comfy: string | null; target_tab: "shots" | "photos" | "scenes" };
      detail: ProjectDetail;
    }>("POST", `/api/projects/${encodeURIComponent(project)}/miniapps/${encodeURIComponent(appId)}/apply`, { inputs }),
  qwenEditMeta: () => call<QwenEditMeta>("GET", "/api/qwen-edit/meta"),
  qwenVariants: (project: string, b: { source_image: string; mode: "multi_angle" | "relight"; presets?: string[]; custom_note?: string; switch_to_qwen?: boolean }) =>
    call<{ result: { created_photos: string[]; mode: string; model: string }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/photos/qwen-variants`, b,
    ),
  smartMask: (project: string, b: {
    source_ref: string; mode?: "points" | "subject"; points?: { x: number; y: number; label: 0 | 1 }[];
    sensitivity?: number; tolerance?: number; feather?: number; fill_holes?: boolean; save_as?: string;
  }) => call<{ mask: SmartMaskResult }>("POST", `/api/projects/${encodeURIComponent(project)}/smart-mask`, b),
  soulTurnaround: (assetId: string, b: { project_name?: string; ref_id?: string; model?: string; trigger_word?: string } = {}) =>
    call<{ asset_id: string; project: string; model: string; trigger_word: string; photo_ids: string[]; asset: LibraryAsset }>(
      "POST", `/api/library/${encodeURIComponent(assetId)}/soul/turnaround`, b,
    ),
  soulImportTurnaround: (assetId: string, project_name?: string) =>
    call<{ asset_id: string; project: string; imported: { photo_id: string; slot: string; file: string }[]; missing: string[]; asset: LibraryAsset }>(
      "POST", `/api/library/${encodeURIComponent(assetId)}/soul/import-turnaround`, project_name ? { project_name } : {},
    ),
  soulLoraKit: (assetId: string, b: { trigger_word?: string; target?: string; steps?: number; rank?: number; lr?: number } = {}) =>
    call<{
      asset_id: string; kit_dir: string; image_count: number; trigger_word: string; target: string;
      lora_name: string; est_minutes: number; est_cu: number; warnings: string[]; asset: LibraryAsset;
    }>("POST", `/api/library/${encodeURIComponent(assetId)}/soul/lora-kit`, b),
  soulAttachLora: (assetId: string, b: { lora_file: string; trigger_word?: string; strength?: number; target?: string }) =>
    call<{ asset_id: string; lora_file: string; soul_identity: SoulIdentity; asset: LibraryAsset }>(
      "POST", `/api/library/${encodeURIComponent(assetId)}/soul/attach-lora`, b,
    ),
  voVoices: () => call<{
    engines?: {
      breeze_tts?: boolean;
      breeze_tts_installed?: boolean;
      voicestudio?: boolean;
      chatterbox?: boolean;
      qwen3_tts?: boolean;
      seed_vc?: boolean;
      macos_say: boolean;
      windows_sapi?: boolean;
      edge_tts: boolean;
      ffmpeg: boolean;
    };
    local_engines?: LocalVoiceEnginesStatus;
    breeze_tts?: BreezeTtsStatus;
    voicestudio?: VoiceStudioStatus;
    voices: VoiceOption[];
  }>("GET", "/api/voiceover/voices"),
  voLocalEngines: () =>
    call<{ local_engines: LocalVoiceEnginesStatus }>("GET", "/api/voiceover/local-engines"),
  voInstallLocalEngine: (engine: "chatterbox" | "qwen3_tts" | "seed_vc") =>
    call<{ engine: LocalVoiceEngineInfo; local_engines: LocalVoiceEnginesStatus }>(
      "POST", "/api/voiceover/local-engines/install", { engine },
    ),
  voConvert: (project: string, b: {
    source_audio: string;
    target_audio: string;
    output_id?: string;
    version?: "v2" | "v1";
    convert_style?: boolean;
    diffusion_steps?: number;
    semi_tone_shift?: number;
    auto_f0_adjust?: boolean;
    f0_condition?: boolean;
    sample_rate?: 16000 | 48000;
  }) =>
    call<{ voiceover: VoiceoverResult; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/voiceover/convert`, b,
    ),
  voRoomPresets: () =>
    call<{
      presets: { id: string; label: string; desc: string; rt60: number; wet_default: number; real_ir?: boolean }[];
      custom_irs: { id: string; label: string; path: string }[];
      custom_ir_dir: string;
      distances: { id: "close" | "arm" | "room"; label: string }[];
      mic_profiles?: { id: "iphone_video" | "camera_shotgun" | "natural_room"; label: string; desc: string }[];
      mmaudio?: { id: string; label: string; installed: boolean; installing: boolean; message: string };
    }>("GET", "/api/voiceover/room-presets"),
  voApplyRoomAcoustics: (project: string, b: {
    source_audio: string;
    preset: string;
    distance?: "close" | "arm" | "room";
    mic_profile?: "iphone_video" | "camera_shotgun" | "natural_room";
    room_amount?: number;
    add_room_tone?: boolean;
    tame_breaths?: boolean;
    head_motion?: boolean;
    stereo?: boolean;
    output_id?: string;
    sample_rate?: 16000 | 48000;
  }) =>
    call<{ voiceover: VoiceoverResult; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/voiceover/room-acoustics`, b,
    ),
  voInstallMmaudio: () =>
    call<{ mmaudio: { id: string; installed: boolean; installing: boolean; message: string } }>(
      "POST", "/api/voiceover/mmaudio/install", {},
    ),
  voFoley: (project: string, b: {
    video_path: string;
    prompt?: string;
    negative_prompt?: string;
    foley_volume?: number;
    mix_into_video?: boolean;
    output_id?: string;
  }) =>
    call<{ foley: { foley_audio: string; foley_url?: string; mixed_video?: string; mixed_video_url?: string; duration_s: number }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/voiceover/foley`, b,
    ),
  breezeStart: (wait = false) =>
    call<{ breeze_tts: BreezeTtsStatus }>("POST", "/api/voiceover/breeze/start", { wait }),
  breezeStop: () =>
    call<{ breeze_tts: BreezeTtsStatus }>("POST", "/api/voiceover/breeze/stop", {}),
  voSynthesize: (project: string, b: {
    text: string;
    output_id?: string;
    voice?: string;
    lang?: "tr" | "en" | "auto";
    rate?: number | string;
    speed?: number;
    engine?: "auto" | "chatterbox" | "qwen3_tts" | "breeze_tts" | "voicestudio" | "macos_say" | "edge_tts";
    sample_rate?: 16000 | 48000;
    num_step?: number;
    guidance_scale?: number;
    instruct?: string;
    description?: string;
    duration?: number;
    seed?: number;
    denoise?: boolean;
    preprocess_prompt?: boolean;
    model?: string;
    ref_audio?: string;
    ref_text?: string;
  }) =>
    call<{ voiceover: VoiceoverResult; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/voiceover/synthesize`, b,
    ),
  voTimeline: (project: string, b: {
    cues: VoiceTimelineCueInput[];
    output_id?: string;
    total_duration_s?: number;
    voice?: string;
    lang?: "tr" | "en" | "auto";
    rate?: number | string;
    speed?: number;
    engine?: "auto" | "chatterbox" | "qwen3_tts" | "breeze_tts" | "voicestudio" | "macos_say" | "edge_tts";
    sample_rate?: 16000 | 48000;
    num_step?: number;
    guidance_scale?: number;
    instruct?: string;
    description?: string;
    seed?: number;
    denoise?: boolean;
    preprocess_prompt?: boolean;
    model?: string;
    ref_audio?: string;
    ref_text?: string;
  }) =>
    call<{ voiceover: VoiceoverResult; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/voiceover/timeline`, b,
    ),
  listAllVideos: () => call<{ videos: WorkspaceVideoItem[] }>("GET", "/api/media/videos"),
  createTalkingAvatar: (project: string, b: {
    portrait_ref: string; audio_ref?: string; speech_text?: string; voice?: string; lang?: "tr" | "en";
    prompt?: string; shot_id?: string; name?: string; director?: DirectorConfig; switch_model?: boolean;
  }) => call<{
    result: { shot_id: string; model: string; frames: number; duration_s: number; audio: string; audio_url?: string; portrait: string; voiceover?: VoiceoverResult | null };
    detail: ProjectDetail;
  }>("POST", `/api/projects/${encodeURIComponent(project)}/shots/talking-avatar`, b),
  extendShot: (project: string, shotId: string, b: { prompt?: string; duration_s?: number; new_shot_id?: string } = {}) =>
    call<{
      extension: { shot_id: string; chained_from: string; first: string; first_url?: string; extracted_endframe: boolean; frames: number; seconds: number };
      detail: ProjectDetail;
    }>("POST", `/api/projects/${encodeURIComponent(project)}/shots/${encodeURIComponent(shotId)}/extend`, b),
  stitchChain: (project: string, b: { shot_ids: string[]; output_name?: string }) =>
    call<{
      stitched: { path: string; url?: string; shots: string[]; clip_count: number; duration_s: number; bytes: number; has_audio: boolean };
      detail: ProjectDetail;
    }>("POST", `/api/projects/${encodeURIComponent(project)}/shots/stitch-chain`, b),
  clickToAdMeta: () =>
    call<{ presets: AdCampaignPreset[]; aspects: string[]; voices: VoiceOption[] }>("GET", "/api/click-to-ad/meta"),
  clickToAdPreview: (b: {
    product_name?: string; description?: string; url?: string; goal?: string; aspect?: string;
    lang?: "tr" | "en"; product_image?: string; avatar_image?: string; brand_name?: string; price_tag?: string;
  }) => call<{ campaign: AdCampaignPreview }>("POST", "/api/click-to-ad/preview", b),
  clickToAdApply: (project: string, b: {
    campaign: AdCampaignPreview; selected_hook?: string; product_image?: string; avatar_image?: string;
    synthesize_vo?: boolean; voice?: string; create_overlay?: boolean; enable_auto_edit?: boolean;
    seedvr2_4k?: boolean; replace_existing?: boolean;
  }) => call<{
    applied: {
      project: string; goal: string; selected_hook: string; created_shots: string[];
      voiceover?: VoiceoverResult | null; overlay?: { id: string; path: string } | null;
      auto_edit_enabled: boolean; seedvr2_4k: boolean; model: string; aspect: string;
    };
    detail: ProjectDetail;
  }>("POST", `/api/projects/${encodeURIComponent(project)}/click-to-ad/apply`, b),
  cloudCatalog: () => call<CloudCatalog>("GET", "/api/cloud/catalog"),
  cloudConnect: (provider: string, api_key: string, verify = true) =>
    call<{ provider: CloudProviderStatus; catalog: CloudCatalog }>(
      "POST", `/api/cloud/providers/${encodeURIComponent(provider)}/connect`, { api_key, verify },
    ),
  cloudClear: (provider: string) =>
    call<{ provider: CloudProviderStatus; catalog: CloudCatalog }>(
      "POST", `/api/cloud/providers/${encodeURIComponent(provider)}/clear`, {},
    ),
  cloudEstimate: (project: string, b: { kind: "video" | "photo"; only: string[]; engine?: string }) =>
    call<{ estimate: CloudEstimate }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/cloud/estimate`, b,
    ),
  cloudAssign: (project: string, b: { kind: "video" | "photo"; target_id: string; engine?: string | null }) =>
    call<{ assigned: { kind: string; target_id: string; cloud_engine: string | null }; detail: ProjectDetail }>(
      "POST", `/api/projects/${encodeURIComponent(project)}/cloud/assign`, b,
    ),
  optimization: () => call<OptimizationPayload>("GET", "/api/system/optimization"),
  saveOptimization: (b: { optimization?: Partial<OptimizationConfig>; studio_theme?: StudioTheme }) =>
    call<OptimizationPayload>("PUT", "/api/system/optimization", b),
  adviseHardware: (b: { kind: string; model?: string; item_count?: number }) =>
    call<HardwareAdvice>("POST", "/api/system/optimization/advise", b),
  systemAudit: () => call<SystemAuditReport>("GET", "/api/system/audit"),
  aiStatus: (probeOllama = false) => call<AIStatus>("GET", `/api/ai/status${probeOllama ? "?probe=1" : ""}`),
  aiConfigSave: (patch: Partial<AIConfig>) => call<{ config: AIConfig; status: AIStatus }>("PUT", "/api/ai/config", patch),
  aiKeySet: (provider: AIProviderId, api_key: string, verify = false) =>
    call<{ provider: string; configured: boolean; source: string; hint: string | null }>(
      "POST", `/api/ai/keys/${encodeURIComponent(provider)}`, { api_key, verify },
    ),
  aiKeyDelete: (provider: AIProviderId) =>
    call<{ provider: string; configured: boolean; source: string; hint: null }>(
      "DELETE", `/api/ai/keys/${encodeURIComponent(provider)}`,
    ),
  aiTest: (provider?: AIProviderId, model?: string) =>
    call<{ ok: boolean; provider: string; model: string; latency_ms?: number }>("POST", "/api/ai/test", { provider, model }),
  aiRefinePrompt: (b: {
    prompt: string;
    instruction: string;
    project?: string;
    target_model?: string;
    media_type?: "photo" | "video";
    asset_handles?: string[];
    provider?: AIProviderId;
    model?: string;
  }) => call<AIRefineResult>("POST", "/api/ai/refine-prompt", b),
  aiCompileSchematic: (b: {
    room_handle: string;
    pins: AISchematicPin[];
    camera_lens?: string;
    lighting_kelvin?: number;
    mood?: string;
    project?: string;
    video_cuts?: number;
    prefer_ai?: boolean;
    provider?: AIProviderId;
    model?: string;
  }) => call<AISchematicResult>("POST", "/api/ai/compile-schematic", b),
  aiVisionQc: (b: {
    image_paths: string[];
    target_prompt?: string;
    criteria?: string[];
    project?: string;
    provider?: AIProviderId;
    model?: string;
  }) => call<AIVisionQcResult>("POST", "/api/ai/vision-qc", b),
  aiChat: (b: {
    messages: { role: "user" | "assistant"; content: string }[];
    project?: string;
    provider?: AIProviderId;
    model?: string;
  }) => call<AIChatResult>("POST", "/api/ai/chat", b),
};

/** Sunucunun kabul ettigi dosya adina cevirir (Turkce harfler ve bosluklar sadelestirilir). */
export function safeName(name: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  const clean = name.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).replace(/[^A-Za-z0-9_.\-]+/g, "_").replace(/^[^A-Za-z0-9]+/, "");
  return clean || "dosya";
}

export const fmtBytes = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
export const fmtSecs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} dk ${Math.round(s % 60)} sn` : `${Math.round(s)} sn`);

/** Teslim bicimleri: proje acarken ve baska oranda kopyalarken ayni liste. */
export const DELIVERIES: { id: string; key: string; label: string; hint: string; by64: [number, number]; by32: [number, number]; by16: [number, number] }[] = [
  { id: "4:5", key: "etsy_4_5", label: "Etsy vitrin", hint: "4:5 dikey · ürün videosu", by64: [768, 960], by32: [896, 1120], by16: [720, 896] },
  { id: "1:1", key: "etsy_1_1", label: "Etsy kare", hint: "1:1 · kare gönderi", by64: [960, 960], by32: [960, 960], by16: [832, 832] },
  { id: "9:16", key: "sosyal_9_16", label: "Sosyal medya", hint: "9:16 · Reels, TikTok, Shorts", by64: [768, 1344], by32: [768, 1344], by16: [720, 1280] },
  { id: "16:9", key: "yatay_16_9", label: "Yatay sahne", hint: "16:9 · YouTube, web", by64: [1344, 768], by32: [1344, 768], by16: [1280, 720] },
];
const KANDINSKY6_SIZES: Record<string, [number, number]> = {
  "4:5": [576, 720],
  "1:1": [640, 640],
  "9:16": [480, 864],
  "16:9": [864, 480],
};
export const deliverySize = (d: (typeof DELIVERIES)[number], m: ModelInfo | null | undefined): [number, number] =>
  m?.id === "kandinsky6" && KANDINSKY6_SIZES[d.id]
    ? KANDINSKY6_SIZES[d.id]
    : m && m.constraints.dim_multiple >= 64
      ? d.by64
      : m && m.constraints.dim_multiple >= 32
        ? d.by32
        : d.by16;
export function slugify(name: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return name.trim().toLowerCase().replace(/[çğıöşü]/g, (c) => map[c] ?? c).replace(/[^a-z0-9_\-]+/g, "_").replace(/^_+|_+$/g, "");
}
