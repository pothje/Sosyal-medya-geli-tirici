import React, { useState } from 'react';
import { Camera, Check, Clapperboard, Copy, Film, Megaphone, Mic, Palette, Sliders, Sparkles, Users, Volume2 } from 'lucide-react';
import { PlatformProductionBible } from '../utils/productionBible';
import type { EtsySeoAnalysis } from '../utils/studioEngine';
import { StudioCard } from './StudioCard';

const CopyTextButton: React.FC<{ text: string; label?: string }> = ({ text, label = 'Kopyala' }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* ignore */ }
  };
  return (
    <button type="button" onClick={() => void handleCopy()} className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors cursor-pointer shrink-0">
      {copied ? <><Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3.5 h-3.5" /><span>{label}</span></>}
    </button>
  );
};

const DeptHeader: React.FC<{ kicker: string; title: React.ReactNode; subtitle?: string }> = ({ kicker, title, subtitle }) => (
  <div className="space-y-1.5">
    <p className="text-xs font-medium text-[var(--color-accent)]">{kicker}</p>
    <h2 className="font-display text-2xl font-semibold text-[var(--color-ink)]">{title}</h2>
    {subtitle && <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed max-w-3xl">{subtitle}</p>}
  </div>
);

export const DirectionDepartment: React.FC<{ bible: PlatformProductionBible }> = ({ bible }) => {
  const { direction } = bible;
  return (
    <section aria-label="Yönetmenlik ve kreatif brief" className="space-y-8">
      <DeptHeader kicker="01. Yönetmenlik & Kreatif Yaklaşım" title={bible.campaignTitle} subtitle={bible.summary} />
      <StudioCard variant="surface" padding="md" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--color-accent)]">Ana Açılış Kancası (İlk 3 Saniye)</span>
          <CopyTextButton text={direction.keyHook} />
        </div>
        <p className="font-display text-xl font-medium text-[var(--color-ink)] leading-snug">“{direction.keyHook}”</p>
      </StudioCard>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <StudioCard variant="surface" padding="md" className="space-y-3">
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)] flex items-center gap-2"><Clapperboard className="w-4 h-4 text-[var(--color-accent)]" /><span>Yönetmen Vizyonu (Director’s Treatment)</span></h3>
          <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed">{direction.creativeTreatment}</p>
        </StudioCard>
        <StudioCard variant="surface" padding="md" className="space-y-3">
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)] flex items-center gap-2"><Palette className="w-4 h-4 text-[var(--color-accent)]" /><span>Görsel Atmosfer & Renk Sıcaklığı</span></h3>
          <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed">{direction.visualStyle}</p>
          <p className="text-xs font-mono text-[var(--color-accent)] pt-2 border-t border-[var(--color-rule)]">{direction.colorTemperature}</p>
        </StudioCard>
      </div>
      <StudioCard variant="surface" className="divide-y divide-[var(--color-rule)]">
        {[
          ['Tempo & Kurgu Ritmi', direction.pacingNote],
          ['Hedef İzleyici', direction.targetAudience],
          ['Temel Mesaj', direction.coreMessage],
        ].map(([label, val]) => (
          <div key={label} className="grid grid-cols-1 sm:grid-cols-3 gap-2 px-6 py-4">
            <span className="text-xs font-medium text-[var(--color-ink-muted)]">{label}</span>
            <p className="sm:col-span-2 text-sm text-[var(--color-ink)] leading-relaxed">{val}</p>
          </div>
        ))}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 px-6 py-4">
          <span className="text-xs font-medium text-[var(--color-ink-muted)]">Üretilecek Çıktılar</span>
          <ul className="sm:col-span-2 space-y-1.5 text-sm text-[var(--color-ink)]">
            {direction.formatDeliverables.map((item, i) => (
              <li key={i} className="flex items-start gap-2"><span className="font-mono text-xs text-[var(--color-accent)] mt-0.5 tabular-nums">{String(i + 1).padStart(2, '0')}.</span><span>{item}</span></li>
            ))}
          </ul>
        </div>
      </StudioCard>
    </section>
  );
};

