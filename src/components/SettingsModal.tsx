import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, Copy, KeyRound, Laptop, Link2, Loader2, Lock, LogOut,
  RefreshCw, Settings, ShieldCheck, Sparkles, Terminal, X,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import {
  type AiProviderConfig, type AiProviderId, type DesktopAppTarget, type DesktopBridgeTaskId,
  type LocalCliToolId, MODEL_PRESETS, type StudioSettingsStatusResponse,
  buildDesktopBridgePrompt, buildLocalEnvSnippet,
} from '../utils/aiProviderSettings';
import { PUZZLE_HOOK_TYPES, type PuzzleHookTypeId } from '../utils/hookGenerator';

interface SettingsModalProps {
  open: boolean;
  activeProject: StudioProject | null;
  onClose: () => void;
  onProjectUpdated: (project: StudioProject) => void;
}

type SettingsTabId = 'providers' | 'bridge' | 'cli';

const PROVIDER_CARDS: Array<{
  id: AiProviderId;
  title: string;
  subtitle: string;
  envVar?: 'GEMINI_API_KEY' | 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY';
  apiFree?: boolean;
}> = [
  { id: 'gemini', title: 'Google Gemini', subtitle: 'Çok modlu fotoğraf analizi, 2026 Etsy SEO ve hızlı üretim', envVar: 'GEMINI_API_KEY' },
  { id: 'openai', title: 'OpenAI (ChatGPT)', subtitle: 'GPT-4o / GPT-4.1 serisi ile Yönetmen, SEO ve Kanca üretimi', envVar: 'OPENAI_API_KEY' },
  { id: 'anthropic', title: 'Anthropic (Claude)', subtitle: 'Claude Sonnet / Haiku ile doğal dil, SEO ve senaryo revizyonu', envVar: 'ANTHROPIC_API_KEY' },
  { id: 'local_cli', title: "Yerel Masaüstü CLI (API'siz)", subtitle: "Mac / PC'de kurulu Claude, Gemini veya Codex CLI oturumuna doğrudan bağlanır", apiFree: true },
  { id: 'manual_bridge', title: "Masaüstü Uygulama Köprüsü (API'siz)", subtitle: 'Claude, ChatGPT veya Gemini uygulamasından tek tıkla kopyala-yapıştır akışı', apiFree: true },
];

const LOCAL_CLI_GUIDES: Array<{ id: LocalCliToolId; name: string; vendor: string; installCmd: string; loginHint: string }> = [
  { id: 'claude', name: 'Claude CLI', vendor: 'Anthropic (Claude Pro / Max)', installCmd: 'npm install -g @anthropic-ai/claude-code', loginHint: 'Kurulumdan sonra terminalde "claude" yazıp Claude hesabınla giriş yap.' },
  { id: 'gemini', name: 'Gemini CLI', vendor: 'Google (Ücretsiz / Google Hesabı)', installCmd: 'npm install -g @google/gemini-cli', loginHint: 'Terminalde "gemini" yazıp Google hesabınla oturum aç; API anahtarı gerekmez.' },
  { id: 'codex', name: 'Codex CLI', vendor: 'OpenAI (ChatGPT Plus / Pro)', installCmd: 'npm install -g @openai/codex', loginHint: 'Terminalde "codex" yazıp ChatGPT hesabınla giriş yap.' },
];

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'providers', label: 'Sağlayıcı & API', Icon: KeyRound },
  { id: 'bridge', label: "Masaüstü Köprüsü (API'siz)", Icon: Link2 },
  { id: 'cli', label: 'Yerel CLI (Mac / PC)', Icon: Terminal },
];

const DESKTOP_APPS: Array<{ id: DesktopAppTarget; label: string }> = [
  { id: 'claude', label: 'Claude' },
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'gemini', label: 'Gemini' },
];

