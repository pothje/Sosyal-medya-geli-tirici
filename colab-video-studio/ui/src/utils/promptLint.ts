import { PhotoSpec, Shot } from "../api";
import {
  allPhotoRefs,
  allShotRefs,
  orphanPhotoRefTags,
  orphanShotPictureTags,
  photoRefHandleMap,
  promptMentionsHandle,
  shotRefHandleMap,
  shotRefTagMap,
  stripTagsFromPrompt,
} from "../lib/refTags";

export type PromptHint = {
  level: "warn" | "tip";
  text: string;
  action?: { label: string; patch: Record<string, unknown> };
};

export type PhotoTemplate = {
  id: string;
  label: string;
  prompt: string;
  lockedPrompt: string;
};

export const PHOTO_TEMPLATES: PhotoTemplate[] = [
  {
    id: "daylight_table",
    label: "Sıcak gün ışığı (masa)",
    prompt:
      "Create a natural, unretouched daylight photograph of the product arranged as in <ref_image_0>, resting on a solid matte oak dining table near a window. Soft morning sunlight enters from the left, casting gentle directional shadows across the wood grain, neutral linen napkin nearby, subtle real-world surface imperfections, 50mm lens at f/4, true-to-life color temperature. Keep the product artwork, geometry and framing unchanged.",
    lockedPrompt:
      "Create a natural, unretouched daylight photograph of the room and matte solid oak dining table arranged as in <ref_image_0>. Soft morning sunlight enters from a window on the left, casting gentle directional shadows across the wood grain, warm neutral plaster wall in soft focus behind, 50mm lens at f/4, natural film grain and true-to-life tones.",
  },
  {
    id: "linen_flatlay",
    label: "Minimalist flat-lay (tepeden)",
    prompt:
      "Create an overhead flat-lay photograph of the product arranged as in <ref_image_0> on a warm light-beige textured table with a folded raw linen cloth at the corner and a small ceramic cup nearby. Diffused natural north window light from the side with soft contact shadows, crisp focus across the surface, 50mm lens, authentic editorial colors. Keep the product print, piece grid and proportions unchanged.",
    lockedPrompt:
      "Create an overhead flat-lay photograph of a warm light-beige oak tabletop arranged as in <ref_image_0>, with a folded raw oatmeal linen cloth and a matte stoneware mug placed at the edge. Diffused natural window light from the side, soft contact shadows, authentic unretouched tones, 50mm lens.",
  },
  {
    id: "cozy_living",
    label: "Yaşam alanı (sehpa)",
    prompt:
      "Create a candid afternoon lifestyle photograph of the product arranged as in <ref_image_0> on a walnut coffee table in a calm lived-in living room. Warm late-afternoon sunlight filters through sheer curtains, soft beige sofa and indoor greenery gently out of focus in the background, 35mm lens at f/2.8, natural shadows and muted authentic colors. Keep the product print and framing unchanged.",
    lockedPrompt:
      "Create a candid afternoon lifestyle photograph of a walnut coffee table in a calm lived-in living room arranged as in <ref_image_0>. Warm late-afternoon sunlight filters through sheer curtains, a woven knit throw and soft beige sofa gently blurred in the background, 35mm lens at f/2.8, authentic natural shadows.",
  },
  {
    id: "macro_raking",
    label: "Yakın makro doku",
    prompt:
      "Create an intimate close-up photograph of the product surface arranged as in <ref_image_0> on a brushed oak desk. Low raking natural window light catches the subtle matte paper grain and fine beveled edges, shallow depth of field with gentle background blur, 85mm macro lens, unretouched realistic color fidelity. Keep the artwork and surface detail unchanged.",
    lockedPrompt:
      "Create an intimate close-up photograph of a brushed oak desk surface arranged as in <ref_image_0>. Low raking natural window light highlights the subtle wood grain with warm soft shadows, shallow depth of field with creamy background blur, 85mm macro lens, realistic natural tones.",
  },
  {
    id: "edit_replace_bg",
    label: "Düzenle: Arka planı değiştir",
    prompt:
      "Replace the background of <ref_image_0> with a warm sunlit walnut dining room filled with soft holiday greenery, antique brass candlelight, and creamy golden window bokeh. Keep the main subject, character identity, printed product artwork, proportions, and camera angle from <ref_image_0> completely unchanged, updating only natural edge lighting and realistic contact shadows.",
    lockedPrompt:
      "Replace the room background around the tabletop of <ref_image_0> with a warm sunlit living room, soft cream plaster walls, and subtle greenery in creamy bokeh, matching natural directional shadows.",
  },
  {
    id: "edit_lighting",
    label: "Düzenle: Işık & atmosfer değiştir",
    prompt:
      "Relight the entire scene of <ref_image_0> with warm golden late-afternoon window sunlight streaming diagonally from the left, casting soft natural shadows and rich warm highlights across all surfaces. Preserve every subject, face, printed text, product detail, and object placement from <ref_image_0> exactly unchanged.",
    lockedPrompt:
      "Relight the table and room of <ref_image_0> with warm golden-hour window sunlight streaming from the left, creating soft long shadows and cozy natural highlights.",
  },
  {
    id: "edit_add_remove",
    label: "Düzenle: Nesne ekle / çıkar",
    prompt:
      "In <ref_image_0>, place a steaming speckled ceramic cocoa mug and a sprig of fresh evergreen pine on the upper-left corner of the table, matching the exact camera angle, lighting, and natural wood reflections. Keep the main subject, printed product artwork, and all other parts of <ref_image_0> completely unchanged.",
    lockedPrompt:
      "In <ref_image_0>, add a folded oatmeal linen napkin and ceramic mug on the corner of the table matching the exact natural window lighting and shadows.",
  },
  {
    id: "t2i_concept",
    label: "Saf Metinden (0 Ref · Konsept)",
    prompt:
      "Editorial indoor tabletop photograph of a cozy holiday living room with a rich dark oiled walnut dining table, steaming matte ceramic mug, fresh evergreen pine sprigs with red berries, antique brass candlestick glowing warmly, and golden winter afternoon window light streaming across the wood grain. Medium-format 50mm lens at f/4, natural photographic grain.",
    lockedPrompt:
      "Editorial indoor tabletop photograph of a dark oiled walnut dining table bathed in warm golden winter window light, 50mm lens at f/4.",
  },
];

