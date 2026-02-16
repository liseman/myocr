const API_BASE = "/api";

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("myocr_token");
}

async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  // Don't set content-type for FormData
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401) {
    localStorage.removeItem("myocr_token");
    localStorage.removeItem("myocr_user");
    window.location.href = "/";
  }

  return res;
}

export async function googleAuth(credential: string) {
  const res = await apiFetch("/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });
  if (!res.ok) throw new Error("Auth failed");
  return res.json();
}

export async function uploadDocument(title: string, files: File[]) {
  const form = new FormData();
  form.append("title", title);
  files.forEach((f) => form.append("files", f));

  const res = await apiFetch("/documents", { method: "POST", body: form });
  if (!res.ok) throw new Error("Upload failed");
  return res.json();
}

export async function listDocuments() {
  const res = await apiFetch("/documents");
  if (!res.ok) throw new Error("Failed to list documents");
  return res.json();
}

export async function getDocumentPages(docId: string) {
  const res = await apiFetch(`/documents/${docId}`);
  if (!res.ok) throw new Error("Failed to get pages");
  return res.json();
}

export async function searchDocuments(query: string) {
  const res = await apiFetch(`/documents/search/query?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error("Search failed");
  return res.json();
}

export async function deleteDocument(docId: string) {
  const res = await apiFetch(`/documents/${docId}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Delete failed");
  return res.json();
}

export async function getPlayQueue(limit = 10) {
  const res = await apiFetch(`/play?limit=${limit}`);
  if (!res.ok) throw new Error("Failed to get play queue");
  return res.json();
}

export async function submitCorrection(data: {
  page_id: string;
  original_text: string;
  corrected_text: string;
  bbox_x?: number;
  bbox_y?: number;
  bbox_w?: number;
  bbox_h?: number;
}) {
  const res = await apiFetch("/corrections", {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Correction failed");
  return res.json();
}

export async function submitPageCorrection(pageId: string, correctedText: string) {
  const res = await apiFetch("/corrections/page", {
    method: "POST",
    body: JSON.stringify({ page_id: pageId, corrected_text: correctedText }),
  });
  if (!res.ok) throw new Error("Correction failed");
  return res.json();
}

export async function getModelStats() {
  const res = await apiFetch("/model/stats");
  if (!res.ok) throw new Error("Failed to get model stats");
  return res.json();
}

export async function exportModel() {
  const token = getToken();
  const res = await fetch(`${API_BASE}/model/export`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Export failed");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "myocr_model.zip";
  a.click();
  URL.revokeObjectURL(url);
}

export async function triggerRetrain() {
  const res = await apiFetch("/model/retrain", { method: "POST" });
  if (!res.ok) throw new Error("Retrain failed");
  return res.json();
}

export async function listGooglePhotosAlbums(accessToken: string) {
  const res = await apiFetch(`/google-photos/albums?access_token=${encodeURIComponent(accessToken)}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error("Failed to list albums");
  return res.json();
}

export async function importGooglePhotos(data: {
  access_token: string;
  album_id?: string;
  media_item_ids?: string[];
  title: string;
}) {
  const res = await apiFetch("/google-photos/import", {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Import failed");
  return res.json();
}
