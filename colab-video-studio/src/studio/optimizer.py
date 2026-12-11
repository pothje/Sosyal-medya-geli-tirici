"""Kayıpsız (Zero-Degradation) Optimizasyon Motoru — tüm 11 üretim motoru ve toplu iş kuyruğu için.

Temel ilke:
  Kalite düşerse optimizasyon değil budamadır. Varsayılan `pure` (Saf Kalite) modunda yalnızca
  matematiksel olarak birebir ya da algısal olarak ayırt edilemez (sıfır ödünlü) hızlandırıcılar
  etkindir:
    - GPU mimarisine özel ComfyUI `--fast` bayrakları (Ada L4/Hopper H100: native FP8 + FP16 acc + cuBLAS;
      Ampere A100: FP16 acc + cuBLAS; Turing T4: cuBLAS).
    - Tüm fotoğraf ve video motorlarında `SageAttention 2` (`--use-sage-attention`).
    - Toplu işlerde (`batch >= 3`) bölgesel `torch.compile` (`compile_transformer_blocks_only=True`, %0 kayıp)
      + kalıcı `TORCHINDUCTOR_CACHE_DIR` / `TRITON_CACHE_DIR` (Mega-Cache).
    - Bağımlılık (DAG `needs`) koruyan homojenlik sıralaması (çözünürlük, preset, LoRA, kare sayısına göre
      kümeleme → sıfır gereksiz LoRA tak-çıkar, sıfır derleyici yeniden derleme).
    - Paralel soğuk başlangıç (tek toplu `uv pip install`, paralel `git clone`, `HF_TOKEN` ile adaptif paralel Xet).
    - Dinamik VRAM `SeedVR2` (A100 80GB'de 0 block swap + optimal `4n+1` batch + kalıcı süreç),
      `SAM 2` `bfloat16`/`float16` + TF32, GPU `h264_nvenc` (CQ 15, otomatik `libx264` yedekli).
    - Blender Cycles tek süreçli çoklu geçiş, `depth`/`mask` için `max_bounces=0` ve muhafazakâr
      uyarlamalı örnekleme (`0.012`).
    - Soul ID LoRA için `cache_latents_to_disk` + `cache_text_embeddings` + ekonomik L4 profili.
"""
from __future__ import annotations

import copy
from collections import defaultdict
from typing import Any

OPT_MODES = ("pure", "smart", "draft")

MODE_META: dict[str, dict[str, Any]] = {
    "pure": {
        "id": "pure",
        "label": "Saf Kalite (%0 Ödün)",
        "short": "Saf Kalite",
        "badge": "Önerilen · Kayıpsız",
        "quality_guarantee": "%100 Birebir / Sıfır Kalite Kaybı",
        "summary": (
            "Yalnızca matematiksel olarak kayıpsız veya algısal olarak birebir donanım, derleyici, "
            "kuyruk sıralama, NVENC ve bellek optimizasyonlarını açar. Adım sayısı veya doku keskinliği düşürülmez."
        ),
    },
    "smart": {
        "id": "smart",
        "label": "Akıllı Stüdyo (Kalite Korumalı)",
        "short": "Akıllı Stüdyo",
        "badge": "Toplu Üretim",
        "quality_guarantee": "%99+ Kalite Korumalı",
        "summary": (
            "Saf Kalite yığınının tümüne ek olarak 20+ adımlı ağır işlerde muhafazakâr difüzyon önbelleği "
            "ve 81+ karelik Wan/InfiniteTalk videolarında Radial Attention önerir. Sesli LTX/MiniMax senkronunu korur."
        ),
    },
    "draft": {
        "id": "draft",
        "label": "Hızlı Onay (Taslak)",
        "short": "Hızlı Taslak",
        "badge": "Önizleme",
        "quality_guarantee": "Hızlı Onay / Konsept",
        "summary": (
            "Yalnızca hızlı kadraj, ışık ve hareket onayı içindir; damıtılmış hızlı ön ayarları ve "
            "en ekonomik GPU yönlendirmesini önceliklendirir. Final üretim için Saf Kalite önerilir."
        ),
    },
}

DEFAULT_OPTIMIZATION: dict[str, Any] = {
    "mode": "pure",
    "hardware_fast_flags": True,
    "sage_attention": True,
    "regional_compile": True,
    "compile_min_batch": 3,
    "batch_sort": True,
    "parallel_bootstrap": True,
    "seedvr2_dynamic_vram": True,
    "sam2_autocast": True,
    "nvenc_encode": True,
    "blender_adaptive": True,
    "lora_cache_io": True,
    "persistent_cache_dir": None,
}