export const CastingDepartment: React.FC<{ bible: PlatformProductionBible }> = ({ bible }) => {
  const { castingAndWardrobe: cw } = bible;
  return (
    <section aria-label="Oyuncu, cast, kostüm ve set tasarımı" className="space-y-8">
      <DeptHeader kicker="02. Oyuncu, Cast, Kostüm & Sanat Yönetimi" title="Karakter, Beden Dili, Gardırop & Set Envanteri" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <StudioCard variant="surface" padding="md" className="space-y-5">
          <div className="space-y-1.5">
            <h3 className="font-display text-base font-semibold text-[var(--color-ink)] flex items-center gap-2"><Users className="w-4 h-4 text-[var(--color-accent)]" /><span>Oyuncu / El Modeli Profili (Casting)</span></h3>
            <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed">{cw.talentProfile}</p>
          </div>
          <div className="pt-4 border-t border-[var(--color-rule)] space-y-1.5">
            <p className="text-xs font-medium text-[var(--color-ink-muted)]">Oyunculuk & Mikro Jest Direktifi</p>
            <p className="text-sm text-[var(--color-ink)] leading-relaxed">{cw.actingDirection}</p>
          </div>
        </StudioCard>
        <StudioCard variant="surface" padding="md" className="space-y-4">
          <div className="space-y-1.5">
            <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">Kostüm, Kumaş & Renk Paleti (Wardrobe)</h3>
            <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed">{cw.wardrobeSpecs}</p>
          </div>
          <div className="pt-4 border-t border-[var(--color-rule)] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1"><p className="text-xs font-medium text-[var(--color-ink-muted)]">Saç, Makyaj & Eller (HMU)</p><p className="text-xs text-[var(--color-ink)] leading-relaxed">{cw.hairMakeupHands}</p></div>
            <div className="space-y-1"><p className="text-xs font-medium text-red-400">Sette Kesinlikle Kaçınılacaklar</p><p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{cw.avoidList}</p></div>
          </div>
        </StudioCard>
      </div>
      <StudioCard variant="surface">
        <div className="px-6 py-4 border-b border-[var(--color-rule)] flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">Set Tasarımı & Aksesuar Yerleşimi ({cw.setDesignAndProps.length} Obje)</h3>
          <span className="text-xs font-mono text-[var(--color-ink-muted)]">Art Department</span>
        </div>
        <div className="divide-y divide-[var(--color-rule)]">
          {cw.setDesignAndProps.map((prop, i) => (
            <div key={i} className="grid grid-cols-1 md:grid-cols-12 gap-3 px-6 py-4 text-sm">
              <div className="md:col-span-4 font-semibold text-[var(--color-ink)]">{prop.item}</div>
              <div className="md:col-span-4 text-[var(--color-ink-secondary)]"><span className="text-xs text-[var(--color-ink-muted)] block md:hidden mb-0.5">Konum</span>{prop.placement}</div>
              <div className="md:col-span-4 text-[var(--color-ink-muted)]"><span className="text-xs text-[var(--color-ink-muted)] block md:hidden mb-0.5">Amaç</span>{prop.purpose}</div>
            </div>
          ))}
        </div>
      </StudioCard>
    </section>
  );
};

