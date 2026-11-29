import { api } from "./client";

export const alumniApi = {
  list: (params, signal) => api("/alumni", { params, signal }),
  filters: () => api("/alumni/filters"),
  get: (id) => api(`/alumni/${id}`),
  me: () => api("/alumni/me"),
  updateMe: (body) => api("/alumni/me", { method: "PUT", body }),
};
