import { api } from "./client";

export const eventsApi = {
  list: (params, signal) => api("/events", { params, signal }),
  create: (body) => api("/events", { method: "POST", body }),
  update: (id, body) => api(`/events/${id}`, { method: "PUT", body }),
  remove: (id) => api(`/events/${id}`, { method: "DELETE" }),
  register: (id) => api(`/events/${id}/register`, { method: "POST" }),
  cancel: (id) => api(`/events/${id}/register`, { method: "DELETE" }),
  attendees: (id) => api(`/events/${id}/attendees`),
};