export const ScenesDepartment: React.FC<{ bible: PlatformProductionBible; onAskDirectorScene?: (sceneTitle: string) => void }> = ({ bible, onAskDirectorScene }) => {
  const totalSec = bible.scenes.reduce((acc, s) => acc + (Number(s.durationSec) || 0), 0);
  const barColors = ['#E58D45', '#3CD09E', '#60A5FA', '#B692F6', '#E6B86A', '#F07A8C'];
  return (
    <section aria-label="Sahne sahne çekim planı, kamera ve replikler" className="space-y-8">
      <DeptHeader kicker="03. Sahne Sahne Çekim Planı, Kamera, Işık & Replikler" title={`Shot List & Senaryo Akışı (${bible.scenes.length} Sahne · ${totalSec} sn)`} />
      {totalSec > 0 && (
        <div className="space-y-2">
          <div className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 bg-[var(--color-surface)]">
            {bible.scenes.map((sc, i) => (
              <div key={sc.id} title={`${sc.number}. ${sc.title} (${sc.timecode} · ${sc.durationSec} sn)`} style={{ width: `${Math.max(4, (sc.durationSec / totalSec) * 100)}%`, backgroundColor: barColors[i % barColors.length] }} className="h-full transition-all" />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
            {bible.scenes.map((sc) => <span key={sc.id}>{String(sc.number).padStart(2, '0')} · {sc.timecode} ({sc.durationSec}s)</span>)}
          </div>
        </div>
      )}
      <div className="space-y-6">
        {bible.scenes.map((scene) => (
          <StudioCard as="article" variant="surface" key={scene.id} testId="bible-scene-card">
            <div className="px-6 py-4 border-b border-[var(--color-rule)] bg-[var(--color-surface-raised)]/60 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <span className="font-mono text-xs font-semibold text-[var(--color-accent)] tabular-nums">{String(scene.number).padStart(2, '0')} · {scene.timecode}</span>
                <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">{scene.title}</h3>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
                <span>{scene.shotType}</span><span aria-hidden="true">·</span><span>{scene.durationSec} sn</span>
                {onAskDirectorScene && <button type="button" onClick={() => onAskDirectorScene(scene.title)} className="font-sans font-semibold text-[var(--color-ink-secondary)] hover:text-[var(--color-accent)] transition-colors cursor-pointer">Revize İste</button>}
              </div>
            </div>
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-[var(--color-rule)] text-xs">
                <div><p className="text-[var(--color-ink-muted)] mb-1">Kamera Açısı & Lens</p><p className="font-mono text-[var(--color-ink)] font-medium">{scene.lensSpec}</p><p className="text-[var(--color-ink-secondary)] mt-0.5">{scene.cameraAngle}</p></div>
                <div><p className="text-[var(--color-ink-muted)] mb-1">Kamera Hareketi</p><p className="text-[var(--color-ink)] leading-relaxed">{scene.cameraMovement}</p></div>
                <div><p className="text-[var(--color-ink-muted)] mb-1">FPS & Shutter</p><p className="font-mono text-[var(--color-ink)]">{scene.fpsShutter}</p></div>
                <div><p className="text-[var(--color-ink-muted)] mb-1">Işık Kurulumu</p><p className="text-[var(--color-ink)] leading-relaxed">{scene.lightingSetup}</p></div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 space-y-1.5"><p className="text-xs font-medium text-[var(--color-ink-muted)]">Oyuncu Aksiyonu & Blokaj</p><p className="text-sm text-[var(--color-ink)] leading-relaxed">{scene.blockingAction}</p></div>
                <div className="lg:col-span-4 space-y-1.5">
                  <p className="text-xs font-medium text-[var(--color-accent)] flex items-center gap-1.5"><Mic className="w-3.5 h-3.5" /><span>Replik / Dış Ses (VO)</span></p>
                  <p className="text-sm font-medium text-[var(--color-ink)] leading-relaxed">{scene.dialogueOrVo}</p>
                  <p className="text-xs text-[var(--color-ink-muted)]">Tonlama: {scene.deliveryTone}</p>
                </div>
                <div className="lg:col-span-3 space-y-3">
                  <div><p className="text-xs font-medium text-[var(--color-ink-muted)] mb-1">Ekran Yazısı (Supers)</p><p className="text-xs text-[var(--color-ink)] leading-relaxed">{scene.onScreenText || 'Ekran yazısı yok — saf görsel'}</p></div>
                  <div><p className="text-xs font-medium text-[var(--color-ink-muted)] mb-1">Ses / Foley İşareti</p><p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{scene.soundCue}</p></div>
                </div>
              </div>
              {(scene.keyframePrompt || scene.motionPrompt) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-5 border-t border-[var(--color-rule)]">
                  {[
                    ['Harici İlk Kare (Keyframe) Prompt', scene.keyframePrompt],
                    ['Harici Hareket (I2V / Kamera) Prompt', scene.motionPrompt],
                  ].filter(([, val]) => Boolean(val)).map(([label, val]) => (
                    <StudioCard key={label as string} variant="inset" padding="sm" className="space-y-2">
                      <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-mono text-[var(--color-ink-muted)]">{label}</span><CopyTextButton text={val as string} /></div>
                      <p className="text-xs font-mono text-[var(--color-ink-secondary)] leading-relaxed">{val}</p>
                    </StudioCard>
                  ))}
                </div>
              )}
            </div>
          </StudioCard>
        ))}
      </div>
    </section>
  );
};

export const PhotoPlanDepartment: React.FC<{ bible: PlatformProductionBible }> = ({ bible }) => (
  <section aria-label="Fotoğraf çekim planı" className="space-y-8">
    <DeptHeader kicker="04. Fotoğraf Çekim Planı (Stills & Key Visuals)" title={`Kare Kare Fotoğraf Prodüksiyon Listesi (${bible.photoPlan.length} Kare)`} />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {bible.photoPlan.map((shot, idx) => (
        <StudioCard as="article" variant="surface" padding="md" key={shot.id} testId="bible-photo-card" className="flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[var(--color-accent)] tabular-nums">Kare {String(idx + 1).padStart(2, '0')} · {shot.aspectRatio} · {shot.usageSlot}</p>
                <h3 className="font-display text-lg font-semibold text-[var(--color-ink)] mt-1">{shot.title}</h3>
              </div>
              <Camera className="w-4 h-4 text-[var(--color-ink-muted)] shrink-0 mt-1" />
            </div>
            <div className="space-y-2.5 text-sm">
              <p className="text-[var(--color-ink)] leading-relaxed"><span className="text-[var(--color-ink-muted)] text-xs block mb-0.5">Kompozisyon & Kadraj</span>{shot.composition}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--color-rule)] text-xs">
                {[
                  ['Lens & Pozlama', shot.lensAndAperture, true],
                  ['Işık Kurulumu', shot.lighting, false],
                  ['Zemin & Aksesuar', shot.propsAndSurface, false],
                  ['Rötuş & Renk Notu', shot.retouchNote, false],
                ].map(([lbl, val, mono]) => (
                  <div key={lbl as string}><span className="text-[var(--color-ink-muted)] block mb-0.5">{lbl}</span><span className={mono ? 'font-mono text-[var(--color-ink)]' : 'text-[var(--color-ink-secondary)]'}>{val as string}</span></div>
                ))}
              </div>
            </div>
          </div>
          {shot.prompt && (
            <StudioCard variant="inset" padding="sm" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-mono text-[var(--color-ink-muted)]">Referans Fotoğraf Promptu</span><CopyTextButton text={shot.prompt} /></div>
              <p className="text-xs font-mono text-[var(--color-ink-secondary)] leading-relaxed">{shot.prompt}</p>
            </StudioCard>
          )}
        </StudioCard>
      ))}
    </div>
  </section>
);

