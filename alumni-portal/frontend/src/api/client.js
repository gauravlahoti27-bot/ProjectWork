// One place that talks to the backend. Every other api/*.js file uses `api()`.
//
//   React component -> api/jobs.js -> api() -> fetch -> FastAPI -> ... -> JSON back
//
// The JWT lives in localStorage so a refresh keeps you logged in.
// (Trade-off: any XSS bug could read it. For a production app consider an httpOnly cookie instead.)

const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "alumni_nexus_token";

export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(token) { try { localStorage.setItem(TOKEN_KEY, token); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } },
};

export class ApiError extends Error {
  constructor(status, message, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields; // { fieldName: "message" } for validation errors (HTTP 422)
  }
}

function readError(status, data) {
  const detail = data?.detail;
  if (typeof detail === "string") return new ApiError(status, detail);
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{ loc: ["body", "email"], msg: "..." }, ...]
    const fields = {};
    for (const item of detail) {
      const field = item.loc?.[item.loc.length - 1];
      const msg = String(item.msg || "Invalid value").replace(/^Value error, /, "");
      if (field && !(field in fields)) fields[field] = msg;
    }
    const first = Object.entries(fields)[0];
    return new ApiError(status, first ? `${prettify(first[0])}: ${first[1]}` : "Please check the form and try again.", fields);
  }
  return new ApiError(status, "Something went wrong. Please try again.");
}

const prettify = (key) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export async function api(path, { method = "GET", body, params, auth = true, signal } = {}) {
  const url = new URL(`${BASE}/api${path}`, window.location.origin);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== "" && value !== false) url.searchParams.set(key, value);
  }

  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = tokenStore.get();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url, { method, headers, signal, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(0, "Can't reach the server. Check your connection, or that the backend is running.");
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    if (res.status === 401 && auth) {
      tokenStore.clear();
      window.dispatchEvent(new Event("auth:expired"));
    }
    throw readError(res.status, data);
  }
  return data;
}