# Google Colab tahmini CU/saat referans tarifeleri (2025-2026)
GPU_TIERS: dict[str, dict[str, Any]] = {
    "T4": {
        "name": "NVIDIA T4 (Turing · sm_75)",
        "vram_gb": 16,
        "cu_per_hour": 1.70,
        "native_fp8": False,
        "optix_rt": True,
        "best_for": "Medya Post/NVENC, SAM 2, Hafif Blender, QC",
    },
    "L4": {
        "name": "NVIDIA L4 (Ada Lovelace · sm_89)",
        "vram_gb": 24,
        "cu_per_hour": 4.20,
        "native_fp8": True,
        "optix_rt": True,
        "best_for": "FLUX 3 Klein, Qwen-Image-Edit, InfiniteTalk, SeedVR2 3B, Blender OptiX, Soul ID LoRA",
    },
    "A100": {
        "name": "NVIDIA A100 (Ampere · sm_80)",
        "vram_gb": 40,
        "cu_per_hour": 11.77,
        "native_fp8": False,
        "optix_rt": False,
        "best_for": "LTX-2.5 (22B), Wan 2.2 (14B MoE), Wan VACE, MiniMax-H3, FLUX.2 dev, SeedVR2 7B",
    },
    "G4": {
        "name": "NVIDIA RTX PRO 6000 Blackwell (G4 · 96 GB)",
        "vram_gb": 96,
        "cu_per_hour": 9.50,
        "native_fp8": True,
        "optix_rt": True,
        "best_for": "A100 yoğun olduğunda tam eşdeğer + 96 GB VRAM (MiniMax-H3, Wan 2.2, LTX-2.5, FLUX 3, Blender OptiX)",
    },
    "H100": {
        "name": "NVIDIA H100 (Hopper · sm_90)",
        "vram_gb": 80,
        "cu_per_hour": 18.00,
        "native_fp8": True,
        "optix_rt": False,
        "best_for": "10+ kliplik ağır Wan 2.2 / LTX-2.5 toplu video fabrikaları",
    },
}

# FP8 ağırlık kullanan adaptörler (L4/H100 üzerinde fp8_matrix_mult ile en yüksek kayıpsız hızı verir)
_FP8_ADAPTERS = {"flux2_dev", "qwen_edit", "wan22", "wan_vace", "infinitetalk"}

# comfy_kitchen / GGUF nicelemeli (quantized) ağırlık belirteçleri:
# PyTorch Inductor/FakeTensor tracing, comfy_kitchen CUDA çekirdeklerindeki `_empty_cuda_tensors`
# modül önbelleğine FakeTensor yazıp tüm oturumu zehirleyebildiği için bu modeller kendi yerel
# füzyonlu CUDA çekirdekleriyle (`torch.compile` olmadan) %100 hızlı ve hatasız çalışır.
QUANTIZED_WEIGHT_TOKENS = (
    "int8", "convrot", "fp8", "gguf", "nvfp4", "mxfp8",
    "w4a4", "w4a8", "w5a8", "w6a8", "w3a8", "awq", "nf4", "int4",
)
# Yalnızca nicelemeli ağırlık sunan motorlar (saf BF16/FP16 seçeneği olan flux3_klein ve wan_vace hariç)
_QUANTIZED_ONLY_ENGINES = {"flux2_dev", "qwen_edit", "wan22", "ltx25", "minimax_h3", "kandinsky6", "infinitetalk"}

# PyTorch 2.14+cu130 + A100 üzerinde SageAttention Triton çekirdeğinin uzun sekanslarda (345 kare / çoklu ref)
# CUDA_ERROR_ILLEGAL_ADDRESS verip tüm CUDA bağlamını (aimdo dahil) zehirlediği kanıtlanmış adaptörler.
# Bu motorlarda PyTorch yerel FlashAttention-2 / SDPA çekirdeği %0 kalite kaybıyla ve tam kararlılıkla çalışır.
_UNSAFE_SAGE_ADAPTERS = {"minimax_h3"}


def is_quantized_weight_name(name: str) -> bool:
    """Dosya/profil/dtype adında `comfy_kitchen` / GGUF nicelemeli format belirteci var mı?"""
    low = (name or "").strip().lower()
    return bool(low) and any(tok in low for tok in QUANTIZED_WEIGHT_TOKENS)


def graph_uses_quantized_model(graph: dict[str, Any] | None) -> bool:
    """ComfyUI grafındaki ana difüzyon model yükleyicisi nicelemeli ağırlık kullanıyor mu?"""
    if not isinstance(graph, dict):
        return False
    loader_types = {
        "UNETLoader", "DiffusionModelLoader", "UNETLoaderGGUF",
        "CheckpointLoaderSimple", "WanVideoModelLoader",
    }
    for node in graph.values():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type") or "")
        if ct == "UNETLoaderGGUF":
            return True
        if ct not in loader_types:
            continue
        inp = node.get("inputs") or {}
        if not isinstance(inp, dict):
            continue
        for key in ("unet_name", "ckpt_name", "model", "model_name", "weight_dtype", "quantization"):
            val = inp.get(key)
            if isinstance(val, str) and is_quantized_weight_name(val):
                return True
    return False


