import { api } from "./client";

export const authApi = {
  login: (email, password) => api("/auth/login", { method: "POST", body: { email, password }, auth: false }),
  register: (payload) => api("/auth/register", { method: "POST", body: payload, auth: false }),
  me: () => api("/auth/me"),
};
