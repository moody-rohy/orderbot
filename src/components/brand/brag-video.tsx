"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * The 20-second launch video. It plays muted and looping only while at least half of it is on
 * screen, and not at all for visitors who ask for reduced motion (they get the poster and
 * the browser's own controls). Sound is always the visitor's choice.
 */
export function BragVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [sound, setSound] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );

  useEffect(() => {
    const video = ref.current;
    if (!video || reducedMotion) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.5 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [reducedMotion]);

  function toggleSound() {
    const video = ref.current;
    if (!video) return;
    if (sound) {
      video.muted = true;
      setSound(false);
      return;
    }
    video.muted = false;
    video.currentTime = 0;
    video.play().catch(() => {});
    setSound(true);
  }

  return (
    <div>
      <div className="overflow-hidden rounded-3xl border-4 border-ink bg-ink shadow-[0_10px_0_#0a4f35]">
        <video
          ref={ref}
          className="block aspect-video w-full"
          src="/brag.mp4"
          poster="/brag.jpg"
          muted
          loop
          playsInline
          preload="metadata"
          controls={reducedMotion}
          aria-label="A 20-second video: a customer orders a teh tarik and roti canai in chat, the order lands on the owner's board, and the customer is told when it is ready."
        />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Button type="button" size="lg" variant="sign" onClick={toggleSound} aria-pressed={sound}>
          {sound ? <VolumeX /> : <Volume2 />}
          {sound ? "Mute" : "Play with sound"}
        </Button>
        <p className="text-sm text-ink/60">
          {reducedMotion
            ? "Autoplay is off because your device asks for reduced motion. Press play whenever you like."
            : "Plays silently while it is on screen."}
        </p>
      </div>
    </div>
  );
}