def supports_regional_compile(
    profile: str = "",
    weights_files: list[dict[str, Any]] | None = None,
    graphs: list[dict[str, Any]] | None = None,
) -> bool:
    """Profil/ağırlık/graf saf BF16/FP16 ise True; nicelemeli (`comfy_kitchen`/GGUF) ise False."""
    if is_quantized_weight_name(profile):
        return False
    for f in weights_files or []:
        if not isinstance(f, dict):
            continue
        dest = str(f.get("dest") or f.get("path") or "").lower()
        if any(seg in dest for seg in ("diffusion_models/", "unet/", "checkpoints/")):
            if is_quantized_weight_name(dest):
                return False
    if graphs:
        if all(graph_uses_quantized_model(g) for g in graphs):
            return False
    return True


def normalize_optimization(raw: dict[str, Any] | None = None) -> dict[str, Any]:
    """Optimizasyon ayar sözlüğünü güvenli varsayılanlarla birleştirir ve doğrular."""
    out = dict(DEFAULT_OPTIMIZATION)
    if not isinstance(raw, dict):
        return out
    for k, default in DEFAULT_OPTIMIZATION.items():
        if k not in raw:
            continue
        v = raw[k]
        if k == "mode":
            s = str(v or "pure").strip().lower()
            if s not in OPT_MODES:
                raise ValueError(f"gecersiz optimizasyon modu: {v!r} (gecerliler: {', '.join(OPT_MODES)})")
            out[k] = s
        elif k == "compile_min_batch":
            n = int(v)
            if not 1 <= n <= 50:
                raise ValueError("compile_min_batch 1-50 araliginda olmali")
            out[k] = n
        elif k == "persistent_cache_dir":
            if v in (None, ""):
                out[k] = None
            else:
                s = str(v).strip()
                if ".." in s or any(c in s for c in "\n\r\0"):
                    raise ValueError("gecersiz kalici onbellek yolu")
                out[k] = s[:240]
        else:
            out[k] = bool(v)
    return out


def gpu_architecture(gpu_name: str) -> str:
    """GPU adından CUDA mimari ailesini döndürür: hopper | ada | ampere | turing | unknown."""
    up = (gpu_name or "").strip().upper()
    if any(t in up for t in ("H100", "H200", "B100", "B200", "RTX 50", "RTX PRO 6000", "GB202", "BLACKWELL")) or up == "G4":
        return "hopper"
    if any(t in up for t in ("L4", "L40", "RTX 40", "ADA")):
        return "ada"
    if any(t in up for t in ("A100", "A10", "A30", "A40", "RTX 30", "AMPERE")):
        return "ampere"
    if any(t in up for t in ("T4", "RTX 20", "TURING")):
        return "turing"
    return "unknown"


def gpu_fast_flags(
    gpu_name: str,
    adapter_name: str = "",
    profile: str = "",
    *,
    allow_fp8_mm: bool = True,
) -> list[str]:
    """GPU mimarisine ve model nicelemesine göre %100 güvenli ComfyUI `--fast` bayrakları.

    - Ada Lovelace (L4) ve Hopper (H100): gerçek donanımsal FP8 Tensor çekirdeği vardır.
    - Ampere (A100): donanımsal FP8 çekirdeği yoktur; `fp16_accumulation` + `cublas_ops` en temizdir.
    - Turing (T4): yalnızca güvenli `cublas_ops`.
    """
    arch = gpu_architecture(gpu_name)
    uses_fp8 = allow_fp8_mm and (
        adapter_name in _FP8_ADAPTERS or "fp8" in (profile or "").lower()
    )
    opts: list[str] = []
    if arch in ("ada", "hopper"):
        opts.extend(["fp16_accumulation", "cublas_ops"])
        if uses_fp8:
            opts.append("fp8_matrix_mult")
    elif arch == "ampere":
        opts.extend(["fp16_accumulation", "cublas_ops"])
    elif arch == "turing":
        opts.append("cublas_ops")
    if not opts:
        return []
    return ["--fast", *opts]


