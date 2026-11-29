import { clamp, mean, std } from "../utils/num";

export const MODEL_VERSION = "mc-forecast-1.0";
export const MIN_HISTORY_DAYS = 42; // 28 days to fit + 14 days held out to measure accuracy
const HOLDOUT = 14;
const PERIOD = 7;

export interface ForecastPoint { yhat: number; lo: number; hi: number }
export interface ForecastResult {
  sufficient: boolean;
  note?: string;
  method: string;
  points: ForecastPoint[];
  /** 1 - WAPE on the last 14 held-out days. A back-test score, NOT a probability. */
  backtestAccuracy: number | null;
  residualStd: number;
}

type Fitter = (train: number[], horizon: number) => { yhat: number[]; fitted: number[] };

/** Weighted moving average of the last `window` days (newer days weigh more). Flat forecast. */
const wma: Fitter = (train, horizon) => {
  const window = Math.min(14, train.length);
  const level = (s: number[], end: number) => {
    let num = 0, den = 0;
    for (let i = 0; i < window; i++) { const w = window - i; num += s[end - i] * w; den += w; }
    return num / den;
  };
  const fitted = train.map((_, i) => (i >= window ? level(train, i - 1) : train[i]));
  return { yhat: Array(horizon).fill(level(train, train.length - 1)), fitted };
};

/** Additive Holt-Winters with weekly seasonality, parameters picked by a small grid search on one-step error. */
const holtWinters: Fitter = (train, horizon) => {
  const run = (a: number, b: number, g: number) => {
    const m = PERIOD;
    const season: number[] = [];
    const first = mean(train.slice(0, m));
    for (let i = 0; i < m; i++) season.push(train[i] - first);
    let level = first;
    let trend = (mean(train.slice(m, 2 * m)) - mean(train.slice(0, m))) / m;
    const fitted: number[] = [];
    let sse = 0;
    for (let t = 0; t < train.length; t++) {
      const pred = t < m ? train[t] : level + trend + season[t % m];
      fitted.push(pred);
      if (t >= m) {
        sse += (train[t] - pred) ** 2;
        const prevLevel = level;
        level = a * (train[t] - season[t % m]) + (1 - a) * (level + trend);
        trend = b * (level - prevLevel) + (1 - b) * trend;
        season[t % m] = g * (train[t] - level) + (1 - g) * season[t % m];
      }
    }
    return { sse, level, trend, season, fitted };
  };
  let best = run(0.2, 0.01, 0.2);
  for (const a of [0.1, 0.3, 0.5]) for (const b of [0.01, 0.1]) for (const g of [0.1, 0.3]) {
    const r = run(a, b, g);
    if (r.sse < best.sse) best = r;
  }
  const yhat = Array.from({ length: horizon }, (_, h) => {
    // damp the trend so long horizons do not explode
    const damp = Array.from({ length: h + 1 }, (_, k) => 0.9 ** (k + 1)).reduce((s, x) => s + x, 0);
    return Math.max(0, best.level + damp * best.trend + best.season[(train.length + h) % PERIOD]);
  });
  return { yhat, fitted: best.fitted };
};

const wape = (actual: number[], pred: number[]) => {
  const total = actual.reduce((s, x) => s + x, 0);
  return total === 0 ? 1 : actual.reduce((s, a, i) => s + Math.abs(a - pred[i]), 0) / total;
};

/** series: daily consumption, oldest first, zeros included for days with no issues. */
export function forecastDemand(series: number[], horizon: number): ForecastResult {
  const empty = (note: string): ForecastResult => ({ sufficient: false, note, method: "none", points: [], backtestAccuracy: null, residualStd: 0 });
  if (series.length < MIN_HISTORY_DAYS) {
    return empty(`Not enough history: ${series.length} days of consumption found, at least ${MIN_HISTORY_DAYS} are needed for a reliable forecast.`);
  }
  if (mean(series) < 0.5) return empty("Consumption is too low and sporadic to forecast reliably.");

  const train = series.slice(0, -HOLDOUT);
  const test = series.slice(-HOLDOUT);
  const candidates: { name: string; fit: Fitter }[] = [{ name: "weighted-moving-average", fit: wma }];
  if (train.length >= 56) candidates.push({ name: "holt-winters-weekly", fit: holtWinters });

  let chosen = candidates[0];
  let bestErr = Infinity;
  let accuracy = 0;
  for (const c of candidates) {
    const err = wape(test, c.fit(train, HOLDOUT).yhat);
    if (err < bestErr) { bestErr = err; chosen = c; accuracy = clamp(1 - err, 0, 1); }
  }
  // Refit on the full history for the real forecast.
  const full = chosen.fit(series, horizon);
  const residuals = series.map((v, i) => v - full.fitted[i]).slice(-56);
  const sigma = std(residuals);
  const points = full.yhat.map((y, h) => {
    const s = sigma * Math.sqrt(1 + 0.1 * h);
    return { yhat: y, lo: Math.max(0, y - 1.96 * s), hi: y + 1.96 * s };
  });
  return { sufficient: true, method: chosen.name, points, backtestAccuracy: accuracy, residualStd: sigma };
}
