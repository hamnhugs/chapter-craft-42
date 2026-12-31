import React, { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

interface VideoJob {
  id: string;
  video_url: string;
  title: string | null;
  status: "pending" | "processing" | "completed" | "failed";
  pdf_url: string | null;
  word_count: number | null;
  error: string | null;
  created_at: string;
}

// Mounted inside the Vault's "From YouTube" dialog (the old Reel tab).
// `initialUrl` pre-fills the field when a YouTube link was pasted or dropped
// onto the Vault; the dialog remounts this component on every open.
const VideoTranscript: React.FC<{ initialUrl?: string }> = ({ initialUrl = "" }) => {
  const { user } = useAuth();
  const [url, setUrl] = useState(initialUrl);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [formatForChapterize, setFormatForChapterize] = useState(false);
  const pollingRef = useRef<Record<string, ReturnType<typeof setInterval>>>({});

  // Load existing jobs on mount
  useEffect(() => {
    if (!user) return;
    supabase
      .from("video_jobs")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) {
          const typedJobs = data as unknown as VideoJob[];
          setJobs(typedJobs);
          // Resume polling for any pending/processing jobs
          typedJobs.forEach((job: VideoJob) => {
            if (job.status === "pending" || job.status === "processing") {
              startPolling(job.id);
            }
          });
        }
      });
    return () => {
      Object.values(pollingRef.current).forEach(clearInterval);
    };
  }, [user]);

  const getToken = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || "";
  };

  const startPolling = (jobId: string) => {
    if (pollingRef.current[jobId]) return;
    pollingRef.current[jobId] = setInterval(async () => {
      await pollJob(jobId);
    }, 4000);
  };

  const pollJob = async (jobId: string) => {
    try {
      const token = await getToken();
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/video-to-pdf/status/${jobId}`,
        { headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } }
      );
      if (!res.ok) return;
      const data = await res.json();

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: data.status,
                pdf_url: data.url || j.pdf_url,
                title: data.title || data.metadata?.title || j.title,
                word_count: data.word_count || j.word_count,
                error: data.error || null,
              }
            : j
        )
      );

      if (data.status === "completed" || data.status === "failed") {
        clearInterval(pollingRef.current[jobId]);
        delete pollingRef.current[jobId];
      }
    } catch {
      // silently retry
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || submitting) return;
    setError("");
    setSubmitting(true);

    try {
      const token = await getToken();
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/video-to-pdf/submit`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ videoUrl: url.trim(), formatForChapterize }),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Submission failed");

      const newJob: VideoJob = {
        id: data.job_id,
        video_url: url.trim(),
        title: null,
        status: data.status,
        pdf_url: null,
        word_count: null,
        error: null,
        created_at: new Date().toISOString(),
      };

      setJobs((prev) => [newJob, ...prev]);
      setUrl("");
      startPolling(data.job_id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (jobId: string) => {
    if (!user) return;
    if (!window.confirm("Delete this entry? The transcript saved to your library will not be removed.")) return;

    // Stop any active polling for this job
    if (pollingRef.current[jobId]) {
      clearInterval(pollingRef.current[jobId]);
      delete pollingRef.current[jobId];
    }

    const prev = jobs;
    setJobs((curr) => curr.filter((j) => j.id !== jobId));

    const { error: delErr } = await supabase
      .from("video_jobs")
      .delete()
      .eq("id", jobId)
      .eq("user_id", user.id);

    if (delErr) {
      setJobs(prev); // restore on failure
      setError("Could not delete entry. Please try again.");
    }
  };

  const statusColor = (status: VideoJob["status"]) => {
    if (status === "completed") return "cc-yt-done";
    if (status === "failed") return "cc-yt-failed";
    return "cc-yt-wait";
  };

  const statusIcon = (status: VideoJob["status"]) => {
    if (status === "completed") return "check_circle";
    if (status === "failed") return "error";
    return "hourglass_top";
  };

  return (
    <div className="cc-yt">
      <div className="flex flex-col gap-4">
      {/* The link first: it is what the dialog is for, and it must be in view in the shortest window. */}
      <form onSubmit={handleSubmit} className="cc-yt-form pt-1">
        <input
          type="url"
          inputMode="url"
          aria-label="YouTube link"
          placeholder="https://youtube.com/watch?v=..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="min-w-0 min-h-11 bg-surface-container-high border border-outline-variant/40 rounded-xl px-4 py-2.5 text-base [@media(pointer:fine)]:text-sm text-foreground placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-ring"
          disabled={submitting}
        />
        <button
          type="submit"
          disabled={submitting || !url.trim()}
          className="min-h-11 bg-primary-container text-on-primary-container font-semibold text-sm px-5 py-2.5 rounded-xl transition-transform active:scale-95 disabled:opacity-50"
        >
          {submitting ? "Submitting…" : "Extract"}
        </button>
      </form>

      {error && (
        <p role="alert" className="text-destructive text-sm bg-destructive/10 px-4 py-3 rounded-xl [overflow-wrap:anywhere]">{error}</p>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={formatForChapterize}
        onClick={() => setFormatForChapterize((v) => !v)}
        className="flex w-full items-start gap-3 rounded-xl border border-outline-variant/30 bg-surface-container-low p-3 text-left"
      >
        {/* divs, not spans: themes style a switch's direct <span> as its knob. */}
        <div
          aria-hidden
          className={`relative mt-0.5 h-6 w-10 shrink-0 rounded-full ring-1 ring-inset ring-foreground/25 transition-colors ${
            formatForChapterize ? "bg-primary-container" : "bg-surface-container-highest"
          }`}
        >
          <span
            className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
              formatForChapterize ? "translate-x-4" : "translate-x-0"
            }`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">Format for Chapterization</p>
          <p className="mt-0.5 text-xs text-on-surface-variant text-pretty">
            {formatForChapterize
              ? "The transcript will be organized into titled sections with a table of contents. Processing takes a few extra seconds."
              : "Uses AI to divide the transcript into labeled sections, making it much easier to detect and name chapters afterward."}
          </p>
        </div>
      </button>

      {/* Job list */}
      <div className="flex flex-col gap-2.5">
        {jobs.length === 0 && (
          <p className="text-on-surface-variant text-sm text-center py-6">
            No jobs yet. Paste a YouTube URL above to start.
          </p>
        )}
        {jobs.map((job) => (
          <div
            key={job.id}
            className="bg-surface-container-low border border-outline-variant/30 rounded-xl p-3 flex flex-col gap-1.5"
          >
            <div className="flex items-start gap-2">
              <span aria-hidden className={`material-symbols-outlined shrink-0 text-xl ${statusColor(job.status)}`}>
                {statusIcon(job.status)}
              </span>
              <div className="min-w-0 flex-1">
                <p title={job.title || job.video_url} className={`text-foreground text-sm font-medium ${job.title ? "line-clamp-2" : "truncate"}`}>
                  {job.title || job.video_url}
                </p>
                {job.title && (
                  <p className="text-on-surface-variant text-xs truncate mt-0.5">{job.video_url}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleDelete(job.id)}
                aria-label="Delete entry"
                title="Delete entry"
                className="cc-tap-44 -mr-1 -mt-1 shrink-0 p-1 rounded-lg text-on-surface-variant hover:text-destructive transition-colors"
              >
                <span className="material-symbols-outlined text-lg">delete</span>
              </button>
            </div>

            <div className="cc-yt-foot text-xs text-on-surface-variant">
              <span className={`font-semibold uppercase tracking-wide ${statusColor(job.status)}`}>
                {job.status}
              </span>
              {job.word_count && <span>{job.word_count.toLocaleString()} words</span>}
              <span>{new Date(job.created_at).toLocaleDateString()}</span>
            </div>

            {job.status === "pending" || job.status === "processing" ? (
              <p className="cc-yt-wait text-xs motion-safe:animate-pulse">Extracting transcript… this may take 1–3 minutes.</p>
            ) : null}

            {job.status === "failed" && job.error && (
              <p className="cc-yt-failed text-xs [overflow-wrap:anywhere]">{job.error}</p>
            )}

            {job.status === "completed" && (
              <button
                onClick={async () => {
                  try {
                    const token = await getToken();
                    const res = await fetch(
                      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/video-to-pdf/download/${job.id}`,
                      { headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } }
                    );
                    if (!res.ok) throw new Error(`Download failed (${res.status})`);
                    const blob = await res.blob();
                    const objUrl = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = objUrl;
                    a.download = `transcript-${job.id}.html`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
                  } catch (e) {
                    alert(e instanceof Error ? e.message : "Download failed");
                  }
                }}
                className="inline-flex min-h-8 items-center gap-1 text-primary text-sm font-medium hover:underline self-start text-left"
              >
                <span className="material-symbols-outlined text-base">article</span>
                Download Transcript HTML
              </button>
            )}
          </div>
        ))}
      </div>
      </div>
    </div>
  );
};

export default VideoTranscript;
