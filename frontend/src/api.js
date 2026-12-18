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

  // Page 4: Profile
  getProfile: (userId) => request(`/users/${userId}`),

  updateProfile: (userId, payload) =>
    request(`/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteProfile: (userId) =>
    request(`/users/${userId}`, {
      method: "DELETE",
    }),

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

  // Page 2 & 3: Group Ledger, Members, Entries & Balances
  getGroup: (groupId, userId) =>
    request(`/groups/${groupId}?user_id=${userId}`),

  updateGroup: (groupId, userId, payload) =>
    request(`/groups/${groupId}?user_id=${userId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteGroup: (groupId, userId) =>
    request(`/groups/${groupId}?user_id=${userId}`, {
      method: "DELETE",
    }),

  addParticipant: (groupId, userId, displayName) =>
    request(`/groups/${groupId}/participants?user_id=${userId}`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName }),
    }),

  getGroupEntries: (groupId, userId, search = "") => {
    const trimmed = search.trim();
    const qs = trimmed ? `&search=${encodeURIComponent(trimmed)}` : "";
    return request(`/groups/${groupId}/entries?user_id=${userId}${qs}`);
  },

  createEntry: (userId, payload) =>
    request(`/entries?user_id=${userId}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateEntry: (entryId, userId, payload) =>
    request(`/entries/${entryId}?user_id=${userId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteEntry: (entryId, userId) =>
    request(`/entries/${entryId}?user_id=${userId}`, {
      method: "DELETE",
    }),

  getGroupBalances: (groupId, userId) =>
    request(`/groups/${groupId}/balances?user_id=${userId}`),

  // Page 2 (Tab 3): Photos / Bills
  getGroupPhotos: (groupId, userId) =>
    request(`/groups/${groupId}/photos?user_id=${userId}`),

  uploadGroupPhoto: (groupId, { userId, caption, file }) => {
    const formData = new FormData();
    formData.append("user_id", String(userId));
    if (caption && caption.trim()) {
      formData.append("caption", caption.trim());
    }
    formData.append("file", file);

    return request(`/groups/${groupId}/photos`, {
      method: "POST",
      body: formData,
    });
  },

  deleteGroupPhoto: (photoId, userId) =>
    request(`/photos/${photoId}?user_id=${userId}`, {
      method: "DELETE",
    }),

  // Page 1 (Menu): Review / Feedback
  submitFeedback: (payload) =>
    request("/feedback", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};