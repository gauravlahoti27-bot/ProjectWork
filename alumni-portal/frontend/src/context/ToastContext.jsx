import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CheckCircle2, TriangleAlert, X } from "lucide-react";

const ToastContext = createContext(null);
let nextId = 1;

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const dismiss = useCallback((id) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback((kind, message) => {
    const id = nextId++;
    setItems((list) => [...list.slice(-2), { id, kind, message }]);
    setTimeout(() => dismiss(id), kind === "err" ? 6500 : 3800);
  }, [dismiss]);

  const api = useMemo(() => ({ success: (m) => push("ok", m), error: (m) => push("err", m) }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === "ok" ? <CheckCircle2 aria-hidden /> : <TriangleAlert aria-hidden />}
            <span>{t.message}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={16} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