const INPUT_CLS = 'w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-white/[0.1] text-xs font-mono text-[#F3F1EC] disabled:opacity-60';

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, activeProject, onClose, onProjectUpdated }) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('providers');
  const [status, setStatus] = useState<StudioSettingsStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Strictly in-memory Bearer token (never persisted to browser storage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [draftConfig, setDraftConfig] = useState<AiProviderConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedMode, setCopiedMode] = useState<'env' | 'prompt' | null>(null);

  const [desktopApp, setDesktopApp] = useState<DesktopAppTarget>('claude');
  const [bridgeTask, setBridgeTask] = useState<DesktopBridgeTaskId>('etsy_seo');
  const [bridgePuzzleType, setBridgePuzzleType] = useState<PuzzleHookTypeId>('landscape');
  const [bridgeFocus, setBridgeFocus] = useState('');
  const [bridgeReply, setBridgeReply] = useState('');
  const [applyingBridge, setApplyingBridge] = useState(false);
  const [bridgeFeedback, setBridgeFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const fetchStatus = useCallback(async (refreshCli = false, tokenOverride?: string | null) => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const token = tokenOverride !== undefined ? tokenOverride : sessionToken;
      const res = await fetch(`/api/settings/status${refreshCli ? '?refresh=1' : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('Ayarlar yüklenemedi.');
      const data = (await res.json()) as StudioSettingsStatusResponse;
      setStatus(data);
      setDraftConfig(data.config);
      if (!data.auth.authenticated && token) setSessionToken(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Ayarlar durumu alınamadı.');
    } finally {
      setLoadingStatus(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (!open) return;
    setActionBanner(null);
    setBridgeFeedback(null);
    setAuthError(null);
    void fetchStatus(false);
  }, [open, fetchStatus]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const generatedBridgePrompt = useMemo(
    () => (activeProject ? buildDesktopBridgePrompt({ task: bridgeTask, project: activeProject, focusInput: bridgeFocus, puzzleType: bridgePuzzleType }) : ''),
    [activeProject, bridgeTask, bridgeFocus, bridgePuzzleType]
  );

  const envSnippet = useMemo(() => (draftConfig ? buildLocalEnvSnippet(draftConfig) : ''), [draftConfig]);

  if (!open) return null;

  const isAuthenticated = Boolean(status?.auth.authenticated && sessionToken);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim()) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint = status?.auth.requiresSetup ? '/api/settings/auth/claim' : '/api/settings/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Giriş başarısız.');
        return;
      }
      setSessionToken(data.token);
      setPasswordInput('');
      setActionBanner({
        ok: true,
        text: status?.auth.requiresSetup ? 'Yönetici şifresi oluşturuldu ve oturum açıldı.' : 'Yönetici girişi doğrulandı.',
      });
      await fetchStatus(false, data.token);
    } catch {
      setAuthError('Sunucuya bağlanılamadı.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (sessionToken) {
      await fetch('/api/settings/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${sessionToken}` } }).catch(() => undefined);
    }
    setSessionToken(null);
    setActionBanner(null);
    await fetchStatus(false, null);
  };

  const callAuthedConfig = async (path: string, method: 'PATCH' | 'POST', setBusy: (v: boolean) => void) => {
    if (!draftConfig || !sessionToken) return;
    setBusy(true);
    setActionBanner(null);
    try {
      const res = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify(draftConfig),
      });
      const data = (await res.json().catch(() => ({}))) as { config?: AiProviderConfig; ok?: boolean; message?: string; error?: string };
      if (method === 'PATCH') {
        if (!res.ok || !data.config) {
          setActionBanner({ ok: false, text: data.error || 'Ayarlar kaydedilemedi.' });
          return;
        }
        setDraftConfig(data.config);
        setStatus((prev) => (prev ? { ...prev, config: data.config! } : prev));
        setActionBanner({ ok: true, text: 'Aktif yapay zekâ sağlayıcısı ve model ayarları sunucuya kaydedildi.' });
      } else {
        setActionBanner({ ok: Boolean(data.ok), text: data.message || data.error || 'Bağlantı testi tamamlandı.' });
      }
    } catch {
      setActionBanner({ ok: false, text: method === 'PATCH' ? 'Kaydetme sırasında bağlantı hatası.' : 'Bağlantı testi yapılamadı.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async (text: string, mode: 'env' | 'prompt') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode((curr) => (curr === mode ? null : curr)), 1800);
    } catch { /* clipboard may be blocked */ }
  };

  const handleApplyBridgeReply = async () => {
    if (!activeProject || !bridgeReply.trim()) return;
    setApplyingBridge(true);
    setBridgeFeedback(null);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/bridge/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: bridgeTask, puzzleType: bridgePuzzleType, rawReply: bridgeReply }),
      });
      const data = (await res.json().catch(() => ({}))) as { project?: StudioProject; summary?: string; error?: string };
      if (!res.ok || !data.project) {
        setBridgeFeedback({ ok: false, text: data.error || 'Yanıt projeye uygulanamadı.' });
        return;
      }
      onProjectUpdated(data.project);
      setBridgeReply('');
      setBridgeFeedback({ ok: true, text: data.summary || 'Masaüstü uygulaması yanıtı aktif projeye uygulandı.' });
    } catch {
      setBridgeFeedback({ ok: false, text: 'Sunucuya bağlanılamadı.' });
    } finally {
      setApplyingBridge(false);
    }
  };

  const renderBadge = (envVar?: 'GEMINI_API_KEY' | 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY', apiFree?: boolean) => {
    const greenCls = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-400/25';
    if (apiFree) return <span className={greenCls}>API Gerektirmez</span>;
    if (!envVar || !status) return null;
    const ready = envVar === 'GEMINI_API_KEY' ? status.envReadiness.gemini : envVar === 'OPENAI_API_KEY' ? status.envReadiness.openai : status.envReadiness.anthropic;
    return ready ? (
      <span className={greenCls}><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Hazır (.env)</span>
    ) : (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.05] text-[var(--color-ink-muted)] border border-white/[0.08]">.env Anahtarı Eksik</span>
    );
  };

  const renderModelInput = (label: string, value: string, listId: string, presets: readonly string[], onChange: (v: string) => void) => (
    <label className="block space-y-1">
      <span className="text-[11px] text-[var(--color-ink-secondary)]">{label}</span>
      <input type="text" disabled={!isAuthenticated} value={value} onChange={(e) => onChange(e.target.value)} list={listId} className={INPUT_CLS} />
      <datalist id={listId}>{presets.map((m) => <option key={m} value={m} />)}</datalist>
    </label>
  );

  const desktopAppLabel = DESKTOP_APPS.find((a) => a.id === desktopApp)?.label ?? 'Claude';

  return (
    <div
      data-testid="settings-modal-backdrop"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Stüdyo Ayarları ve Masaüstü AI Köprüsü"
        data-testid="settings-modal"
        className="w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl bg-[#191511] border border-white/[0.1] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.07] bg-[#120F0C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/30 flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4 text-[var(--color-accent)]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#F3F1EC] truncate">Ayarlar &amp; AI Bağlantı Merkezi</h2>
              <p className="text-[11px] text-[var(--color-ink-muted)] truncate">Sağlayıcı seçimi, yerel CLI bağlantısı ve API&apos;siz masaüstü uygulama köprüsü</p>
            </div>
          </div>
          <button
            type="button"
            data-testid="settings-close-btn"
            aria-label="Ayarları Kapat"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-white/[0.06] bg-[#15110D] overflow-x-auto">
          {SETTINGS_TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`settings-tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === id
                  ? 'bg-[var(--color-accent)]/18 text-[#F3F1EC] border border-[var(--color-accent)]/40'
                  : 'text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loadingStatus && !status ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--color-ink-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />Sağlayıcı ve bağlantı durumu kontrol ediliyor...
            </div>
          ) : statusError ? (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-200">{statusError}</div>
          ) : null}

          {activeTab === 'providers' && status && draftConfig && (
            <div className="space-y-5">
              <div data-testid="settings-auth-box" className="p-4 rounded-xl bg-white/[0.025] border border-white/[0.08]">
                {isAuthenticated ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-[#F3F1EC]">Yönetici Oturumu Açık</p>
                        <p className="text-[11px] text-[var(--color-ink-muted)]">Sağlayıcı ve model ayarlarını düzenleyebilir, bağlantıyı test edebilirsiniz.</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="settings-logout-btn"
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />Çıkış Yap
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
                    <div className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-[var(--color-accent)] mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-[#F3F1EC]">
                          {status.auth.requiresSetup ? 'İlk Kurulum — Yönetici Şifresi Oluştur' : 'Ayarları Düzenlemek İçin Giriş Yap'}
                        </p>
                        <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
                          {status.auth.requiresSetup
                            ? 'Sağlayıcı ve model tercihlerini korumak için en az 6 karakterli bir şifre belirleyin.'
                            : 'Sunucuda tanımlı yönetici şifrenizle oturum açarak aktif AI sağlayıcısını değiştirebilirsiniz.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="password"
                        data-testid="settings-password-input"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder={status.auth.requiresSetup ? 'Yeni yönetici şifresi (en az 6 karakter)' : 'Yönetici şifrenizi girin'}
                        autoComplete={status.auth.requiresSetup ? 'new-password' : 'current-password'}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#0A0D12] border border-white/[0.1] text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60"
                      />
                      <button
                        type="submit"
                        data-testid="settings-auth-submit-btn"
                        disabled={authBusy || passwordInput.trim().length < 4}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {authBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                        {status.auth.requiresSetup ? 'Şifre Oluştur & Gir' : 'Giriş Yap'}
                      </button>
                    </div>
                    {authError && <p className="text-[11px] text-red-300">{authError}</p>}
                  </form>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-secondary)]">Aktif Yapay Zekâ Sağlayıcısı</h3>
                  <span className="text-[11px] text-[var(--color-ink-muted)]">API anahtarları yalnızca sunucu .env dosyasında tutulur</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PROVIDER_CARDS.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      data-testid={`provider-card-${card.id}`}
                      disabled={!isAuthenticated}
                      onClick={() => setDraftConfig((prev) => (prev ? { ...prev, activeProvider: card.id } : prev))}
                      className={`text-left p-3.5 rounded-xl border transition-all ${
                        draftConfig.activeProvider === card.id
                          ? 'bg-[var(--color-accent)]/12 border-[var(--color-accent)]/55'
                          : 'bg-white/[0.02] border-white/[0.07] hover:border-white/[0.16]'
                      } ${!isAuthenticated ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-semibold text-[#F3F1EC]">{card.title}</span>
                        {renderBadge(card.envVar, card.apiFree)}
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--color-ink-muted)]">{card.subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>

              {draftConfig.activeProvider !== 'manual_bridge' && (
                <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.07] space-y-3">
                  <h4 className="text-xs font-semibold text-[#F3F1EC]">Model / Araç Yapılandırması</h4>
                  {draftConfig.activeProvider === 'gemini' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {renderModelInput('Ana Gemini Modeli', draftConfig.geminiPrimaryModel, 'gemini-model-presets', MODEL_PRESETS.gemini, (v) => setDraftConfig({ ...draftConfig, geminiPrimaryModel: v }))}
                      {renderModelInput('Yedek Gemini Modeli', draftConfig.geminiFallbackModel, 'gemini-model-presets', MODEL_PRESETS.gemini, (v) => setDraftConfig({ ...draftConfig, geminiFallbackModel: v }))}
                    </div>
                  )}
                  {draftConfig.activeProvider === 'openai' && renderModelInput('OpenAI (ChatGPT) Modeli', draftConfig.openaiModel, 'openai-model-presets', MODEL_PRESETS.openai, (v) => setDraftConfig({ ...draftConfig, openaiModel: v }))}
                  {draftConfig.activeProvider === 'anthropic' && renderModelInput('Anthropic (Claude) Modeli', draftConfig.anthropicModel, 'anthropic-model-presets', MODEL_PRESETS.anthropic, (v) => setDraftConfig({ ...draftConfig, anthropicModel: v }))}
                  {draftConfig.activeProvider === 'local_cli' && (
                    <div className="flex flex-wrap gap-2">
                      {(['claude', 'gemini', 'codex'] as LocalCliToolId[]).map((tool) => (
                        <button
                          key={tool}
                          type="button"
                          disabled={!isAuthenticated}
                          onClick={() => setDraftConfig({ ...draftConfig, localCliTool: tool })}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                            draftConfig.localCliTool === tool
                              ? 'bg-[var(--color-accent)]/18 border-[var(--color-accent)]/50 text-[#F3F1EC]'
                              : 'bg-[#0A0D12] border-white/[0.08] text-[var(--color-ink-secondary)]'
                          } ${!isAuthenticated ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          {tool.toUpperCase()} CLI <span className="text-[10px] font-mono opacity-75">({status.localCli[tool].installed ? 'yüklü' : 'yok'})</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  data-testid="settings-test-btn"
                  disabled={!isAuthenticated || testingConn}
                  onClick={() => void callAuthedConfig('/api/settings/test', 'POST', setTestingConn)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-[#F3F1EC] disabled:opacity-45 cursor-pointer"
                >
                  {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />}
                  Bağlantıyı Test Et
                </button>
                <button
                  type="button"
                  data-testid="settings-save-btn"
                  disabled={!isAuthenticated || savingConfig}
                  onClick={() => void callAuthedConfig('/api/settings/config', 'PATCH', setSavingConfig)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Ayarları Kaydet
                </button>
              </div>

              {actionBanner && (
                <div data-testid="settings-action-banner" className={`p-3 rounded-xl border text-xs ${actionBanner.ok ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200' : 'bg-amber-500/10 border-amber-500/25 text-amber-200'}`}>
                  {actionBanner.text}
                </div>
              )}

              <div className="p-4 rounded-xl bg-[#0A0D12] border border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#F3F1EC]">Mac / PC Yerel `.env` Kurulum Şablonu</h4>
                    <p className="text-[11px] text-[var(--color-ink-muted)]">
                      Güvenlik nedeniyle API anahtarları tarayıcıdan alınmaz; proje klasöründeki <span className="font-mono text-[var(--color-ink-secondary)]">.env</span> dosyasına eklemeniz yeterlidir.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(envSnippet, 'env')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-[11px] text-[#F3F1EC] cursor-pointer shrink-0"
                  >
                    {copiedMode === 'env' ? <><Check className="w-3 h-3 text-emerald-400" />Kopyalandı</> : <><Copy className="w-3 h-3" />Şablonu Kopyala</>}
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-black/50 border border-white/[0.05] text-[11px] font-mono text-[var(--color-ink-secondary)] overflow-x-auto leading-relaxed">{envSnippet}</pre>
              </div>
            </div>
          )}

          {activeTab === 'bridge' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--color-accent)]/8 border border-[var(--color-accent)]/25 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F3F1EC]">
                  <Laptop className="w-4 h-4 text-[var(--color-accent)]" />Claude, ChatGPT ve Gemini Uygulamalarıyla API&apos;siz Çalış
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--color-ink-secondary)]">
                  API anahtarı veya ücretli API kredisi olmadan: aşağıdan görevi seçip hazır promptu kopyala, bilgisayarındaki <strong>Claude</strong>, <strong>ChatGPT</strong> veya <strong>Gemini</strong> uygulamasına yapıştır, gelen JSON yanıtını buraya yapıştırıp <strong>Projeye Uygula</strong> de.
                </p>
              </div>

              {!activeProject ? (
                <p className="text-xs text-[var(--color-ink-muted)]">Köprü aracını kullanmak için önce bir proje seçin.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">Kullandığın Masaüstü / Web Uygulaması</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {DESKTOP_APPS.map((appItem) => (
                          <button
                            key={appItem.id}
                            type="button"
                            onClick={() => setDesktopApp(appItem.id)}
                            className={`py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                              desktopApp === appItem.id
                                ? 'bg-[var(--color-accent)]/18 border-[var(--color-accent)]/50 text-[#F3F1EC]'
                                : 'bg-white/[0.02] border-white/[0.08] text-[var(--color-ink-secondary)] hover:text-[#F3F1EC]'
                            }`}
                          >
                            {appItem.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">Üretilecek Stüdyo Görevi</span>
                      <select
                        data-testid="bridge-task-select"
                        value={bridgeTask}
                        onChange={(e) => setBridgeTask(e.target.value as DesktopBridgeTaskId)}
                        className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-white/[0.1] text-xs text-[#F3F1EC]"
                      >
                        <option value="etsy_seo">Etsy SEO (140kr Başlık + 13 Etiket)</option>
                        <option value="hooks">3 Viral Kanca (TikTok &amp; Pinterest)</option>
                        <option value="director_revision">Yönetmen Revizyonu (Kanca / Sahneler)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {bridgeTask === 'hooks' && (
                      <label className="space-y-1">
                        <span className="text-[11px] text-[var(--color-ink-secondary)]">Ürün / Puzzle Kategorisi</span>
                        <select value={bridgePuzzleType} onChange={(e) => setBridgePuzzleType(e.target.value as PuzzleHookTypeId)} className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-white/[0.1] text-xs text-[#F3F1EC]">
                          {PUZZLE_HOOK_TYPES.map((opt) => <option key={opt.id} value={opt.id}>{opt.trLabel}</option>)}
                        </select>
                      </label>
                    )}
                    <label className={`space-y-1 ${bridgeTask === 'hooks' ? '' : 'sm:col-span-2'}`}>
                      <span className="text-[11px] text-[var(--color-ink-secondary)]">Özel İstek / Odak Notu (İsteğe bağlı)</span>
                      <input
                        type="text"
                        value={bridgeFocus}
                        onChange={(e) => setBridgeFocus(e.target.value)}
                        placeholder={bridgeTask === 'etsy_seo' ? 'Örn: Yılbaşı hediyesi ve el yapımı ahşap zanaat odağı' : bridgeTask === 'hooks' ? 'Örn: Hediye açılış anına odaklan' : 'Örn: İlk sahneyi daha hızlı ve merak uyandırıcı yap'}
                        className="w-full px-3 py-2 rounded-lg bg-[#0A0D12] border border-white/[0.1] text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)]"
                      />
                    </label>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#0A0D12] border border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F3F1EC]">1. Adım — {desktopAppLabel} Uygulamasına Yapıştırılacak Prompt</span>
                      <button
                        type="button"
                        data-testid="bridge-copy-prompt-btn"
                        onClick={() => void handleCopyText(generatedBridgePrompt, 'prompt')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        {copiedMode === 'prompt' ? <><Check className="w-3.5 h-3.5" />Kopyalandı</> : <><Copy className="w-3.5 h-3.5" />Promptu Kopyala</>}
                      </button>
                    </div>
                    <pre className="max-h-36 overflow-y-auto p-2.5 rounded-lg bg-black/50 border border-white/[0.05] text-[11px] font-mono text-[var(--color-ink-muted)] whitespace-pre-wrap break-words">{generatedBridgePrompt}</pre>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="bridge-reply-input" className="text-xs font-semibold text-[#F3F1EC]">2. Adım — Uygulamadan Gelen JSON Yanıtını Yapıştır</label>
                      <span className="text-[10px] font-mono text-[var(--color-ink-muted)]">Aktif proje: {activeProject.id}</span>
                    </div>
                    <textarea
                      id="bridge-reply-input"
                      data-testid="bridge-reply-textarea"
                      rows={5}
                      value={bridgeReply}
                      onChange={(e) => setBridgeReply(e.target.value)}
                      placeholder='Claude, ChatGPT veya Gemini yanıtını olduğu gibi buraya yapıştırın (```json ... ``` dahil olabilir)...'
                      className="w-full p-3 rounded-xl bg-[#0A0D12] border border-white/[0.1] text-xs font-mono text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60"
                    />
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        data-testid="bridge-apply-btn"
                        disabled={applyingBridge || !bridgeReply.trim()}
                        onClick={() => void handleApplyBridgeReply()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--color-accent)] hover:brightness-110 text-[#120F0C] text-xs font-semibold transition-all disabled:opacity-45 cursor-pointer"
                      >
                        {applyingBridge ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        Projeye Uygula
                      </button>
                    </div>
                  </div>

                  {bridgeFeedback && (
                    <div data-testid="bridge-feedback-banner" className={`p-3 rounded-xl border text-xs ${bridgeFeedback.ok ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200' : 'bg-red-500/10 border-red-500/25 text-red-200'}`}>
                      {bridgeFeedback.text}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'cli' && status && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white/[0.025] border border-white/[0.08] flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 max-w-xl">
                  <h3 className="text-xs font-semibold text-[#F3F1EC]">Mac / PC Yerel CLI Otomatik Köprüsü (API Ücreti Yok)</h3>
                  <p className="text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                    Claude, ChatGPT ve Gemini&apos;nin normal masaüstü pencere uygulamaları dış programlara doğrudan yerel API açmaz; ancak resmi <strong className="text-[var(--color-ink-secondary)]">Claude CLI, Gemini CLI ve Codex CLI</strong> araçları mevcut aboneliğinle terminalde oturum açar ve ParçaStrateji Mac&apos;inde çalışırken doğrudan bunları çağırabilir.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchStatus(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[#F3F1EC] cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />Yeniden Tara
                </button>
              </div>
              <div className="space-y-2.5">
                {LOCAL_CLI_GUIDES.map((guide) => {
                  const info = status.localCli[guide.id];
                  return (
                    <div key={guide.id} className="p-4 rounded-xl bg-[#0A0D12] border border-white/[0.08] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-[#F3F1EC]">{guide.name}</span>{' '}
                          <span className="text-[11px] text-[var(--color-ink-muted)]">· {guide.vendor}</span>
                        </div>
                        {info.installed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">Algılandı ({info.version})</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.05] text-[var(--color-ink-muted)] border border-white/[0.08]">Bu makinede kurulu değil</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--color-ink-secondary)]">{guide.loginHint}</p>
                      <code className="block px-3 py-2 rounded-lg bg-black/50 border border-white/[0.06] text-[11px] font-mono text-[var(--color-accent)]">{guide.installCmd}</code>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
