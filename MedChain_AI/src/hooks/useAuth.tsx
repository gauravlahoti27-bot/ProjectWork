import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, AUTH_EXPIRED_EVENT, setCsrfToken } from "../services/api";
import type { Me, SessionUser } from "../types";

interface AuthValue {
  user: SessionUser | null;
  loading: boolean;
  currency: { code: string; locale: string };
  aiAvailable: boolean;
  facilityId: string; // "" = all facilities the user may access
  setFacilityId: (id: string) => void;
  can: (cap: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

/** Mirrors server/services/permissions.ts so the UI hides actions the server would refuse (the server remains the authority). */
const CAPS: Record<string, string[]> = {
  SYSTEM_ADMIN: ["*"],
  HOSPITAL_ADMIN: ["*"],
  INVENTORY_MANAGER: ["inventory", "procurement:create", "procurement:receive", "procurement:read", "analytics", "anomaly", "suppliers:write", "suppliers:read", "reports", "copilot", "alerts"],
  PHARMACIST: ["inventory:read", "inventory:write", "procurement:read", "suppliers:read", "reports", "copilot", "alerts"],
  VENDOR: ["procurement:read", "suppliers:read"],
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [facilityId, setFacilityId] = useState("");

  const apply = useCallback((m: Me | null) => { setMe(m); setCsrfToken(m?.csrfToken ?? ""); }, []);

  useEffect(() => {
    api.get<Me>("/auth/me").then(apply).catch(() => apply(null)).finally(() => setLoading(false));
    const expired = () => apply(null);
    window.addEventListener(AUTH_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, expired);
  }, [apply]);

  const value = useMemo<AuthValue>(() => ({
    user: me?.user ?? null,
    loading,
    currency: me?.config.currency ?? { code: "INR", locale: "en-IN" },
    aiAvailable: me?.config.aiAvailable ?? false,
    facilityId,
    setFacilityId,
    can: (cap) => {
      const list = CAPS[me?.user.role ?? ""] ?? [];
      return list.includes("*") || list.includes(cap) || list.some((c) => !c.includes(":") && cap.startsWith(`${c}:`));
    },
    login: async (email, password) => { apply(await api.post<Me>("/auth/login", { email, password })); setFacilityId(""); },
    logout: async () => { try { await api.post("/auth/logout"); } catch (e) { if (!(e instanceof ApiError)) throw e; } apply(null); },
  }), [me, loading, facilityId, apply]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useAuth = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
};
