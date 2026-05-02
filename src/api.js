import axios from "axios";

/**
 * Axios instance pointed at the inventory-catalog-service backend.
 *
 * The base URL must come from a Vite env var prefixed with VITE_,
 * otherwise it will be `undefined` in the browser and axios will
 * silently fall back to relative paths (i.e. http://localhost:5173/...).
 */
const baseURL = import.meta.env.VITE_API_BASE_URL;

if (!baseURL) {
  console.warn(
    "VITE_API_BASE_URL is not set. " +
      "Create a .env file with `VITE_API_BASE_URL=https://your-backend...` " +
      "and restart the dev server.",
  );
}

const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
  // Render free tier cold starts can take ~30s; give the first request
  // some breathing room before treating it as a failure.
  timeout: 60000,
});

/**
 * NestJS ValidationPipe returns errors like:
 *   { statusCode: 400, message: ["field must be a string", ...], error: "Bad Request" }
 *
 * NotFoundException returns:
 *   { statusCode: 404, message: "Property not found: PROP-001" }
 *
 * This helper turns either shape into a single human-readable string we can
 * show in a Snackbar.
 */
export function extractErrorMessage(err) {
  if (!err?.response) return err?.message || "Network error";
  const data = err.response.data;
  if (!data) return `HTTP ${err.response.status}`;
  if (Array.isArray(data.message)) return data.message.join(", ");
  return data.message || data.error || `HTTP ${err.response.status}`;
}

export default api;
