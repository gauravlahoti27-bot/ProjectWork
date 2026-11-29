import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";

/** Sign-in screen, styled with the same navy / teal palette and serif titles as the rest of the app. */
export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await login(email.trim(), password); } catch (err) { setError(err instanceof Error ? err.message : "Sign-in failed"); } finally { setBusy(false); }
  };

  return (
    <div id="login-view" className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-white border border-[#c4c6cf] rounded-xl shadow-sm overflow-hidden">
        <div className="bg-[#000a1e] text-white p-5 flex items-center gap-3">
          <div className="w-10 h-10 rounded bg-white flex items-center justify-center shadow-sm">
            <span className="material-symbols-outlined text-[#000a1e] text-[24px]">clinical_notes</span>
          </div>
          <div>
            <div className="font-serif-title font-bold text-[18px] leading-tight">MedChain AI</div>
            <div className="text-[10px] uppercase tracking-wider text-slate-300">Intelligent Inventory</div>
          </div>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4" noValidate>
          <h1 className="font-serif-title font-bold text-[20px] text-[#000a1e]">Sign in</h1>
          {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg text-xs font-medium">{error}</div>}
          <div>
            <label htmlFor="login-email" className="text-xs font-semibold text-[#44474e] block mb-1.5">Email</label>
            <input id="login-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#f7f9fc] border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20" />
          </div>
          <div>
            <label htmlFor="login-password" className="text-xs font-semibold text-[#44474e] block mb-1.5">Password</label>
            <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#f7f9fc] border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20" />
          </div>
          <button type="submit" disabled={busy || !email || !password}
            className="w-full bg-[#000a1e] hover:bg-[#002147] disabled:opacity-60 text-white py-2.5 rounded-lg text-sm font-bold transition-all shadow-sm flex items-center justify-center gap-2">
            {busy && <span className="material-symbols-outlined text-[18px] animate-spin">sync</span>}
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="text-[11px] text-[#74777f] leading-snug">Inventory and supply-chain tool. It is not a clinical decision-support system.</p>
        </form>
      </div>
    </div>
  );
};
