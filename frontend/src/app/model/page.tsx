"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { getModelStats, exportModel, triggerRetrain } from "@/lib/api";
import { Download, RefreshCw, Database, Brain, FileCheck } from "lucide-react";

interface ModelStats {
  training_pairs: number;
  has_custom_model: boolean;
  corrections_count: number;
}

export default function ModelPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [retraining, setRetraining] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      const data = await getModelStats();
      setStats(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
    if (user) loadStats();
  }, [user, isLoading, router, loadStats]);

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      await triggerRetrain();
      await loadStats();
    } catch (e) {
      alert("Retraining requires at least 5 corrections with bounding boxes.");
    } finally {
      setRetraining(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportModel();
    } catch (e) {
      alert("No model to export yet. Submit corrections first.");
    } finally {
      setExporting(false);
    }
  };

  if (isLoading || !user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-2xl mx-auto px-4 py-6">
        <h1 className="font-semibold text-lg mb-1">Your Model</h1>
        <p className="text-sm text-gray-500 mb-6">
          Track your corrections and manage your personalized OCR model
        </p>

        {loading ? (
          <div className="text-center text-gray-400 py-12">Loading...</div>
        ) : !stats ? (
          <div className="text-center text-gray-400 py-12">Failed to load stats</div>
        ) : (
          <div className="space-y-4">
            {/* Stats cards */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-white border border-gray-200 rounded-lg p-4 text-center">
                <FileCheck size={20} className="mx-auto text-primary-500 mb-2" />
                <div className="text-2xl font-semibold">{stats.corrections_count}</div>
                <div className="text-xs text-gray-500 mt-1">Corrections</div>
              </div>
              <div className="bg-white border border-gray-200 rounded-lg p-4 text-center">
                <Database size={20} className="mx-auto text-amber-500 mb-2" />
                <div className="text-2xl font-semibold">{stats.training_pairs}</div>
                <div className="text-xs text-gray-500 mt-1">Training Pairs</div>
              </div>
              <div className="bg-white border border-gray-200 rounded-lg p-4 text-center">
                <Brain size={20} className="mx-auto text-green-500 mb-2" />
                <div className="text-2xl font-semibold">
                  {stats.has_custom_model ? "Active" : "Base"}
                </div>
                <div className="text-xs text-gray-500 mt-1">Model Status</div>
              </div>
            </div>

            {/* Progress to next retrain */}
            <div className="bg-white border border-gray-200 rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium">Training Progress</span>
                <span className="text-xs text-gray-400">
                  {stats.training_pairs} / {Math.ceil(stats.training_pairs / 5) * 5 || 5} pairs
                </span>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary-500 rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, ((stats.training_pairs % 5) / 5) * 100 || (stats.training_pairs >= 5 ? 100 : 0))}%`,
                  }}
                />
              </div>
              <p className="text-xs text-gray-400 mt-2">
                Model retrains automatically every 5 corrections with bounding box data.
              </p>
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={handleRetrain}
                disabled={retraining || stats.training_pairs < 5}
                className="flex-1 flex items-center justify-center gap-2 py-3 border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <RefreshCw size={16} className={retraining ? "animate-spin" : ""} />
                {retraining ? "Retraining..." : "Retrain Now"}
              </button>
              <button
                onClick={handleExport}
                disabled={exporting || !stats.has_custom_model}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Download size={16} />
                {exporting ? "Exporting..." : "Export Model"}
              </button>
            </div>

            {!stats.has_custom_model && (
              <p className="text-xs text-gray-400 text-center">
                Submit corrections in Play mode to start training your personalized model.
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