export const SoundDepartment: React.FC<{ bible: PlatformProductionBible }> = ({ bible }) => {
  const { soundDesign: sd } = bible;
  return (
    <section aria-label="Ses sanatı, foley ve miksaj" className="space-y-8">
      <DeptHeader kicker="05. Ses Sanatı, Foley & Miksaj" title="Müzik Yönü, Mikrofonlama & Ses Mühendisliği" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <StudioCard variant="surface" padding="md" className="lg:col-span-2 space-y-3">
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)] flex items-center gap-2"><Volume2 className="w-4 h-4 text-[var(--color-accent)]" /><span>Müzik Mimarisi & Enstrümantasyon</span></h3>
          <p className="text-sm text-[var(--color-ink-secondary)] leading-relaxed">{sd.musicDirection}</p>
          <div className="pt-3 border-t border-[var(--color-rule)] flex flex-wrap gap-6 text-xs">
            <div><span className="text-[var(--color-ink-muted)] block">Tempo (BPM)</span><span className="font-mono text-[var(--color-ink)] font-medium">{sd.bpmRange}</span></div>
            <div><span className="text-[var(--color-ink-muted)] block">Enstrüman Paleti</span><span className="text-[var(--color-ink)]">{sd.instruments}</span></div>
          </div>
        </StudioCard>
        <StudioCard variant="surface" padding="md" className="space-y-4 text-xs">
          <div><p className="text-[var(--color-ink-muted)] mb-1">Miksaj & Loudness Hedefi</p><p className="font-mono text-sm text-[var(--color-ink)]">{sd.mixTargetLufs}</p></div>
          <div className="pt-3 border-t border-[var(--color-rule)]"><p className="text-[var(--color-ink-muted)] mb-1">Diyalog / Müzik Ducking</p><p className="text-[var(--color-ink-secondary)] leading-relaxed">{sd.dialogueDucking}</p></div>
          <div className="pt-3 border-t border-[var(--color-rule)]"><p className="text-[var(--color-ink-muted)] mb-1">Geçiş Ses Efektleri</p><p className="text-[var(--color-ink-secondary)] leading-relaxed">{sd.transitionSfx}</p></div>
        </StudioCard>
      </div>
      <StudioCard variant="surface">
        <div className="px-6 py-4 border-b border-[var(--color-rule)] flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">Zaman Kodlu Foley & ASMR Kayıt Listesi</h3>
          <span className="text-xs font-mono text-[var(--color-ink-muted)]">Cue Sheet</span>
        </div>
        <div className="divide-y divide-[var(--color-rule)]">
          {sd.foleyLayers.map((l, i) => (
            <div key={i} className="grid grid-cols-1 md:grid-cols-12 gap-3 px-6 py-4 text-sm items-center">
              <div className="md:col-span-2 font-mono text-xs text-[var(--color-accent)] tabular-nums">{l.timecode}</div>
              <div className="md:col-span-4 font-medium text-[var(--color-ink)]">{l.sound}</div>
              <div className="md:col-span-4 text-xs text-[var(--color-ink-secondary)]">{l.micNote}</div>
              <div className="md:col-span-2 font-mono text-xs text-[var(--color-ink)] md:text-right tabular-nums">{l.levelDb}</div>
            </div>
          ))}
        </div>
      </StudioCard>
    </section>
  );
};

