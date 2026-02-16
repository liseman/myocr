"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { GoogleLogin } from "@react-oauth/google";
import { useAuth } from "@/lib/auth";
import { googleAuth } from "@/lib/api";

export default function Home() {
  const { user, login, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user) router.push("/dashboard");
  }, [user, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-gray-400">Loading...</div>
      </div>
    );
  }

  if (user) return null;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4">
      <div className="max-w-sm w-full text-center space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">MyOCR</h1>
          <p className="mt-2 text-gray-500">
            Handwriting recognition that learns from you
          </p>
        </div>

        <div className="space-y-3 text-sm text-gray-500">
          <p>Upload photos of your handwriting, get searchable text.</p>
          <p>Correct mistakes to train a model tuned to your writing.</p>
        </div>

        <div className="flex justify-center">
          <GoogleLogin
            onSuccess={async (response) => {
              if (!response.credential) return;
              try {
                const data = await googleAuth(response.credential);
                login(data.access_token, data.user);
                router.push("/dashboard");
              } catch (e) {
                console.error("Auth failed:", e);
              }
            }}
            onError={() => console.error("Google login failed")}
            shape="rectangular"
            text="signin_with"
            width={280}
          />
        </div>

        <p className="text-xs text-gray-400">
          Your data stays on this server. Nothing is shared.
        </p>
      </div>
    </div>
  );
}
