"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { getDocumentPages, submitPageCorrection } from "@/lib/api";
import { ArrowLeft, ChevronLeft, ChevronRight, Edit3, Check, X } from "lucide-react";

interface Page {
  id: string;
  page_number: number;
  image_url: string;
  ocr_text: string | null;
  corrected_text: string | null;
  avg_confidence: number | null;
  ocr_complete: boolean;
}

export default function DocumentDetail() {
  const { id } = useParams<{ id: string }>();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [pages, setPages] = useState<Page[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [saving, setSaving] = useState(false);

  const loadPages = useCallback(async () => {
    try {
      const data = await getDocumentPages(id);
      setPages(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
    if (user) loadPages();
  }, [user, isLoading, router, loadPages]);

  const page = pages[currentPage];

  const startEdit = () => {
    if (!page) return;
    setEditText(page.corrected_text || page.ocr_text || "");
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!page) return;
    setSaving(true);
    try {
      await submitPageCorrection(page.id, editText);
      setPages((prev) =>
        prev.map((p) =>
          p.id === page.id ? { ...p, corrected_text: editText } : p
        )
      );
      setEditing(false);
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || !user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-5xl mx-auto px-4 py-6">
        <button
          onClick={() => router.push("/dashboard")}
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4"
        >
          <ArrowLeft size={14} />
          Back to documents
        </button>

        {loading ? (
          <div className="text-center text-gray-400 py-12">Loading...</div>
        ) : pages.length === 0 ? (
          <div className="text-center text-gray-400 py-12">No pages found</div>
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            {/* Image */}
            <div className="space-y-3">
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <img
                  src={page.image_url}
                  alt={`Page ${page.page_number}`}
                  className="w-full h-auto"
                />
              </div>

              {/* Page navigation */}
              <div className="flex items-center justify-center gap-4">
                <button
                  onClick={() => setCurrentPage(Math.max(0, currentPage - 1))}
                  disabled={currentPage === 0}
                  className="p-2 rounded-lg border border-gray-200 disabled:opacity-30"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-sm text-gray-500">
                  Page {currentPage + 1} of {pages.length}
                </span>
                <button
                  onClick={() => setCurrentPage(Math.min(pages.length - 1, currentPage + 1))}
                  disabled={currentPage === pages.length - 1}
                  className="p-2 rounded-lg border border-gray-200 disabled:opacity-30"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* Text */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="font-medium text-sm">Recognized Text</h2>
                  {page.avg_confidence !== null && (
                    <span
                      className={`text-xs ${
                        page.avg_confidence >= 0.8
                          ? "text-green-600"
                          : page.avg_confidence >= 0.6
                          ? "text-amber-500"
                          : "text-red-500"
                      }`}
                    >
                      {Math.round(page.avg_confidence * 100)}%
                    </span>
                  )}
                </div>
                {!editing ? (
                  <button
                    onClick={startEdit}
                    className="flex items-center gap-1 text-xs text-primary-600 hover:text-primary-700"
                  >
                    <Edit3 size={12} />
                    Edit
                  </button>
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={saveEdit}
                      disabled={saving}
                      className="flex items-center gap-1 text-xs text-green-600 hover:text-green-700"
                    >
                      <Check size={12} />
                      {saving ? "Saving..." : "Save"}
                    </button>
                    <button
                      onClick={() => setEditing(false)}
                      className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </div>

              {editing ? (
                <textarea
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full h-96 p-4 border border-gray-200 rounded-lg text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              ) : (
                <div className="bg-white border border-gray-200 rounded-lg p-4 min-h-[24rem]">
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">
                    {page.corrected_text || page.ocr_text || (
                      <span className="text-gray-400 italic">
                        {page.ocr_complete ? "No text detected" : "OCR in progress..."}
                      </span>
                    )}
                  </p>
                </div>
              )}

              {page.corrected_text && (
                <p className="text-xs text-green-600">Manually corrected</p>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