const BUZZ_RE = /\b(photorealistic|hyperrealistic|ultra[- ]?realistic|8k|4k|uhd|masterpiece|best quality|stunning|award[- ]?winning)\b/i;
const LOCK_PRODUCT_RE = /\b(puzzle|jigsaw|artwork|printed|print|pieces|box lid)\b/i;
const REF_RE = /<ref_image_(\d+)>/g;
const OBJ_RE = /<obj_(\d+)>/g;
const NEG_PHRASE_RE = /\b(no hands|without hands|no people|never|don't|do not|no text|no watermark)\b/i;
const STATIC_NEG_RE = /(静态|静止|\bstatic\b|\bstill frame\b|\bstill image\b)/i;
const GRAYBOX_RE = /\b(graybox|greybox|clay render|3d render|blender|untextured|wireframe)\b/i;
const PUZZLE_LIFT_EN_RE = /\b(lift(?:s|ing)?|hold(?:s|ing)?\s+up|rais(?:e|es|ing))\s+(?:the\s+|a\s+)?(?:completed\s+|finished\s+|photo\s+|custom\s+|autumn\s+)?(?:jigsaw\s+)?puzzle\b/i;
const PUZZLE_LIFT_TR_RE = /puzzle['’ıiuü]?[a-zçğıöşü]*\s+(?:eline\s+alıp|havaya\s+)?kaldır/i;

export function lintPhotoPrompt(spec: PhotoSpec): PromptHint[] {
  const hints: PromptHint[] = [];
  const text = (spec.prompt || "").trim();
  const refs = allPhotoRefs(spec);
  const handleMap = photoRefHandleMap(spec);
  const activeHandles = refs.map((r) => handleMap[r]).filter(Boolean);
  const orphans = orphanPhotoRefTags(spec);
  const refsCited = Array.from(text.matchAll(REF_RE)).map((m) => m[0]);
  const anyHandleCited = activeHandles.some((h) => promptMentionsHandle(text, h));

  if (orphans.length > 0) {
    hints.push({
      level: "warn",
      text: refs.length === 0
        ? `Prompt ${orphans.join(", ")} kullanıyor ama hiç görsel referans ekli değil (0 ref / Metinden Görsele modundasın).`
        : `Promptta bağlı olmayan etiket var: ${orphans.join(", ")} (bağlı olanlar: ${activeHandles.join(", ")}).`,
      action: {
        label: "Yetim etiketleri temizle",
        patch: { prompt: stripTagsFromPrompt(text, orphans) },
      },
    });
  } else if ((spec.refs?.length ?? 0) > 0 && refsCited.length === 0 && !anyHandleCited) {
    const handleList = activeHandles.join(", ");
    hints.push({
      level: "warn",
      text: `Ek referanslar var ama promptta ${handleList} geçmiyor; model referansları yok sayabilir.`,
      action: {
        label: "Etiketleri ekle",
        patch: { prompt: text ? `${handleList} — ${text}` : `${handleList} ` },
      },
    });
  }

  const boxCount = spec.boxes?.length ?? 0;
  const badObj = Array.from(text.matchAll(OBJ_RE)).map((m) => Number(m[1])).find((n) => n < 1 || n > boxCount);
  if (badObj !== undefined) {
    hints.push({ level: "warn", text: `Prompt <obj_${badObj}> kutusunu anıyor ama yalnızca ${boxCount} yerleşim kutusu tanımlı.` });
  }

  if ((spec.lock?.length ?? 0) > 0 && LOCK_PRODUCT_RE.test(text)) {
    hints.push({
      level: "warn",
      text: "Ürün kilidi açıkken promptta ürünü (puzzle/print/pieces) tarif etmek modelin sahneye ikinci bir ürün çizmesine yol açabilir. Yalnızca ortam, masa ve ışığı anlatın.",
    });
  }

  if (text.length > 0 && text.length < 45 && !spec.upsample_prompt) {
    hints.push({ level: "tip", text: "Kısa tarifler için 'Prompt Zenginleştirici (Qwen3.5-9B)' seçeneğini açabilir veya ışık/lens detayını elle ekleyebilirsin." });
  }

  if (BUZZ_RE.test(text)) {
    hints.push({ level: "tip", text: "FLUX modelleri '8k / photorealistic / stunning' gibi sıfatlar yerine somut ışık yönü, mercek (50mm f/4) ve yüzey dokusuyla çok daha gerçekçi çıkar." });
  }

  return hints;
}

export function lintVideoPrompt(
  shot: Shot,
  modelId: string,
  resolved: Record<string, unknown>,
  components?: string[],
): PromptHint[] {
  const hints: PromptHint[] = [];
  const text = (shot.prompt || "").trim();
  const preset = String(resolved.preset ?? "");
  const neg = String(shot.negative ?? resolved.negative ?? "");
  const nag = Number(shot.nag ?? resolved.nag ?? 0);
  const hasHybrid = Boolean(components?.includes("hybrid_unet"));

  if (modelId === "wan22") {
    if (preset === "fast" && NEG_PHRASE_RE.test(text) && nag <= 0) {
      hints.push({
        level: "warn",
        text: "Wan Hızlı (4 adım) ayarda CFG=1 olduğundan olumsuz istekler ('no hands' vb.) zayıf kalır. NAG açarak negatif promptu etkinleştirebilirsiniz.",
        action: { label: "NAG 5.0 aç", patch: { nag: 5 } },
      });
    }
    if (STATIC_NEG_RE.test(neg)) {
      hints.push({
        level: "warn",
        text: "Negatif promptta durağanlık yasağı ('static/still/静态') var; sabit ürün çekiminde kamerayı bozup ürünü yamultabilir.",
        action: { label: "Temiz negatife dön", patch: { negative: undefined } },
      });
    }
  }

  if (modelId === "ltx25" && shot.mode === "control" && GRAYBOX_RE.test(text)) {
    hints.push({ level: "warn", text: "Kontrol modunda 'graybox / clay / 3D' sözcükleri klibi gri bırakabilir; yalnızca bitmiş gerçekçi malzemeyi ve ışığı yazın." });
  }

  if (modelId === "kandinsky6") {
    const openS = (text.match(/<S>/g) || []).length;
    const closeE = (text.match(/<E>/g) || []).length;
    if (openS !== closeE) {
      hints.push({
        level: "warn",
        text: "Kandinsky 6.0 konuşma etiketleri (<S>...<E>) dengesiz; her <S> etiketini <E> ile kapatın.",
      });
    }
  }

  if (modelId === "minimax_h3") {
    if (shot.mode === "ref" || shot.mode === "control") {
      const refs = allShotRefs(shot);
      const tagMap = shotRefTagMap(shot);
      const handleMap = shotRefHandleMap(shot);
      const missingHandles =
        refs.length > 0
          ? refs
              .filter((r) => {
                const tag = tagMap[r];
                const handle = handleMap[r];
                const hasTag = Boolean(tag && text.includes(tag));
                const hasHandle = Boolean(handle && promptMentionsHandle(text, handle));
                return !hasTag && !hasHandle;
              })
              .map((r) => handleMap[r] ?? tagMap[r])
              .filter(Boolean)
          : shot.mode === "ref" && !text.includes("<Picture 1>")
            ? ["<Picture 1>"]
            : [];
      if (missingHandles.length > 0) {
        const prefix = missingHandles.join(", ");
        hints.push({
          level: "warn",
          text: `Referans modunda her görsel promptta anılmalı: ${prefix} eksik (aksi hâlde model o referansı yok sayabilir).`,
          action: {
            label: `${missingHandles.length === 1 ? missingHandles[0] : "Etiketleri"} ekle`,
            patch: { prompt: text ? `${prefix} — ${text}` : `${prefix} ` },
          },
        });
      }
      const orphans = orphanShotPictureTags(shot);
      if (orphans.length > 0) {
        hints.push({
          level: "warn",
          text: `Promptta kaldırılmış bir referansa ait etiket kaldı: ${orphans.join(", ")}.`,
          action: {
            label: "Temizle",
            patch: { prompt: stripTagsFromPrompt(text, orphans) },
          },
        });
      }
      if (shot.preset === "fast" && !hasHybrid) {
        hints.push({
          level: "warn",
          text: "MiniMax-H3 referans (ref) modunda 'Hızlı (8 adım)' için Hibrit Tek Model (hybrid_unet) bileşeni açık olmalıdır; aksi hâlde 'full' veya 'draft' kullanın.",
          action: { label: "Varsayılana dön", patch: { preset: undefined } },
        });
      }
    }
    if (shot.audio_lock && preset === "draft") {
      hints.push({
        level: "warn",
        text: "AudioLock dudak senkronu için 4 adımlı 'Taslak' (544p v0.1) yetersiz kalabilir; 'Hızlı' (8 adım · Hibrit) veya 'Tam' (20 adım) önerilir.",
        action: {
          label: hasHybrid ? "Hızlı (8 adım) yap" : "Tam (20 adım) yap",
          patch: { preset: hasHybrid ? "fast" : "full" },
        },
      });
    }
    if (shot.audio_lock && text.length >= 20 && !/<d>\[/i.test(text)) {
      hints.push({
        level: "warn",
        text: "AudioLock açıkken dudak hareketinin sese oturması için promptta konuşulan metni '<d>[Turkish] ...</d>' biçiminde belirtin.",
      });
    }
    if (["i2v", "flf2v", "l2v"].includes(shot.mode) && text.length >= 20 && !/overall_soundscape\s*:/i.test(text)) {
      hints.push({ level: "tip", text: "Ses alanı yazılmazsa sistem nötr oda sesi ekler; özel ses için 'overall_soundscape:' satırı ekleyebilirsiniz." });
    }
  }

  if (PUZZLE_LIFT_EN_RE.test(text) || PUZZLE_LIFT_TR_RE.test(text)) {
    hints.push({
      level: "warn",
      text: "Fiziksel mantık uyarısı: Birleştirilmiş puzzle parçaları dağılacağı için havaya kaldırılamaz; puzzle masada düz kalmalı, elde yalnızca sert puzzle kutusu veya tek bir parça tutulmalıdır.",
    });
  }

  if (BUZZ_RE.test(text)) {
    hints.push({ level: "tip", text: "Kalite sıfatları ('photorealistic/8k') yerine gerçek kamera hareketi, mercek ve doğal ışık yönü yazmak daha kararlı hareket verir." });
  }

  return hints;
}