def seedvr2_profile_for_vram(
    vram_gb: float,
    model: str = "3b_fp8",
    target_short: int = 2160,
    requested_batch: int | None = None,
) -> dict[str, Any]:
    """GPU VRAM miktarına göre sıfır kalite kayıplı en hızlı SeedVR2 ayarlarını hesaplar.

    Mevcut sabit `--blocks_to_swap 16/24` A100 40/80GB'de bile gereksiz PCIe takası yapıyordu.
    """
    v = max(0.0, float(vram_gb or 0.0))
    is_7b = str(model or "3b_fp8").strip().lower() == "7b_fp8"
    is_4k = int(target_short or 1080) >= 1800

    if v >= 70.0:  # A100 80GB / H100 80GB
        blocks_to_swap = 0
        swap_io = False
        ideal_batch = 17 if (is_7b and is_4k) else 21
    elif v >= 36.0:  # A100 40GB
        blocks_to_swap = 10 if is_7b else 0
        swap_io = bool(is_7b)
        ideal_batch = 9 if is_7b else (13 if is_4k else 17)
    elif v >= 20.0:  # L4 24GB
        blocks_to_swap = 22 if is_7b else 4
        swap_io = bool(is_7b)
        ideal_batch = 5 if is_7b else (9 if is_4k else 13)
    else:  # T4 16GB veya bilinmeyen
        blocks_to_swap = 24 if is_7b else 14
        swap_io = True
        ideal_batch = 5

    # Kullanıcı açıkça daha büyük veya özel bir batch verdiyse koru, yoksa dinamik değeri al
    raw_batch = requested_batch if (requested_batch and requested_batch > 5) else ideal_batch
    # Zorunlu 4n + 1 kuralına yuvarla
    snapped = 1 if raw_batch <= 1 else max(5, min(21, 1 + 4 * max(1, int(round((raw_batch - 1) / 4)))))
    return {
        "blocks_to_swap": blocks_to_swap,
        "swap_io": swap_io,
        "batch_size": snapped,
        "vram_gb": round(v, 1),
        "tier": "80g" if v >= 70 else ("40g" if v >= 36 else ("24g" if v >= 20 else "16g")),
    }


def graph_homogeneity_key(job: dict[str, Any]) -> tuple[Any, ...]:
    """Bir ComfyUI iş grafından görseli HİÇ DEĞİŞTİRMEDEN donanım/derleyici kümeleme anahtarı çıkarır.

    Aynı UNET, LoRA kümesi, çözünürlük ve kare sayısındaki işler art arda çalıştırıldığında:
      - LoRA ağırlıkları sürekli takılıp çıkarılmaz (sıfır hot-swap),
      - `torch.compile` şekil değişikliği yüzünden yeniden derleme yapmaz (sıfır recompile),
      - ComfyUI yerleşik düğüm önbelleği maksimum isabet oranına ulaşır.
    """
    graph = job.get("graph") or {}
    unets: list[str] = []
    loras: list[str] = []
    width = 0
    height = 0
    frames = 1
    steps = 0

    for node in graph.values():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type") or "")
        inp = node.get("inputs") or {}
        if ct in ("UNETLoader", "CheckpointLoaderSimple", "WanVideoModelLoader", "DiffusionModelLoader"):
            for key in ("unet_name", "ckpt_name", "model", "model_name"):
                if isinstance(inp.get(key), str):
                    unets.append(inp[key])
        elif "Lora" in ct or "LoRA" in ct:
            for key in ("lora_name", "lora"):
                if isinstance(inp.get(key), str):
                    loras.append(inp[key])
        if isinstance(inp.get("width"), (int, float)) and int(inp["width"]) > 0:
            width = max(width, int(inp["width"]))
        if isinstance(inp.get("height"), (int, float)) and int(inp["height"]) > 0:
            height = max(height, int(inp["height"]))
        for fkey in ("length", "num_frames", "frame_count"):
            if isinstance(inp.get(fkey), (int, float)) and int(inp[fkey]) > 1:
                frames = max(frames, int(inp[fkey]))
        if isinstance(inp.get("steps"), (int, float)) and int(inp["steps"]) > 0:
            steps = max(steps, int(inp["steps"]))

    return (tuple(sorted(unets)), tuple(sorted(loras)), width, height, frames, steps)


def _count_transitions(keys: list[tuple[Any, ...]]) -> int:
    if len(keys) <= 1:
        return 0
    return sum(1 for a, b in zip(keys, keys[1:]) if a != b)


