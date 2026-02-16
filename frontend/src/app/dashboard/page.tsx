"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { listDocuments, uploadDocument, deleteDocument } from "@/lib/api";
import {
  Upload,
  Camera,
  Image as ImageIcon,
  Trash2,
  FileText,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import clsx from "clsx";

interface Document {
  id: string;
  title: string;
  source: string;
  created_at: string;
  page_count: number;
  avg_confidence: number | null;
}

export default function Dashboard() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const loadDocs = useCallback(async () => {
    try {
      const docs = await listDocuments();
      setDocuments(docs);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
    if (user) loadDocs();
  }, [user, isLoading, router, loadDocs]);

  const handleUpload = async () => {
    if (!files.length || !title.trim()) return;
    setUploading(true);
    try {
      await uploadDocument(title, files);
      setShowUpload(false);
      setTitle("");
      setFiles([]);
      await loadDocs();
    } catch (e) {
      console.error(e);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (docId: string) => {
    if (!confirm("Delete this document?")) return;
    try {
      await deleteDocument(docId);
      await loadDocs();
    } catch (e) {
      console.error(e);
    }
  };

  const startCamera = async () => {
    setShowCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (e) {
      console.error("Camera access denied:", e);
      setShowCamera(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    canvas.getContext("2d")?.drawImage(videoRef.current, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) {
        const file = new File([blob], `capture_${Date.now()}.jpg`, { type: "image/jpeg" });
        setFiles((prev) => [...prev, file]);
      }
    }, "image/jpeg", 0.9);
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setShowCamera(false);
    if (files.length > 0) {
      setShowUpload(true);
      if (!title) setTitle(`Camera capture ${new Date().toLocaleDateString()}`);
    }
  };

  const confidenceColor = (c: number | null) => {
    if (c === null) return "text-gray-400";
    if (c >= 0.8) return "text-green-600";
    if (c >= 0.6) return "text-amber-500";
    return "text-red-500";
  };

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-gray-400">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-5xl mx-auto px-4 py-6">
        {/* Actions */}
        <div className="flex items-center gap-2 mb-6">
          <button
            onClick={() => { setShowUpload(true); setFiles([]); }}
            className="flex items-center gap-1.5 px-4 py-2 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors"
          >
            <Upload size={16} />
            Upload
          </button>
          <button
            onClick={startCamera}
            className="flex items-center gap-1.5 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <Camera size={16} />
            Camera
          </button>
          <button
            onClick={() => router.push("/google-photos")}
            className="flex items-center gap-1.5 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <ImageIcon size={16} />
            Google Photos
          </button>
        </div>

        {/* Camera overlay */}
        {showCamera && (
          <div className="fixed inset-0 bg-black z-50 flex flex-col">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              className="flex-1 object-cover"
            />
            <div className="flex items-center justify-center gap-4 p-4 bg-black/80">
              {files.length > 0 && (
                <span className="text-white text-sm">{files.length} captured</span>
              )}
              <button
                onClick={capturePhoto}
                className="w-16 h-16 rounded-full border-4 border-white bg-white/20 active:bg-white/40"
              />
              <button
                onClick={stopCamera}
                className="px-4 py-2 text-white text-sm bg-white/20 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Upload modal */}
        {showUpload && (
          <div className="fixed inset-0 bg-black/50 z-40 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-lg">New Document</h2>
                <button onClick={() => setShowUpload(false)}>
                  <X size={20} className="text-gray-400" />
                </button>
              </div>

              <input
                type="text"
                placeholder="Document title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-gray-200 rounded-lg p-6 text-center cursor-pointer hover:border-primary-300 transition-colors"
              >
                <Plus size={24} className="mx-auto text-gray-400 mb-2" />
                <p className="text-sm text-gray-500">
                  {files.length > 0
                    ? `${files.length} file(s) selected`
                    : "Click to select images"}
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => setFiles(Array.from(e.target.files || []))}
              />

              <button
                onClick={handleUpload}
                disabled={!files.length || !title.trim() || uploading}
                className="w-full py-2.5 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {uploading ? "Processing OCR..." : "Upload & OCR"}
              </button>
            </div>
          </div>
        )}

        {/* Document list */}
        {loading ? (
          <div className="text-center text-gray-400 py-12">Loading documents...</div>
        ) : documents.length === 0 ? (
          <div className="text-center py-16">
            <FileText size={48} className="mx-auto text-gray-300 mb-4" />
            <p className="text-gray-500">No documents yet</p>
            <p className="text-sm text-gray-400 mt-1">Upload handwriting images to get started</p>
          </div>
        ) : (
          <div className="space-y-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="bg-white border border-gray-200 rounded-lg p-4 flex items-center justify-between hover:shadow-sm transition-shadow cursor-pointer"
                onClick={() => router.push(`/documents/${doc.id}`)}
              >
                <div className="flex-1 min-w-0">
                  <h3 className="font-medium text-sm truncate">{doc.title}</h3>
                  <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                    <span>{doc.page_count} page{doc.page_count !== 1 ? "s" : ""}</span>
                    <span>{doc.source}</span>
                    <span className={confidenceColor(doc.avg_confidence)}>
                      {doc.avg_confidence !== null
                        ? `${Math.round(doc.avg_confidence * 100)}% confidence`
                        : "Processing..."}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 ml-4">
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(doc.id); }}
                    className="p-1.5 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                  <ChevronRight size={16} className="text-gray-300" />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
