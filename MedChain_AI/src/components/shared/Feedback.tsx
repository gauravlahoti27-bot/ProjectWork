import React from "react";

/** Loading / error / empty blocks that reuse the app's existing card styling. */
export const LoadingBlock: React.FC<{ label?: string }> = ({ label = "Loading…" }) => (
  <div role="status" className="flex items-center justify-center gap-2 p-10 text-[#44474e] text-sm">
    <span className="material-symbols-outlined text-[20px] animate-spin text-[#006e6e]">sync</span>
    <span>{label}</span>
  </div>
);

export const ErrorBlock: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="m-4 p-4 bg-[#ffdad6] text-[#93000a] rounded-xl border border-[#ba1a1a]/30 flex items-center justify-between gap-3 text-sm">
    <div className="flex items-center gap-2">
      <span className="material-symbols-outlined text-[20px]">error</span>
      <span>{message}</span>
    </div>
    {onRetry && <button onClick={onRetry} className="font-bold underline text-xs">Retry</button>}
  </div>
);

export const EmptyBlock: React.FC<{ icon?: string; title: string; hint?: string; action?: React.ReactNode }> = ({ icon = "inbox", title, hint, action }) => (
  <div className="flex flex-col items-center justify-center text-center p-10 text-[#44474e] gap-1.5">
    <span className="material-symbols-outlined text-[34px] text-[#74777f]">{icon}</span>
    <p className="font-semibold text-[#191c1e] text-sm">{title}</p>
    {hint && <p className="text-xs text-[#74777f] max-w-md">{hint}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);
