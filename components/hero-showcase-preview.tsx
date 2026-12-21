"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ShowcaseTemplate } from "@/lib/showcase";

export default function HeroShowcasePreview({items}:{items:ShowcaseTemplate[]}) {
  const videos = useMemo(() => items.filter((item) => item.videoSrc), [items]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const active = videos[index] ?? videos[0];
  const poster = active?.thumbnailSrc ?? (!active ? items.find((item) => item.thumbnailSrc)?.thumbnailSrc : undefined);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPlaying(!motion.matches);
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let current = true;
    if (playing) {
      element.play().catch(() => { if (current) setPlaying(false); });
    } else {
      element.pause();
    }
    return () => { current = false; };
  }, [active?.slug, playing]);

  useEffect(() => {
    if (!playing || videos.length < 2) return;
    const id = window.setInterval(() => setIndex((value) => (value + 1) % videos.length), 10000);
    return () => window.clearInterval(id);
  }, [playing, videos.length, index]);

  function move(step: number) {
    setIndex((value) => (value + step + videos.length) % videos.length);
  }

  return (
    <div className="heroReel">
      {active?.videoSrc ? (
        <video
          key={active.slug}
          ref={video}
          className="heroReelVideo"
          src={active.videoSrc}
          poster={poster}
          autoPlay={playing}
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden="true"
          onError={() => setPlaying(false)}
        />
      ) : poster ? (
        <img className="heroReelVideo" src={poster} alt="" />
      ) : null}
      <div className="heroReelShade" aria-hidden="true" />
      {active && (
        <div className="heroReelControls" aria-label="Showcase video controls">
          <div className="heroReelTitle">
            <small>SHOWCASE</small>
            <span>{active.title}</span>
          </div>
          <div className="heroReelButtons">
            {videos.length > 1 && <button type="button" onClick={() => move(-1)} aria-label="Previous showcase video">‹</button>}
            <button
              type="button"
              onClick={() => setPlaying((value) => !value)}
              aria-label={playing ? "Pause showcase video" : "Play showcase video"}
            >{playing ? "Ⅱ" : "▶"}</button>
            {videos.length > 1 && <button type="button" onClick={() => move(1)} aria-label="Next showcase video">›</button>}
          </div>
        </div>
      )}
    </div>
  );
}
