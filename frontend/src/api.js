const API_BASE = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

function extractErrorMessage(data, fallback) {
  if (typeof data?.detail === "string") {
    return data.detail;
  }
  if (Array.isArray(data?.detail) && data.detail.length > 0) {
    return data.detail
      .map((item) => {
        const msg = item?.msg || "Invalid input";
        return msg.replace(/^Value error,\s*/i, "");
      })
      .join("; ");
  }
  return fallback;
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Cannot reach backend server (${API_BASE}). Make sure FastAPI is running.`
    );
  }

  const rawText = await res.text();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = new Error(
      extractErrorMessage(data, `Request failed (${res.status}).`)
    );
    err.status = res.status;
    throw err;
  }

  return data;
}

export const api = {
  // Page 0: Auth
  sendOtp: (payload) =>
    request("/send-otp", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  verifyOtp: (payload) =>
    request("/verify-otp", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  setPassword: (payload) =>
    request("/set-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (payload) =>
    request("/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getProfile: (userId) => request(`/users/${userId}`),

  // Page 1: Home & Groups
  getHome: (userId, search = "") => {
    const trimmed = search.trim();
    const qs = trimmed ? `?search=${encodeURIComponent(trimmed)}` : "";
    return request(`/home/${userId}${qs}`);
  },

  createGroup: (payload) =>
    request("/groups", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  previewJoin: (inviteCode, userId) =>
    request(
      `/groups/join/preview?invite_code=${encodeURIComponent(
        inviteCode
      )}&user_id=${userId}`
    ),

  joinGroup: (payload) =>
    request("/groups/join", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  toggleImportant: (groupId, userId, isImportant) =>
    request(`/groups/${groupId}/important`, {
      method: "PATCH",
      body: JSON.stringify({ user_id: userId, is_important: isImportant }),
    }),
};