export const PostProductionDepartment: React.FC<{ bible: PlatformProductionBible }> = ({ bible }) => {
  const { postProduction: pp } = bible;
  const rows: Array<[string, string, boolean?]> = [
    ['Kurgu Ritmi & Kesme Disiplini', pp.editingRhythm],
    ['Geçiş Dili (J-Cut / L-Cut)', pp.transitionStyle],
    ['Hız Rampaları (Speed Ramps)', pp.speedRamps],
    ['Renk Profili & LUT', pp.colorGradingLut, true],
    ['Color Grading Reçetesi', pp.colorNotes],
    ['Tipografi & Güvenli Alan (Safe Zone)', pp.typographyAndSafeZone],
    ['VFX & Hareketli Grafik', pp.vfxAndMotionGraphics],
    ['Master Export Teknik Şartnamesi', pp.exportSpecs, true],
  ];
  return (
    <section aria-label="Kurgu ve post prodüksiyon" className="space-y-8">
      <DeptHeader kicker="06. Kurgu, Renk Düzenleme & Post-Prodüksiyon" title={<span className="flex items-center gap-2.5"><Sliders className="w-5 h-5 text-[var(--color-accent)]" /><span>Finishing & Master Teslim Reçetesi</span></span>} />
      <StudioCard variant="surface" className="divide-y divide-[var(--color-rule)]">
        {rows.map(([label, val, mono]) => (
          <div key={label} className="grid grid-cols-1 md:grid-cols-12 gap-2 px-6 py-4">
            <span className="md:col-span-4 text-xs font-medium text-[var(--color-ink-muted)]">{label}</span>
            <p className={`md:col-span-8 text-sm leading-relaxed ${mono ? 'font-mono text-[var(--color-accent)]' : 'text-[var(--color-ink)]'}`}>{val}</p>
          </div>
        ))}
      </StudioCard>
    </section>
  );
};

