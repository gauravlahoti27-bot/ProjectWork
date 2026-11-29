import { api } from "./client";

export const jobsApi = {
  list: (params, signal) => api("/jobs", { params, signal }),
  create: (body) => api("/jobs", { method: "POST", body }),
  update: (id, body) => api(`/jobs/${id}`, { method: "PUT", body }),
  remove: (id) => api(`/jobs/${id}`, { method: "DELETE" }),
};
