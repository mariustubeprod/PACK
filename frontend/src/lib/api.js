import axios from "axios";

// In production/preview we use REACT_APP_BACKEND_URL (ingress routes /api -> backend).
// On the Raspberry Pi (no env var set) we fall back to the local host on port 8000.
const BACKEND_HOST =
  process.env.REACT_APP_BACKEND_URL || `http://${window.location.hostname}:8000`;

export const TOKEN_KEY = "paramdb_token";

const api = axios.create({
  baseURL: `${BACKEND_HOST}/api`,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export function formatApiErrorDetail(detail) {
  if (detail == null) return "Something went wrong. Please try again.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail
      .map((e) => (e && typeof e.msg === "string" ? e.msg : JSON.stringify(e)))
      .filter(Boolean)
      .join(" ");
  if (detail && typeof detail.msg === "string") return detail.msg;
  return String(detail);
}

export default api;