export const DeliverablesDepartment: React.FC<{
  bible: PlatformProductionBible; etsySeo?: EtsySeoAnalysis | null; runningSeo?: boolean; seoError?: string | null; onRunEtsySeo?: () => Promise<void>;
}> = ({ bible, etsySeo, runningSeo, seoError, onRunEtsySeo }) => {
  const { deliverables } = bible;
  return (
    <section aria-label="Reklam, post, story ve metin paketi" className="space-y-10">
      <DeptHeader kicker="07. Reklam Varyantları, Post, Story & Metin Yazarlığı" title="Yayına Hazır Kampanya Çıktıları" />
      {deliverables.adVariants.length > 0 && (
        <div className="space-y-4">
          <h3 className="font-display text-lg font-semibold text-[var(--color-ink)] flex items-center gap-2"><Megaphone className="w-4 h-4 text-[var(--color-accent)]" /><span>Reklam Varyantları ({deliverables.adVariants.length} A/B/C Test)</span></h3>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {deliverables.adVariants.map((ad, i) => (
              <StudioCard as="article" variant="surface" padding="md" key={i} className="flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-mono text-[var(--color-accent)]">{ad.label}</span><CopyTextButton text={`${ad.hook}\n\n${ad.primaryText}\n\n${ad.headline} [${ad.cta}]`} /></div>
                  <p className="text-xs text-[var(--color-ink-muted)]">{ad.angle}</p>
                  <p className="text-sm font-semibold text-[var(--color-ink)] leading-snug">“{ad.hook}”</p>
                  <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{ad.primaryText}</p>
                </div>
                <div className="pt-3 border-t border-[var(--color-rule)] flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--color-ink)] truncate">{ad.headline}</span>
                  <span className="font-mono text-[var(--color-accent)] shrink-0">{ad.cta}</span>
                </div>
              </StudioCard>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-semibold text-[var(--color-ink)] flex items-center gap-2"><Film className="w-4 h-4 text-[var(--color-accent)]" /><span>Post & Carousel Planı — {deliverables.postPlan.format}</span></h3>
          {deliverables.postPlan.caption && <CopyTextButton text={`${deliverables.postPlan.caption}\n\n${deliverables.postPlan.hashtags.join(' ')}`} label="Metni & Etiketleri Kopyala" />}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <StudioCard variant="surface" className="lg:col-span-7 divide-y divide-[var(--color-rule)]">
            {deliverables.postPlan.slides.map((s) => (
              <div key={s.slideNo} className="p-4 sm:px-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-[var(--color-accent)] tabular-nums">Slayt {String(s.slideNo).padStart(2, '0')}</span>
                  <span className="text-xs text-[var(--color-ink-muted)] truncate">{s.visual}</span>
                </div>
                <p className="text-sm font-semibold text-[var(--color-ink)]">{s.headline}</p>
                <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{s.body}</p>
              </div>
            ))}
          </StudioCard>
          <StudioCard variant="surface" padding="md" className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-[var(--color-ink-muted)]">Hazır Paylaşım Metni (Caption)</p>
              <p className="text-sm text-[var(--color-ink)] whitespace-pre-line leading-relaxed">{deliverables.postPlan.caption}</p>
            </div>
            {deliverables.postPlan.hashtags.length > 0 && <p className="pt-3 border-t border-[var(--color-rule)] text-xs font-mono text-[var(--color-ink-muted)] leading-relaxed">{deliverables.postPlan.hashtags.join(' ')}</p>}
          </StudioCard>
        </div>
      </div>

      {deliverables.storySequence.length > 0 && (
        <div className="space-y-4">
          <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">Story Akışı ({deliverables.storySequence.length} Karelik Etkileşim Sekansı)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {deliverables.storySequence.map((f) => (
              <StudioCard as="article" variant="surface" padding="sm" key={f.frameNo} className="flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[var(--color-accent)] tabular-nums">Kare {String(f.frameNo).padStart(2, '0')} · {f.goal}</p>
                  <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">{f.visualAction}</p>
                  <p className="text-sm font-medium text-[var(--color-ink)] leading-snug">“{f.overlayText}”</p>
                </div>
                <p className="pt-2.5 border-t border-[var(--color-rule)] text-xs text-[var(--color-ready)]">{f.interactiveSticker}</p>
              </StudioCard>
            ))}
          </div>
        </div>
      )}

      {deliverables.platformExtra.items.length > 0 && (
        <StudioCard variant="surface">
          <div className="px-6 py-4 border-b border-[var(--color-rule)]"><h3 className="font-display text-base font-semibold text-[var(--color-ink)]">{deliverables.platformExtra.sectionTitle}</h3></div>
          <div className="divide-y divide-[var(--color-rule)]">
            {deliverables.platformExtra.items.map((item, i) => (
              <div key={i} className="grid grid-cols-1 md:grid-cols-12 gap-2 px-6 py-4 text-sm">
                <span className="md:col-span-4 text-xs font-medium text-[var(--color-ink-muted)]">{item.label}</span>
                <p className="md:col-span-8 text-[var(--color-ink)] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </StudioCard>
      )}

      {bible.platformId === 'etsy' && onRunEtsySeo && (
        <StudioCard variant="surface" padding="md" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-medium text-[var(--color-accent)]">Canlı Etsy Algoritma Denetimi</p><h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">Etsy 13 SEO Etiket Analizi (≤ 20 Karakter)</h3></div>
            <button type="button" disabled={runningSeo} onClick={() => void onRunEtsySeo()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer">
              <Sparkles className="w-3.5 h-3.5" /><span>{runningSeo ? 'Etiketler Üretiliyor...' : etsySeo ? '13 Etiketi Yenile' : '13 Etsy Etiketi Üret'}</span>
            </button>
          </div>
          {seoError && <p className="text-xs text-[#FCA5A5] bg-[#F26D6D]/12 border border-[#F26D6D]/30 rounded-lg px-3 py-2">{seoError}</p>}
          {etsySeo && etsySeo.tags.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--color-rule)]">
                <p className="text-sm text-[var(--color-ink)]">{etsySeo.headlineTip}</p>
                <CopyTextButton text={etsySeo.tags.map((t) => t.tag).join(', ')} label="13 Etiketi Kopyala" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {etsySeo.tags.map((t, i) => (
                  <StudioCard variant="inset" key={i} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[var(--color-ink)]">{t.tag}</span>
                    <span className="font-mono text-[var(--color-ink-muted)] tabular-nums">{t.tag.length}/20</span>
                  </StudioCard>
                ))}
              </div>
            </div>
          )}
        </StudioCard>
      )}
    </section>
  );
};