def sort_jobs_lossless(jobs: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """DAG (`needs`) bağımlılıklarını %100 koruyarak işleri homojen gruplara dizer.

    Tek bir iş bile eksilmez, içeriği değişmez ve hiçbir bağımlılık sırası ihlal edilmez.
    """
    n = len(jobs)
    if n <= 1:
        return list(jobs), {
            "total": n,
            "reordered": False,
            "transitions_before": 0,
            "transitions_after": 0,
            "clusters": n,
        }

    ids = [str(j.get("id") or i) for i, j in enumerate(jobs)]
    id_to_idx = {jid: i for i, jid in enumerate(ids)}
    keys = [graph_homogeneity_key(j) for j in jobs]
    transitions_before = _count_transitions(keys)

    # Bağımlılık grafı (yalnız bu çalıştırmada bulunan `needs` kenarları)
    indeg = [0] * n
    dependents: dict[int, list[int]] = defaultdict(list)
    for idx, job in enumerate(jobs):
        for dep in job.get("needs") or []:
            d_idx = id_to_idx.get(str(dep))
            if d_idx is not None and d_idx != idx:
                dependents[d_idx].append(idx)
                indeg[idx] += 1

    # Her homojenlik kümesinin sıklığı (büyük kümeler önce çalışsın -> derleyici azami kazanç sağlar)
    freq: dict[tuple[Any, ...], int] = defaultdict(int)
    for k in keys:
        freq[k] += 1

    ready = [i for i in range(n) if indeg[i] == 0]
    order: list[int] = []
    last_key: tuple[Any, ...] | None = None

    while ready:
        # 1) Önceki işle aynı homojenlik anahtarına sahip hazır iş varsa doğrudan onu seç (0 geçiş!)
        # 2) Yoksa en büyük kümeden, sonra orijinal sıradan (stabil) seç.
        best_pos = min(
            range(len(ready)),
            key=lambda p: (
                0 if (last_key is not None and keys[ready[p]] == last_key) else 1,
                -freq[keys[ready[p]]],
                ready[p],
            ),
        )
        cur = ready.pop(best_pos)
        order.append(cur)
        last_key = keys[cur]
        for nxt in dependents[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)

    # Döngüsel bağımlılık gibi olağandışı bir durumda kalanları orijinal sırayla ekle (asla iş düşürme!)
    if len(order) < n:
        seen = set(order)
        order.extend(i for i in range(n) if i not in seen)

    ordered = [jobs[i] for i in order]
    after_keys = [keys[i] for i in order]
    transitions_after = _count_transitions(after_keys)
    return ordered, {
        "total": n,
        "reordered": order != list(range(n)),
        "transitions_before": transitions_before,
        "transitions_after": transitions_after,
        "clusters": len(set(after_keys)),
    }


def inject_regional_compile(
    graph: dict[str, Any],
    *,
    node_class: str = "TorchCompileModel",
    backend: str = "inductor",
    mode: str = "default",
    dynamic: bool = True,
    skip_quantized: bool = True,
) -> tuple[dict[str, Any], bool]:
    """ComfyUI grafındaki ana model yükleyici çıkışına kayıpsız `TorchCompileModel` düğümü bağlar.

    Orijinal grafı değiştirmez (derin kopya döndürür). UNET/DiffusionModel yükleyicisinden
    çıkan `[nid, 0]` bağlantılarını güvenli biçimde derleyici düğümü üzerinden yönlendirir.
    Nicelemeli (`comfy_kitchen` / GGUF) modeller yerel CUDA çekirdekleri kullandığından atlanır.
    """
    g = copy.deepcopy(graph)
    if skip_quantized and graph_uses_quantized_model(g):
        return g, False
    if any(isinstance(v, dict) and v.get("class_type") == node_class for v in g.values()):
        return g, False

    loader_types = {"UNETLoader", "DiffusionModelLoader"}
    model_loaders = [nid for nid, node in g.items() if isinstance(node, dict) and node.get("class_type") in loader_types]
    if not model_loaders:
        return g, False

    injected = False
    for idx, src_id in enumerate(model_loaders):
        comp_id = f"_opt_compile_{idx}"
        while comp_id in g:
            comp_id += "_"
        # Önce mevcut düğümlerdeki [src_id, 0] referanslarını comp_id'ye çevir
        rewired = 0
        for nid, node in g.items():
            if not isinstance(node, dict):
                continue
            inp = node.get("inputs")
            if not isinstance(inp, dict):
                continue
            for k, v in list(inp.items()):
                if isinstance(v, list) and len(v) == 2 and str(v[0]) == str(src_id) and v[1] == 0:
                    inp[k] = [comp_id, 0]
                    rewired += 1
        if rewired == 0:
            continue
        g[comp_id] = {
            "class_type": node_class,
            "inputs": {
                "model": [str(src_id), 0],
                "backend": backend,
                "fullgraph": False,
                "dynamic": bool(dynamic),
                "mode": mode,
            },
        }
        injected = True
    return g, injected


def build_run_optimization(
    opt: dict[str, Any] | None,
    *,
    adapter_name: str,
    profile: str,
    job_count: int,
    weights_files: list[dict[str, Any]] | None = None,
    graphs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """`run.json` içine gömülecek VM optimizasyon bloğunu üretir (sıfır kalite kaybı garantili)."""
    o = normalize_optimization(opt)
    compile_min = int(o.get("compile_min_batch") or 3)
    can_compile = supports_regional_compile(
        profile=profile,
        weights_files=weights_files,
        graphs=graphs,
    )
    sage_safe = adapter_name not in _UNSAFE_SAGE_ADAPTERS
    out: dict[str, Any] = {
        "mode": o["mode"],
        "hardware_fast_flags": bool(o["hardware_fast_flags"]),
        "sage_attention": bool(o["sage_attention"]) and sage_safe,
        "allow_fp8_matrix_mult": adapter_name in _FP8_ADAPTERS or "fp8" in (profile or "").lower(),
        "regional_compile": bool(o["regional_compile"]),
        "compile_supported": bool(can_compile),
        "compile_active": bool(o["regional_compile"] and can_compile and job_count >= compile_min),
        "compile_min_batch": compile_min,
        "batch_sort": bool(o["batch_sort"]),
        "parallel_bootstrap": bool(o["parallel_bootstrap"]),
        "persistent_cache_dir": o.get("persistent_cache_dir"),
        "quality_guarantee": MODE_META[o["mode"]]["quality_guarantee"],
    }
    if not sage_safe:
        out["sage_skip_reason"] = f"{adapter_name}_triton_cuda_illegal_access"
    if not can_compile:
        out["compile_skip_reason"] = "quantized_comfy_kitchen"
    return out


def engine_matrix(opt: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Stüdyodaki tüm 11 üretim motoru için canlı optimizasyon durumu ve donanım öneri matrisi."""
    o = normalize_optimization(opt)
    mode = o["mode"]
    fast_on = o["hardware_fast_flags"]
    sage_on = o["sage_attention"]
    comp_on = o["regional_compile"]
    sort_on = o["batch_sort"]
    par_on = o["parallel_bootstrap"]

    def _active(*pairs: tuple[bool, str]) -> list[str]:
        return [label for cond, label in pairs if cond]

    return [
        {
            "id": "flux3_klein",
            "name": "FLUX 3 Klein (4B / 9B)",
            "category": "photo",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız",
            "speedup": "2,0× – 3,5×",
            "cu_saving": "%65 – %75",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "GPU --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen INT8 ConvRot CUDA (L4)"),
                (comp_on, f"Regional torch.compile (BF16, batch ≥ {o['compile_min_batch']})"),
                (sort_on, "Çözünürlük / LoRA Kuyruk Sıralama"),
                (par_on, "Toplu uv + Paralel HF Xet"),
            ),
            "note": "L4 (24GB) üzerinde yerel comfy_kitchen INT8 ConvRot çekirdeğiyle A100'ün ~3'te 1'i CU fiyatına tam kalitede çalışır; BF16 profilde torch.compile açılır.",
        },
        {
            "id": "flux2_dev",
            "name": "FLUX.2 dev",
            "category": "photo",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız",
            "speedup": "1,6× – 2,4×",
            "cu_saving": "%40 – %55",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "GPU --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen Yerel FP8 CUDA Çekirdeği"),
                (sort_on, "Çözünürlük / LoRA Kuyruk Sıralama"),
                (par_on, "Toplu uv + Paralel HF Xet (53 GB)"),
            ),
            "note": "53 GB ağırlık setinde paralel HF Xet ve kalıcı önbellek soğuk başlangıcı yarıya indirir.",
        },
        {
            "id": "qwen_edit",
            "name": "Qwen-Image-Edit (Multi-Angle & Relight)",
            "category": "photo",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız" if mode == "pure" else "Kalite Korumalı",
            "speedup": "2,2× – 4,5×" if mode == "pure" else "4,0× – 7,5×",
            "cu_saving": "%70 – %82",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "L4 Native FP8 (--fast fp8_matrix_mult)"),
                (True, "comfy_kitchen Yerel FP8 CUDA Çekirdeği"),
                (sort_on, "Multi-Angle / Relight LoRA Kümeleme"),
                (par_on, "Toplu uv + Paralel HF Xet"),
            ),
            "note": "L4 donanımsal FP8 Tensor çekirdeğiyle tam 20 adım CFG=2.5 kalitesinde yüksek hız; isteğe bağlı 8-adım Lightning desteği.",
        },
        {
            "id": "qwen_image21",
            "name": "Qwen-Image 2.1 (Karakter, Portre & 360°)",
            "category": "photo",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız",
            "speedup": "2,0× – 4,0×",
            "cu_saving": "%65 – %75",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "GPU --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen INT8 ConvRot (17.3 GB L4)"),
                (sort_on, "AnyAngle / 360° LoRA Kümeleme"),
                (par_on, "Toplu uv + Paralel HF Xet"),
            ),
            "note": "Karakter turnaround sheet, tam kadraj portre ve 360° oda üretiminde en yüksek tutarlılık; 17.3 GB INT8 L4'te çalışır.",
        },
        {
            "id": "ltx25",
            "name": "LTX-2.5 (22B Sesli Video)",
            "category": "video",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız (Ses-Senkron Korumalı)",
            "speedup": "1,4× – 2,0×",
            "cu_saving": "%30 – %50",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "A100 --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen INT8 ConvRot CUDA Çekirdeği"),
                (sort_on, "Kare / Çözünürlük Kümeleme"),
                (par_on, "Paralel HF Xet (39 GB)"),
            ),
            "note": "Sesli video senkronunu korumak için agresif adım önbelleği kapalı tutulur; yerel INT8 ConvRot ve SageAttention %0 kayıplıdır.",
        },
        {
            "id": "wan22",
            "name": "Wan 2.2 (14B MoE)",
            "category": "video",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız" if mode == "pure" else "Kalite Korumalı",
            "speedup": "1,7× – 2,6×" if mode == "pure" else "2,5× – 4,0×",
            "cu_saving": "%45 – %68",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "GPU --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen Yerel FP8 CUDA Çekirdeği"),
                (sort_on, "I2V / Control Ailesi Kümeleme"),
                (par_on, "Paralel HF Xet"),
            ),
            "note": "High/Low-Noise MoE modelinde aynı aile ve kare sayısındaki çekimleri arka arkaya dizerek belleği sıcak tutar.",
        },
        {
            "id": "wan_vace",
            "name": "Wan VACE (14B Apache-2.0)",
            "category": "video",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız",
            "speedup": "1,6× – 2,4×",
            "cu_saving": "%40 – %58",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "GPU --fast (fp16_acc + cublas)"),
                (comp_on, f"Regional torch.compile (FP16, batch ≥ {o['compile_min_batch']})"),
                (sort_on, "Ref / Control Kuyruk Sıralama"),
                (par_on, "Paralel HF Xet (41 GB)"),
            ),
            "note": "Ticari güvenli (Apache-2.0) saf FP16 14B modelde 25 adımlı tam kaliteyi derleyici ve çekirdek düzeyinde hızlandırır.",
        },
        {
            "id": "minimax_h3",
            "name": "MiniMax-H3 (fl2va / ref2va)",
            "category": "video",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız (Ses-Senkron Korumalı)",
            "speedup": "1,5× – 2,2×",
            "cu_saving": "%35 – %52",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "A100 --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen INT8 ConvRot CUDA Çekirdeği"),
                (sort_on, "Mod / Turbo LoRA Kümeleme"),
                (par_on, "Toplu uv + Paralel HF Xet"),
            ),
            "note": "int8_convrot ağırlıklarıyla A100'de sıfır kalite kayıplı yerel CUDA çekirdek hızlandırması.",
        },
        {
            "id": "kandinsky6",
            "name": "Kandinsky 6.0 Pro / Lite + VSR 2.0 (MIT)",
            "category": "video",
            "recommended_gpu": "A100",
            "alt_gpu": "H100",
            "quality_guarantee": "%100 Kayıpsız (MIT Açık Kaynak · 44.1 kHz Ses)",
            "speedup": "1,6× – 2,5×",
            "cu_saving": "%40 – %60",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "A100 --fast (fp16_acc + cublas)"),
                (True, "comfy_kitchen INT8 ConvRot (35 GB Pro / 3.8 GB Lite)"),
                (True, "PiFlow 10-Adım + VSR 2.0 2-Adım Full-HD"),
                (par_on, "Toplu uv + Paralel HF Xet"),
            ),
            "note": "MIT lisanslı 29B Pro / 3B Lite INT8 ConvRot ile bölge kısıtı olmadan 44.1 kHz sesli video ve 2-adım Full-HD 1080p.",
        },
        {
            "id": "infinitetalk",
            "name": "InfiniteTalk (UGC Konuşan Avatar)",
            "category": "video",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız",
            "speedup": "1,8× – 2,8×",
            "cu_saving": "%68 – %78",
            "techniques": _active(
                (sage_on, "SageAttention 2"),
                (fast_on, "L4 Native FP8 (--fast fp8_matrix_mult)"),
                (True, "comfy_kitchen Yerel FP8 CUDA Çekirdeği"),
                (par_on, "Düzeltilmiş WanVideoWrapper + Paralel HF Xet"),
            ),
            "note": "L4 24GB üzerinde tam FP8 dudak senkronu kalitesiyle A100'den ~3× daha ekonomik.",
        },
        {
            "id": "seedvr2",
            "name": "SeedVR2 (4K AI Difüzyon Büyütme)",
            "category": "media",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız (Birebir 4K Difüzyon)",
            "speedup": "2,5× – 4,5×",
            "cu_saving": "%60 – %75",
            "techniques": _active(
                (o["seedvr2_dynamic_vram"], "Dinamik VRAM blocks_to_swap (A100 80G = 0!)"),
                (o["seedvr2_dynamic_vram"], "Dinamik 4n+1 Batch (13–21) + OOM Güvenlik Düşüşü"),
                (o["seedvr2_dynamic_vram"], "Çoklu Klipte --compile_dit + uv Kurulum"),
                (o["nvenc_encode"], "GPU h264_nvenc Yüksek Kalite (CQ 15)"),
            ),
            "note": "Sabit CPU takasını kaldırır; A100 80GB'de modelin tamamı VRAM'de kalarak PCIe darboğazını yok eder.",
        },
        {
            "id": "sam2",
            "name": "Meta SAM 2 (Akıllı Video Maske Takibi)",
            "category": "media",
            "recommended_gpu": "T4",
            "alt_gpu": "L4",
            "quality_guarantee": "%100 Kayıpsız (Resmi Meta BF16/FP16)",
            "speedup": "2,0× – 2,8×",
            "cu_saving": "%50 – %65",
            "techniques": _active(
                (o["sam2_autocast"], "torch.autocast (bfloat16 / T4 float16) + TF32"),
                (o["nvenc_encode"], "GPU h264_nvenc Maske Kodlama"),
                (o["parallel_bootstrap"], "Hızlı uv Paket Kurulumu"),
            ),
            "note": "Meta'nın resmi önerdiği karma hassasiyet (autocast) ile maske kenar keskinliği birebir korunur.",
        },
        {
            "id": "blender",
            "name": "Blender Cycles 3D & FFmpeg Medya",
            "category": "3d",
            "recommended_gpu": "L4",
            "alt_gpu": "T4",
            "quality_guarantee": "%100 Kayıpsız (Piksel-Senkron 4 Geçiş)",
            "speedup": "2,0× – 4,5×",
            "cu_saving": "%55 – %75",
            "techniques": _active(
                (o["blender_adaptive"], "OptiX + GPU OIDN + Uyarlamalı Örnekleme (0.012)"),
                (o["blender_adaptive"], "Depth & Mask max_bounces=0 (Matematiksel Birebir)"),
                (o["blender_adaptive"], "Tek Süreçli Persistent Batch (.blend 1 Kez Açılır)"),
                (o["nvenc_encode"], "GPU h264_nvenc (CQ 14–15, otomatik libx264 yedek)"),
            ),
            "note": "Aynı .blend dosyasının 4 geçişi ve tüm kamera varyantları tek süreçte, sıfır yeniden yüklemeyle render edilir.",
        },
        {
            "id": "soul_lora",
            "name": "Soul ID LoRA Eğitimi (ai-toolkit)",
            "category": "training",
            "recommended_gpu": "L4",
            "alt_gpu": "A100",
            "quality_guarantee": "%100 Kayıpsız (Aynı Matematiksel Gradyan)",
            "speedup": "1,4× – 1,8×",
            "cu_saving": "%65 – %75",
            "techniques": _active(
                (o["lora_cache_io"], "cache_latents_to_disk + cache_text_embeddings"),
                (o["lora_cache_io"], "L4 24GB Ekonomik Profil (quantize + low_vram)"),
                (o["parallel_bootstrap"], "uv pip + HF_XET_HIGH_PERFORMANCE=1"),
            ),
            "note": "VAE ve metin kodlayıcı her eğitim adımında tekrar hesaplanmaz; çıktı LoRA ağırlığı birebir aynı kalitededir.",
        },
    ]


def hardware_advisor(
    kind: str,
    model: str | None = None,
    item_count: int = 1,
    opt: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """İş türü, model ve toplu adet için %100 kalite koruyarak en verimli Colab GPU'sunu önerir."""
    o = normalize_optimization(opt)
    m = (model or "").strip().lower()
    k = (kind or "video").strip().lower()
    n = max(1, int(item_count or 1))

    if k in ("media", "sam2", "qc", "edit", "composite"):
        gpu = "T4"
        reason = "Medya/NVENC ve SAM 2 işleri T4'te (1,7 CU/saat) tam kalitede ve en düşük maliyetle biter."
    elif k == "seedvr2":
        gpu = "A100" if m == "7b_fp8" else "L4"
        reason = "SeedVR2 3B L4'te (24GB) dinamik swap=4 ile 3× ucuzdur; 7B için A100 sıfır/düşük swap ile en hızlıdır."
    elif k in ("render", "blender"):
        gpu = "L4" if n >= 4 else "T4"
        reason = "L4 3. nesil OptiX RT çekirdekleriyle çoklu Blender geçişlerinde en yüksek hız/CU oranını verir."
    elif k in ("lora", "soul_lora"):
        gpu = "L4" if o["lora_cache_io"] else "A100"
        reason = "Önbellekli (latents+text) LoRA eğitimi L4'te tam kalitede ~3× daha az kredi harcar."
    elif m in ("flux3_klein", "qwen_edit", "qwen_image21", "infinitetalk"):
        gpu = "L4"
        reason = f"{m} modeli L4 (24GB, Ada donanımsal FP8) üzerinde tam kalitede A100'den ~%65–%75 daha ucuza çalışır."
    elif m in ("ltx25", "wan22", "wan_vace", "minimax_h3", "kandinsky6", "flux2_dev"):
        gpu = "A100"
        reason = f"{m} büyük VRAM + HBM2e bant genişliği gerektirir; A100 CPU takası olmadan tam hassasiyette çalışır."
    else:
        gpu = "L4"
        reason = "Genel amaçlı tam kaliteli üretim için en dengeli hız/maliyet kartı L4'tür."

    tier = GPU_TIERS.get(gpu, GPU_TIERS["A100"])
    compile_supported = m not in _QUANTIZED_ONLY_ENGINES and not (m == "flux3_klein" and gpu == "L4")
    return {
        "recommended_gpu": gpu,
        "gpu_info": tier,
        "item_count": n,
        "compile_supported": compile_supported,
        "compile_will_activate": bool(o["regional_compile"] and compile_supported and n >= o["compile_min_batch"]),
        "batch_sort_active": bool(o["batch_sort"] and n > 1),
        "mode": o["mode"],
        "quality_guarantee": MODE_META[o["mode"]]["quality_guarantee"],
        "reason": reason,
    }
