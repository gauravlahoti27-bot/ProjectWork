import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "../api/auth";
import { tokenStore } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(tokenStore.get())); // only wait if we have a token to check

  // On first load: if a token is saved, ask the server who it belongs to.
  useEffect(() => {
    if (!tokenStore.get()) return;
    authApi.me().then(setUser).catch(() => {}).finally(() => setLoading(false));
  }, []);

  // The API client fires this when any request comes back 401 (expired / invalid token).
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, []);

  const finish = useCallback((res) => {
    tokenStore.set(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    login: async (email, password) => finish(await authApi.login(email, password)),
    register: async (payload) => finish(await authApi.register(payload)),
    logout: () => { tokenStore.clear(); setUser(null); },
    refresh: async () => setUser(await authApi.me()),
    canPost: user?.role === "alumni" || user?.role === "admin",
  }), [user, loading, finish]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
};
