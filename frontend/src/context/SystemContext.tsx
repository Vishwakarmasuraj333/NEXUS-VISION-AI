import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AppSettings, ModelMeta, PublicHealth } from '../types';

interface SystemContextValue {
  health: PublicHealth | null;
  modelMeta: ModelMeta | null;
  settings: AppSettings | null;
  connected: boolean;
  loading: boolean;
  refreshHealth: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const SystemContext = createContext<SystemContextValue | null>(null);

export const SystemProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [health, setHealth] = useState<PublicHealth | null>(null);
  const [modelMeta, setModelMeta] = useState<ModelMeta | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.getPublicHealth();
      setHealth(h);
      setConnected(true);
    } catch {
      setConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshClasses = useCallback(async () => {
    try {
      const m = await api.getModelClasses();
      setModelMeta(m);
    } catch {
      // ignore if offline
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await api.getPreferences();
      setSettings(s);
    } catch {
      // unauthenticated or offline
    }
  }, []);

  useEffect(() => {
    refreshHealth();
    refreshClasses();
    refreshSettings();
    const id = window.setInterval(refreshHealth, 10000);
    return () => window.clearInterval(id);
  }, [refreshHealth, refreshClasses, refreshSettings]);

  return (
    <SystemContext.Provider
      value={{ health, modelMeta, settings, connected, loading, refreshHealth, refreshSettings }}
    >
      {children}
    </SystemContext.Provider>
  );
};

export function useSystem() {
  const ctx = useContext(SystemContext);
  if (!ctx) throw new Error('useSystem must be used inside SystemProvider');
  return ctx;
}
