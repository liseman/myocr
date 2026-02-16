"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { searchDocuments } from "@/lib/api";
import { Search as SearchIcon, FileText, ChevronRight } from "lucide-react";

interface SearchResult {
  page_id: string;
  document_id: string;
  document_title: string;
  page_number: number;
  image_url: string;
  snippet: string;
  total_pages: number;
}

export default function SearchPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
  }, [user, isLoading, router]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const data = await searchDocuments(query);
      setResults(data);
      setSearched(true);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || !user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-3xl mx-auto px-4 py-6">
        <form onSubmit={handleSearch} className="relative mb-6">
          <SearchIcon
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your handwritten text..."
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            autoFocus
          />
        </form>

        {loading ? (
          <div className="text-center text-gray-400 py-12">Searching...</div>
        ) : searched && results.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-500">No results found for &ldquo;{query}&rdquo;</p>
          </div>
        ) : (
          <div className="space-y-2">
            {results.map((result) => (
              <div
                key={`${result.document_id}-${result.page_id}`}
                className="bg-white border border-gray-200 rounded-lg p-4 hover:shadow-sm transition-shadow cursor-pointer"
                onClick={() => router.push(`/documents/${result.document_id}`)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <FileText size={14} className="text-gray-400 shrink-0" />
                      <h3 className="font-medium text-sm truncate">
                        {result.document_title}
                      </h3>
                      <span className="text-xs text-gray-400 shrink-0">
                        p.{result.page_number}/{result.total_pages}
                      </span>
                    </div>
                    <p className="text-sm text-gray-600 line-clamp-2">
                      {result.snippet}
                    </p>
                  </div>
                  <img
                    src={result.image_url}
                    alt=""
                    className="w-16 h-16 object-cover rounded border border-gray-100 shrink-0"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
