import { useEffect, useState } from "react";
import {
  AlertCircle,
  Camera,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function resolveImageUrl(url) {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${API_BASE}${url}`;
}

function formatShortDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
}

export default function PhotosBillsTab({ groupId, userId }) {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Upload modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // Fullscreen viewer state
  const [activePhoto, setActivePhoto] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    loadPhotos();
  }, [groupId, userId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function loadPhotos() {
    setLoading(true);
    setError("");
    try {
      const data = await api.getGroupPhotos(groupId, userId);
      setPhotos(data);
    } catch (err) {
      setError(err.message || "Could not load photos.");
    } finally {
      setLoading(false);
    }
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError("");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function closeUploadModal() {
    setShowUploadModal(false);
    setSelectedFile(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
    setCaption("");
    setUploadError("");
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError("Please choose a photo or receipt first.");
      return;
    }

    setUploading(true);
    setUploadError("");
    try {
      const created = await api.uploadGroupPhoto(groupId, {
        userId,
        caption,
        file: selectedFile,
      });
      setPhotos((prev) => [created, ...prev]);
      closeUploadModal();
    } catch (err) {
      setUploadError(err.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(photoId, e) {
    if (e) e.stopPropagation();
    setDeletingId(photoId);
    try {
      await api.deleteGroupPhoto(photoId, userId);
      setPhotos((prev) => prev.filter((p) => p.photo_id !== photoId));
      if (activePhoto?.photo_id === photoId) {
        setActivePhoto(null);
      }
    } catch (err) {
      setError(err.message || "Could not delete photo.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="pb-24">
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-14 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin mb-2" />
          <p className="text-xs">Loading receipts & photos...</p>
        </div>
      ) : photos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 px-6 py-12 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <Camera className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No bills or photos yet
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Upload mess receipts, auto meter snaps, or trip photos so everyone
            in the group can verify them.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {photos.map((photo) => (
            <div
              key={photo.photo_id}
              onClick={() => setActivePhoto(photo)}
              className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm"
            >
              <div className="aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                <img
                  src={resolveImageUrl(photo.image_url)}
                  alt={photo.caption || "Group receipt"}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </div>

              <button
                type="button"
                onClick={(e) => handleDelete(photo.photo_id, e)}
                disabled={deletingId === photo.photo_id}
                aria-label="Delete photo"
                className="absolute right-2 top-2 rounded-full bg-slate-900/70 p-1.5 text-white hover:bg-rose-600 transition-colors"
              >
                {deletingId === photo.photo_id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="p-2.5">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {photo.caption || "Bill / Photo"}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {photo.uploaded_by_name} · {formatShortDate(photo.uploaded_at)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Floating Bottom Action Button */}
      <div className="fixed bottom-5 left-0 right-0 z-30 flex justify-center pointer-events-none">
        <button
          type="button"
          onClick={() => setShowUploadModal(true)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-700 active:scale-95 transition-all"
        >
          <ImagePlus className="h-4 w-4" />
          Add photo / bill
        </button>
      </div>

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add photo / bill
              </h3>
              <button
                type="button"
                onClick={closeUploadModal}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {uploadError && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 cursor-pointer hover:border-emerald-500 transition-colors">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Receipt preview"
                    className="max-h-52 w-auto rounded-xl object-contain"
                  />
                ) : (
                  <div className="py-4 text-center">
                    <ImagePlus className="mx-auto h-7 w-7 text-emerald-600 dark:text-emerald-400 mb-1.5" />
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Tap to choose receipt or photo
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      JPG, PNG, WEBP up to 8 MB
                    </p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  disabled={uploading}
                  className="hidden"
                />
              </label>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Caption (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g., Mess bill Dec, Auto meter"
                  maxLength={80}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  disabled={uploading}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={closeUploadModal}
                  disabled={uploading}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Upload
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Receipt Lightbox */}
      {activePhoto && (
        <div
          onClick={() => setActivePhoto(null)}
          className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950/90 p-4"
        >
          <div className="flex items-center justify-between text-white">
            <div>
              <p className="text-sm font-semibold">
                {activePhoto.caption || "Bill / Photo"}
              </p>
              <p className="text-xs text-slate-300">
                Uploaded by {activePhoto.uploaded_by_name} ·{" "}
                {formatShortDate(activePhoto.uploaded_at)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => handleDelete(activePhoto.photo_id, e)}
                className="rounded-full bg-rose-600/90 p-2 text-white hover:bg-rose-600"
                aria-label="Delete photo"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActivePhoto(null)}
                className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="my-auto flex items-center justify-center overflow-auto"
          >
            <img
              src={resolveImageUrl(activePhoto.image_url)}
              alt={activePhoto.caption || "Receipt full view"}
              className="max-h-[78vh] w-auto rounded-xl object-contain"
            />
          </div>

          <div className="h-4" />
        </div>
      )}
    </div>
  );
}