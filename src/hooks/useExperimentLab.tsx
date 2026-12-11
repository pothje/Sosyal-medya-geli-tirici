import { useCallback, useEffect, useState } from 'react';
import type { StudioProject } from '../utils/studioEngine';
import type { ColabStudioAsset } from '../utils/colabStudio';
import type { WorkflowStageId } from '../utils/studioWorkflowEngine';
import {
  addStudioFinding,
  applyPlaybookToProject,
  createInitialExperimentLabState,
  extractPlaybookFromProject,
  promoteAbExperimentWinner,
  sanitizeExperimentLabState,
  toggleFindingPruneStatus,
  type AbExperimentRecord,
  type AbVariantSpec,
  type ExperimentLabState,
  type ProvenPlaybook,
  type StudioFinding,
  type StudioFindingKind,
} from '../utils/experimentLabEngine';

const LAB_LOCAL_STORAGE_KEY = 'parca_experiment_lab_state_v1';

function loadLocalLabState(): ExperimentLabState {
  if (typeof window === 'undefined') return createInitialExperimentLabState();
  try {
    const raw = window.localStorage.getItem(LAB_LOCAL_STORAGE_KEY);
    if (!raw) return createInitialExperimentLabState();
    return sanitizeExperimentLabState(JSON.parse(raw));
  } catch {
    return createInitialExperimentLabState();
  }
}

export function useExperimentLab() {
  const [labState, setLabState] = useState<ExperimentLabState>(() => loadLocalLabState());
  const [runningAb, setRunningAb] = useState(false);
  const [abError, setAbError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Hydrate from server store on mount
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch('/api/experiment-lab');
        if (!res.ok) return;
        const data = (await res.json()) as { lab?: unknown };
        if (!cancelled && data.lab) {
          const clean = sanitizeExperimentLabState(data.lab);
          setLabState(clean);
          try {
            window.localStorage.setItem(LAB_LOCAL_STORAGE_KEY, JSON.stringify(clean));
          } catch {
            // ignore storage quota
          }
        }
      } catch {
        // local state remains valid
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistLabState = useCallback((next: ExperimentLabState) => {
    setLabState(next);
    try {
      window.localStorage.setItem(LAB_LOCAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
    void fetch('/api/experiment-lab/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lab: next }),
    }).catch(() => {
      // offline/local fallback already persisted
    });
  }, []);

  const runAbExperiment = useCallback(
    async (params: {
      project: StudioProject;
      stage: WorkflowStageId;
      focusLabel: string;
      variantA: AbVariantSpec;
      variantB: AbVariantSpec;
    }): Promise<AbExperimentRecord | null> => {
      setRunningAb(true);
      setAbError(null);
      try {
        const res = await fetch('/api/experiment-lab/run-ab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: params.project.id,
            stage: params.stage,
            focusLabel: params.focusLabel,
            variantA: params.variantA,
            variantB: params.variantB,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          experiment?: AbExperimentRecord;
          lab?: unknown;
          error?: string;
        };
        if (!res.ok || !data.experiment) {
          setAbError(data.error || 'A/B deneyi şu an tamamlanamadı. Lütfen tekrar deneyin.');
          return null;
        }
        if (data.lab) {
          const clean = sanitizeExperimentLabState(data.lab);
          setLabState(clean);
          try {
            window.localStorage.setItem(LAB_LOCAL_STORAGE_KEY, JSON.stringify(clean));
          } catch {
            // ignore
          }
        } else {
          persistLabState({
            ...labState,
            experiments: [data.experiment, ...labState.experiments].slice(0, 24),
            updatedAt: new Date().toISOString(),
          });
        }
        showNotice(`A/B deneyi tamamlandı · Önerilen kazanan: Varyasyon ${data.experiment.recommendedWinner}`);
        return data.experiment;
      } catch {
        setAbError('A/B deney sunucusuna ulaşılamadı. Bağlantınızı kontrol edin.');
        return null;
      } finally {
        setRunningAb(false);
      }
    },
    [labState, persistLabState, showNotice]
  );

  const promoteWinner = useCallback(
    (params: {
      experimentId: string;
      winner: 'A' | 'B';
      kind: StudioFindingKind;
      customTitle?: string;
      customContent?: string;
    }): StudioFinding | null => {
      const { nextState, promotedFinding } = promoteAbExperimentWinner(labState, params);
      if (!promotedFinding) return null;
      persistLabState(nextState);
      showNotice(`Kazanan kaydedildi: ${promotedFinding.title}`);
      return promotedFinding;
    },
    [labState, persistLabState, showNotice]
  );

  const createFinding = useCallback(
    (input: {
      kind: StudioFindingKind;
      stage: WorkflowStageId;
      title: string;
      content: string;
      themeContext?: string;
    }): StudioFinding => {
      const { nextState, finding } = addStudioFinding(labState, {
        ...input,
        origin: 'manual',
      });
      persistLabState(nextState);
      showNotice(`Yeni bulgu eklendi: ${finding.title}`);
      return finding;
    },
    [labState, persistLabState, showNotice]
  );

  const togglePruneFinding = useCallback(
    (findingId: string, reason?: string) => {
      const target = labState.findings.find((f) => f.id === findingId);
      const next = toggleFindingPruneStatus(labState, findingId, reason);
      persistLabState(next);
      if (target) {
        showNotice(
          target.status === 'active'
            ? `"${target.title}" budandı (arşive alındı).`
            : `"${target.title}" tekrar aktif edildi.`
        );
      }
    },
    [labState, persistLabState, showNotice]
  );

  const saveProjectAsPlaybook = useCallback(
    (params: {
      project: StudioProject;
      colabAssets: ColabStudioAsset[];
      blendedRoas: number | null;
      customName?: string;
    }): ProvenPlaybook => {
      const extracted = extractPlaybookFromProject({
        ...params,
        activeFindings: labState.findings,
      });
      const next: ExperimentLabState = {
        ...labState,
        playbooks: [extracted, ...labState.playbooks.filter((p) => p.id !== extracted.id)],
        activePlaybookByProject: {
          ...labState.activePlaybookByProject,
          [params.project.id]: extracted.id,
        },
        updatedAt: new Date().toISOString(),
      };
      persistLabState(next);
      showNotice(`Kanıtlanmış reçete kaydedildi: ${extracted.name}`);
      return extracted;
    },
    [labState, persistLabState, showNotice]
  );

  const applyPlaybook = useCallback(
    (projectId: string, playbookId: string) => {
      const pb = labState.playbooks.find((p) => p.id === playbookId);
      if (!pb) return;
      const { nextState, addedFindingsCount } = applyPlaybookToProject(
        labState,
        projectId,
        playbookId
      );
      persistLabState(nextState);
      showNotice(
        addedFindingsCount > 0
          ? `"${pb.name}" uygulandı (${addedFindingsCount} yeni aşama bulgusu eklendi).`
          : `"${pb.name}" aktif reçete olarak seçildi.`
      );
    },
    [labState, persistLabState, showNotice]
  );

  return {
    labState,
    runningAb,
    abError,
    notice,
    runAbExperiment,
    promoteWinner,
    createFinding,
    togglePruneFinding,
    saveProjectAsPlaybook,
    applyPlaybook,
  };
}
