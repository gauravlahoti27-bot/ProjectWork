import React, { useEffect } from "react";

interface ModalShellProps {
  title: string;
  subtitle?: React.ReactNode;
  icon: string;
  onClose: () => void;
  footer?: React.ReactNode;
  maxWidth?: string;
  children: React.ReactNode;
  id?: string;
}

/** Shared frame that reproduces the existing modal look: navy header, light footer, rounded card. */
export const ModalShell: React.FC<ModalShellProps> = ({ title, subtitle, icon, onClose, footer, maxWidth = "max-w-xl", children, id }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div id={id} role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 bg-[#000a1e]/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-150">
      <div className={`bg-white rounded-2xl border border-[#c4c6cf] shadow-2xl ${maxWidth} w-full overflow-hidden flex flex-col max-h-[92vh]`}>
        <div className="p-5 bg-[#000a1e] text-white flex items-start justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[#93f2f2] text-[22px]">{icon}</span>
              <h2 className="font-serif-title font-bold text-[18px]">{title}</h2>
            </div>
            {subtitle && <p className="text-xs text-slate-300 mt-1">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10">
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="p-6 space-y-4 text-xs overflow-y-auto">{children}</div>
        {footer && <div className="p-4 bg-[#f2f4f7] border-t border-[#c4c6cf] flex items-center justify-between gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  );
};

export const fieldCls = "w-full px-3 py-2 text-xs bg-[#f7f9fc] border border-[#c4c6cf] rounded-lg font-medium text-[#191c1e] focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20";
export const primaryBtn = "flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 disabled:opacity-50";
export const ghostBtn = "px-4 py-2 text-xs font-semibold text-[#44474e] hover:text-[#191c1e]";
export const Row: React.FC<{ label: string; children: React.ReactNode; last?: boolean }> = ({ label, children, last }) => (
  <div className={`flex justify-between items-center gap-3 ${last ? "" : "pb-2 border-b border-[#eceef1]"}`}>
    <span className="text-[#74777f]">{label}</span>
    <span className="font-bold text-[#000a1e] text-right">{children}</span>
  </div>
);
export const Spin: React.FC = () => <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>;
