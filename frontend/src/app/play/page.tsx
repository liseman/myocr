"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { getPlayQueue, submitCorrection, submitPageCorrection } from "@/lib/api";
import {
  Play,
  SkipForward,
  Check,
  Edit3,
  Mic,
  MicOff,
  Volume2,
  AlertCircle,
} from "lucide-react";
import clsx from "clsx";

interface UncertainWord {
  word: string;
  confidence: number;
  bbox: { x: number; y: number; w: number; h: number };
}

interface PlayItem {
  page_id: string;
  document_id: string;
  document_title: string;
  page_number: number;
  image_url: string;
  ocr_text: string;
  avg_confidence: number;
  uncertain_words: UncertainWord[];
}

export default function PlayPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [queue, setQueue] = useState<PlayItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);
  const [correctedCount, setCorrectedCount] = useState(0);
  const recognitionRef = useRef<any>(null);

  const loadQueue = useCallback(async () => {
    try {
      const data = await getPlayQueue(20);
      setQueue(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !user) router.push("/");
    if (user) loadQueue();
  }, [user, isLoading, router, loadQueue]);

  const item = queue[currentIndex];

  const speakText = () => {
    if (!item) return;
    const utterance = new SpeechSynthesisUtterance(item.ocr_text);
    utterance.rate = 0.9;
    speechSynthesis.speak(utterance);
  };

  const startListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Speech recognition not supported in this browser.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setEditText(transcript);
    };

    recognition.onend = () => setListening(false);
    recognition.start();
    recognitionRef.current = recognition;
    setListening(true);
    setEditing(true);
    setEditText(item?.ocr_text || "");
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const markCorrect = async () => {
    if (!item) return;
    // Submitting with same text signals "this is correct"
    await submitPageCorrection(item.page_id, item.ocr_text);
    setCorrectedCount((c) => c + 1);
    advance();
  };

  const saveCorrection = async () => {
    if (!item) return;
    setSaving(true);
    try {
      // Submit word-level corrections for uncertain words
      for (const word of item.uncertain_words) {
        if (editText !== item.ocr_text) {
          await submitCorrection({
            page_id: item.page_id,
            original_text: word.word,
            corrected_text: editText, // Full text correction
            bbox_x: word.bbox.x,
            bbox_y: word.bbox.y,
            bbox_w: word.bbox.w,
            bbox_h: word.bbox.h,
          });
        }
      }
      // Also save the full page correction
      await submitPageCorrection(item.page_id, editText);
      setCorrectedCount((c) => c + 1);
      setEditing(false);
      advance();
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const advance = () => {
    if (currentIndex < queue.length - 1) {
      setCurrentIndex(currentIndex + 1);
      setEditing(false);
      setEditText("");
    }
  };

  const skip = () => advance();

  if (isLoading || !user) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Nav />

      <main className="max-w-3xl mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="font-semibold text-lg">Play Mode</h1>
            <p className="text-sm text-gray-500">
              Review OCR results, correct mistakes, improve your model
            </p>
          </div>
          {correctedCount > 0 && (
            <span className="text-sm text-green-600 font-medium">
              {correctedCount} corrected
            </span>
          )}
        </div>

        {loading ? (
          <div className="text-center text-gray-400 py-12">Loading review queue...</div>
        ) : queue.length === 0 ? (
          <div className="text-center py-16">
            <Check size={48} className="mx-auto text-green-400 mb-4" />
            <p className="text-gray-500 font-medium">All caught up!</p>
            <p className="text-sm text-gray-400 mt-1">
              Upload more documents or check back later
            </p>
          </div>
        ) : !item ? (
          <div className="text-center py-16">
            <Check size={48} className="mx-auto text-green-400 mb-4" />
            <p className="text-gray-500">Queue complete. {correctedCount} corrections made.</p>
            <button
              onClick={() => { setCurrentIndex(0); loadQueue(); }}
              className="mt-4 px-4 py-2 bg-primary-600 text-white rounded-lg text-sm"
            >
              Refresh Queue
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Progress */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary-500 rounded-full transition-all"
                  style={{ width: `${((currentIndex + 1) / queue.length) * 100}%` }}
                />
              </div>
              <span className="text-xs text-gray-400">
                {currentIndex + 1}/{queue.length}
              </span>
            </div>

            {/* Document info */}
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span>{item.document_title}</span>
              <span>p.{item.page_number}</span>
              <span
                className={clsx(
                  item.avg_confidence >= 0.8
                    ? "text-green-600"
                    : item.avg_confidence >= 0.6
                    ? "text-amber-500"
                    : "text-red-500"
                )}
              >
                {Math.round(item.avg_confidence * 100)}% confident
              </span>
            </div>

            {/* Image */}
            <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
              <img src={item.image_url} alt="Handwriting" className="w-full h-auto" />
            </div>

            {/* Uncertain words */}
            {item.uncertain_words.length > 0 && (
              <div className="flex items-start gap-2 text-xs bg-amber-50 border border-amber-200 rounded-lg p-3">
                <AlertCircle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <span className="font-medium text-amber-700">Uncertain words: </span>
                  <span className="text-amber-600">
                    {item.uncertain_words.map((w) => `"${w.word}" (${Math.round(w.confidence * 100)}%)`).join(", ")}
                  </span>
                </div>
              </div>
            )}

            {/* OCR text / editor */}
            <div className="bg-white border border-gray-200 rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                  Recognized Text
                </span>
                <button
                  onClick={speakText}
                  className="text-gray-400 hover:text-gray-600"
                  title="Read aloud"
                >
                  <Volume2 size={14} />
                </button>
              </div>
              {editing ? (
                <textarea
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full h-32 text-sm font-mono resize-none focus:outline-none"
                  autoFocus
                />
              ) : (
                <p className="text-sm leading-relaxed whitespace-pre-wrap">
                  {item.ocr_text || <span className="italic text-gray-400">No text</span>}
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2">
              {editing ? (
                <>
                  <button
                    onClick={saveCorrection}
                    disabled={saving}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50"
                  >
                    <Check size={16} />
                    {saving ? "Saving..." : "Save Correction"}
                  </button>
                  <button
                    onClick={() => setEditing(false)}
                    className="px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={markCorrect}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700"
                  >
                    <Check size={16} />
                    Looks Good
                  </button>
                  <button
                    onClick={() => {
                      setEditText(item.ocr_text);
                      setEditing(true);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50"
                  >
                    <Edit3 size={14} />
                    Edit
                  </button>
                  <button
                    onClick={listening ? stopListening : startListening}
                    className={clsx(
                      "flex items-center gap-1.5 px-4 py-2.5 border rounded-lg text-sm",
                      listening
                        ? "border-red-200 text-red-600 bg-red-50"
                        : "border-gray-200 text-gray-600 hover:bg-gray-50"
                    )}
                  >
                    {listening ? <MicOff size={14} /> : <Mic size={14} />}
                    {listening ? "Stop" : "Speak"}
                  </button>
                  <button
                    onClick={skip}
                    className="flex items-center gap-1.5 px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-400 hover:text-gray-600 hover:bg-gray-50"
                  >
                    <SkipForward size={14} />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
