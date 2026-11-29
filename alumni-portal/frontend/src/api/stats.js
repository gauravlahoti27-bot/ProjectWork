import { api } from "./client";

export const statsApi = { get: () => api("/stats", { auth: false }) };
