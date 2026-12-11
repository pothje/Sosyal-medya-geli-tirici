import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CARD_SORT_PREFERENCES,
  applyCardSortPreset,
  clampCardWeight,
  hasCustomSortPreferences,
  loadCardSortPreferences,
  saveCardSortPreferences,
  type CardHierarchyTier,
  type CardSortPreferences,
  type CardSortPresetId,
  type StudioCardCategory,
} from '../utils/cardHierarchy';

interface CardSortPreferencesContextValue {
  prefs: CardSortPreferences;
  isCustom: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  selectPreset: (presetId: Exclude<CardSortPresetId, 'custom'>) => void;
  setTierWeight: (tier: CardHierarchyTier, weight: number) => void;
  setCategoryWeight: (category: StudioCardCategory, weight: number) => void;
  setCardImportance: (cardId: string, importance: number) => void;
  toggleCardBoost: (cardId: string) => boolean;
  clearCardImportance: (cardId: string) => void;
  resetPreferences: () => void;
}

const CardSortPreferencesContext = createContext<CardSortPreferencesContextValue | null>(null);

export const CardSortPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [prefs, setPrefs] = useState<CardSortPreferences>(() => loadCardSortPreferences());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    saveCardSortPreferences(prefs);
  }, [prefs]);

  const selectPreset = useCallback((presetId: Exclude<CardSortPresetId, 'custom'>) => {
    setPrefs((prev) => applyCardSortPreset(presetId, prev.importanceOverrides));
  }, []);

  const setTierWeight = useCallback((tier: CardHierarchyTier, weight: number) => {
    const next = clampCardWeight(weight, 50);
    setPrefs((prev) => ({
      ...prev,
      presetId: 'custom',
      tierWeights: { ...prev.tierWeights, [tier]: next },
    }));
  }, []);

  const setCategoryWeight = useCallback((category: StudioCardCategory, weight: number) => {
    const next = clampCardWeight(weight, 50);
    setPrefs((prev) => ({
      ...prev,
      presetId: 'custom',
      categoryWeights: { ...prev.categoryWeights, [category]: next },
    }));
  }, []);

  const setCardImportance = useCallback((cardId: string, importance: number) => {
    const next = clampCardWeight(importance, 50);
    setPrefs((prev) => ({
      ...prev,
      importanceOverrides: { ...prev.importanceOverrides, [cardId]: next },
    }));
  }, []);

  const toggleCardBoost = useCallback((cardId: string): boolean => {
    let boosted = false;
    setPrefs((prev) => {
      const current = prev.importanceOverrides[cardId];
      const nextOverrides = { ...prev.importanceOverrides };
      if (current !== undefined && current >= 95) {
        delete nextOverrides[cardId];
        boosted = false;
      } else {
        nextOverrides[cardId] = 100;
        boosted = true;
      }
      return {
        ...prev,
        importanceOverrides: nextOverrides,
      };
    });
    return boosted;
  }, []);

  const clearCardImportance = useCallback((cardId: string) => {
    setPrefs((prev) => {
      if (!(cardId in prev.importanceOverrides)) return prev;
      const nextOverrides = { ...prev.importanceOverrides };
      delete nextOverrides[cardId];
      return {
        ...prev,
        importanceOverrides: nextOverrides,
      };
    });
  }, []);

  const resetPreferences = useCallback(() => {
    setPrefs({
      presetId: 'balanced',
      tierWeights: { ...DEFAULT_CARD_SORT_PREFERENCES.tierWeights },
      categoryWeights: { ...DEFAULT_CARD_SORT_PREFERENCES.categoryWeights },
      importanceOverrides: {},
    });
  }, []);

  const toggleDrawer = useCallback(() => {
    setDrawerOpen((v) => !v);
  }, []);

  const isCustom = useMemo(() => hasCustomSortPreferences(prefs), [prefs]);

  const value = useMemo<CardSortPreferencesContextValue>(
    () => ({
      prefs,
      isCustom,
      drawerOpen,
      setDrawerOpen,
      toggleDrawer,
      selectPreset,
      setTierWeight,
      setCategoryWeight,
      setCardImportance,
      toggleCardBoost,
      clearCardImportance,
      resetPreferences,
    }),
    [
      prefs,
      isCustom,
      drawerOpen,
      toggleDrawer,
      selectPreset,
      setTierWeight,
      setCategoryWeight,
      setCardImportance,
      toggleCardBoost,
      clearCardImportance,
      resetPreferences,
    ]
  );

  return (
    <CardSortPreferencesContext.Provider value={value}>
      {children}
    </CardSortPreferencesContext.Provider>
  );
};

export function useCardSortPreferences(): CardSortPreferencesContextValue {
  const ctx = useContext(CardSortPreferencesContext);
  if (!ctx) {
    throw new Error('useCardSortPreferences must be used inside CardSortPreferencesProvider');
  }
  return ctx;
}
