"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { listGooglePhotosAlbums, importGooglePhotos } from "@/lib/api";
import { ArrowLeft, Image, FolderOpen, Loader2, Check } from "lucide-react";
import { useGoogleLogin } from "@react-oauth/google";

interface Album {
  id: string;
  title: string;
  media_items_count: number | null;
  cover_photo_url: string | null;
}

export default function GooglePhotosPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [imported, setImported] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
  }, [user, isLoading, router]);

  const googleLogin = useGoogleLogin({
    onSuccess: async (response) => {
      setAccessToken(response.access_token);
      setLoading(true);
      try {
        const data = await listGooglePhotosAlbums(response.access_token);
        setAlbums(data);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    },
    scope: "https://www.googleapis.com/auth/photoslibrary.readonly",
  });

  const handleImportAlbum = async (album: Album) => {
    if (!accessToken) return;
    setImporting(album.id);
    try {
      await importGooglePhotos({
        access_token: accessToken,
        album_id: album.id,
        title: album.title,
      });
      setImported((prev) => new Set([...Array.from(prev), album.id]));
    } catch (e) {
      console.error(e);
    } finally {
      setImporting(null);
    }
  };

  if (isLoading || !user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-3xl mx-auto px-4 py-6">
        <button
          onClick={() => router.push("/dashboard")}
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4"
        >
          <ArrowLeft size={14} />
          Back
        </button>

        <h1 className="font-semibold text-lg mb-1">Google Photos</h1>
        <p className="text-sm text-gray-500 mb-6">
          Import images from your Google Photos albums for OCR
        </p>

        {!accessToken ? (
          <div className="text-center py-12">
            <Image size={48} className="mx-auto text-gray-300 mb-4" />
            <p className="text-gray-500 mb-4">
              Connect your Google Photos to import images
            </p>
            <button
              onClick={() => googleLogin()}
              className="px-6 py-2.5 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700"
            >
              Connect Google Photos
            </button>
          </div>
        ) : loading ? (
          <div className="text-center text-gray-400 py-12">
            <Loader2 size={24} className="mx-auto animate-spin mb-2" />
            Loading albums...
          </div>
        ) : albums.length === 0 ? (
          <div className="text-center text-gray-400 py-12">
            No albums found in your Google Photos
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {albums.map((album) => (
              <div
                key={album.id}
                className="bg-white border border-gray-200 rounded-lg p-4 flex items-center gap-3"
              >
                {album.cover_photo_url ? (
                  <img
                    src={`${album.cover_photo_url}=w80-h80-c`}
                    alt=""
                    className="w-14 h-14 rounded object-cover shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded bg-gray-100 flex items-center justify-center shrink-0">
                    <FolderOpen size={20} className="text-gray-400" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-medium text-sm truncate">{album.title}</h3>
                  {album.media_items_count != null && (
                    <span className="text-xs text-gray-400">
                      {album.media_items_count} items
                    </span>
                  )}
                </div>
                {imported.has(album.id) ? (
                  <Check size={16} className="text-green-500 shrink-0" />
                ) : (
                  <button
                    onClick={() => handleImportAlbum(album)}
                    disabled={importing === album.id}
                    className="px-3 py-1.5 text-xs font-medium text-primary-600 border border-primary-200 rounded-md hover:bg-primary-50 disabled:opacity-50 shrink-0"
                  >
                    {importing === album.id ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      "Import"
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
