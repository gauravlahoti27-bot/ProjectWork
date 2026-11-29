import { RotateCcw, SearchX, TriangleAlert } from "lucide-react";

export function EmptyState({ icon: Icon = SearchX, title, children, actions }) {
  return (
    <div className="state">
      <Icon aria-hidden />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="state" role="alert">
      <TriangleAlert aria-hidden />
      <h3>That didn't load</h3>
      <p>{error?.message || "Something went wrong."}</p>
      <div className="actions">
        {onRetry && <button className="btn btn-secondary" onClick={onRetry}><RotateCcw />Try again</button>}
      </div>
    </div>
  );
}

export const Skeleton = ({ h = 16, w = "100%", style }) => <div className="skeleton" style={{ height: h, width: w, ...style }} />;

export function CardSkeletons({ count = 6, height = 190 }) {
  return Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" style={{ height, borderRadius: 14 }} aria-hidden />);
}

export const Splash = () => <div className="splash"><span className="spinner" style={{ width: 28, height: 28 }} aria-label="Loading" /></div>;
