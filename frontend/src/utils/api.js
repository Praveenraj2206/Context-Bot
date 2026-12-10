import axios from "axios";

// Backend URL. Override with VITE_API_URL in frontend/.env.
// `npm run dev` talks to the local Flask server; production builds fall back
// to the deployed Render backend used by V1.
const DEFAULT_API_URL = import.meta.env.DEV
  ? "http://localhost:5000/api"
  : "https://context-bot-g9ph.onrender.com/api";

export const API_BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_API_URL).replace(/\/$/, "");

const api = axios.create({ baseURL: API_BASE_URL });

export const getToken = () => localStorage.getItem("token");

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// An expired/invalid token used to fail silently in V1. Now the user is sent
// back to the login page with a clear message.
export function handleUnauthorized() {
  localStorage.removeItem("token");
  localStorage.removeItem("username");
  if (!window.location.pathname.startsWith("/login")) {
    sessionStorage.setItem("authMessage", "Your session expired. Please log in again.");
    window.location.assign("/login");
  }
}

api.interceptors.response.use(
  (res) => res,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || "";
    if (status === 401 && !url.includes("/auth/")) handleUnauthorized();
    return Promise.reject(error);
  }
);

export function errorMessage(err, fallback = "Something went wrong. Please try again.") {
  if (!err) return fallback;
  if (err.response?.data?.error) return err.response.data.error;
  if (err.message === "Network Error") return "Can't reach the server. Check your connection.";
  return err.message || fallback;
}

export default api;
