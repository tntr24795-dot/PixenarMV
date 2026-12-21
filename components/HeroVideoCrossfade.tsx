"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type HeroClip = { id: string; title: string; src: string; poster?: string };
type Slot = { index: number; token: number };
type Reel = { active: Slot; standby: Slot | null; phase: "idle" | "waiting" | "fading"; manual: boolean };

const INTERVAL_MS = 8000;
const FADE_MS = 1500;

function findNext(count: number, from: number, step: number, failed: Set<number>, exclude = from) {
  for (let i = 1; i <= count; i++) {
    const index = (from + step * i + count * i) % count;
    if (index !== exclude && !failed.has(index)) return index;
  }
  return null;
}

function VideoLayer({ clip, slot, stage, visible, running, onReady, onFailed, onBlocked, onFadeEnd }: {
  clip: HeroClip;
  slot: Slot;
  stage: "active" | "standby";
  visible: boolean;
  running: boolean;
  onReady: (token: number) => void;
  onFailed: (index: number) => void;
  onBlocked: () => void;
  onFadeEnd: (token: number) => void;
}) {
  const back = useRef<HTMLVideoElement>(null);
  const front = useRef<HTMLVideoElement>(null);
  const notified = useRef(false);

  const checkReady = () => {
    if (notified.current) return;
    const b = back.current, f = front.current;
    // Keep the current layer on screen until both copies have actually decoded a frame.
    if (b && f && b.readyState >= 2 && f.readyState >= 2 && b.videoWidth && f.videoWidth) {
      notified.current = true;
      onReady(slot.token);
    }
  };

  const synchronize = () => {
    const b = back.current, f = front.current;
    if (b && f && b.readyState >= 2 && !b.seeking && Math.abs(b.currentTime - f.currentTime) > 0.2) {
      try { b.currentTime = f.currentTime; } catch { /* A frame may still be loading. */ }
    }
  };

  useEffect(() => {
    const b = back.current, f = front.current;
    if (!b || !f) return;
    let current = true;
    if (running) {
      b.play().catch(() => {});
      f.play().catch((error: unknown) => {
        if (current && stage === "active" && error instanceof DOMException && error.name === "NotAllowedError") onBlocked();
      });
    } else {
      b.pause();
      f.pause();
    }
    return () => { current = false; };
  }, [running, stage, onBlocked]);

  return (
    <div
      className="heroFilmLayer"
      data-stage={stage}
      data-visible={visible ? "true" : "false"}
      data-clip={clip.id}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && stage === "standby" && visible) onFadeEnd(slot.token);
      }}
      aria-hidden="true"
    >
      <video
        ref={back}
        className="heroFilmBackdrop"
        src={clip.src}
        poster={clip.poster}
        muted loop playsInline preload="auto"
        onLoadedData={checkReady} onCanPlay={checkReady} onPlaying={checkReady}
        onError={() => onFailed(slot.index)}
      />
      <video
        ref={front}
        className="heroFilmSharp"
        src={clip.src}
        poster={clip.poster}
        muted loop playsInline preload="auto"
        onLoadedData={checkReady} onCanPlay={checkReady} onPlaying={checkReady}
        onTimeUpdate={synchronize} onSeeked={synchronize}
        onError={() => onFailed(slot.index)}
      />
    </div>
  );
}

export default function HeroVideoCrossfade({ clips, controlsClass, titleClass, buttonsClass }: {
  clips: HeroClip[];
  controlsClass: string;
  titleClass: string;
  buttonsClass: string;
}) {
  const [reel, setReel] = useState<Reel>(() => ({
    active: { index: 0, token: 0 },
    standby: clips.length > 1 ? { index: 1, token: 1 } : null,
    phase: "idle",
    manual: false,
  }));
  const [ready, setReady] = useState<Set<number>>(() => new Set());
  const [failed, setFailed] = useState<Set<number>>(() => new Set());
  const [playing, setPlaying] = useState(false);
  const nextToken = useRef(2);
  const nextDue = useRef<number | null>(null);

  const onReady = useCallback((token: number) => {
    setReady((previous) => previous.has(token) ? previous : new Set([...previous, token]));
  }, []);
  const onFailed = useCallback((index: number) => {
    setFailed((previous) => previous.has(index) ? previous : new Set([...previous, index]));
  }, []);
  const onBlocked = useCallback(() => setPlaying(false), []);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPlaying(!motion.matches);
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, []);

  // If a candidate cannot load, leave the visible clip intact and try another
  // clip from the same reel. Never fade to a broken / empty video.
  useEffect(() => {
    if (reel.standby && failed.has(reel.standby.index)) {
      const index = findNext(clips.length, reel.standby.index, 1, failed, reel.active.index);
      const standby = index === null ? null : { index, token: nextToken.current++ };
      setReel((current) => current.standby?.token !== reel.standby?.token ? current : {
        ...current, standby, phase: standby && current.phase !== "idle" ? "waiting" : "idle",
      });
    } else if (failed.has(reel.active.index) && reel.standby && reel.phase === "idle") {
      setReel((current) => ({ ...current, phase: "waiting", manual: true }));
    }
  }, [failed, reel, clips.length]);

  // The clock is measured start-to-start (not from the end of each clip/fade).
  // If a next frame is delayed, the current clip loops rather than showing black.
  useEffect(() => {
    if (!playing) { nextDue.current = null; return; }
    if (reel.phase !== "idle" || !reel.standby || !ready.has(reel.active.token)) return;
    if (nextDue.current === null) nextDue.current = performance.now() + INTERVAL_MS;
    const timer = window.setTimeout(() => {
      setReel((current) => current.phase === "idle" && current.standby
        ? { ...current, phase: "waiting", manual: false } : current);
    }, Math.max(0, nextDue.current - performance.now()));
    return () => window.clearTimeout(timer);
  }, [playing, reel, ready]);

  useEffect(() => {
    if (reel.phase !== "waiting" || !reel.standby || !ready.has(reel.standby.token) || failed.has(reel.standby.index)) return;
    // Two frames ensure the hidden preloaded layer is painted before changing opacity.
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => {
        nextDue.current = playing ? performance.now() + INTERVAL_MS : null;
        setReel((current) => current.phase === "waiting" && current.standby?.token === reel.standby?.token
          ? { ...current, phase: "fading" } : current);
      });
    });
    return () => { window.cancelAnimationFrame(first); window.cancelAnimationFrame(second); };
  }, [reel, ready, failed, playing]);

  const finish = useCallback((token: number) => {
    if (reel.phase !== "fading" || reel.standby?.token !== token) return;
    const active = reel.standby;
    const index = findNext(clips.length, active.index, 1, failed);
    const standby = index === null ? null : { index, token: nextToken.current++ };
    setReel((current) => current.phase === "fading" && current.standby?.token === token
      ? { active, standby, phase: "idle", manual: false } : current);
    setReady((previous) => new Set(previous.has(token) ? [token] : []));
  }, [reel, clips.length, failed]);

  useEffect(() => {
    if (reel.phase !== "fading" || !reel.standby) return;
    const token = reel.standby.token;
    // Transitionend is the normal completion path. The fallback also keeps
    // both layers mounted for the full fade when a browser suppresses that event.
    const timer = window.setTimeout(() => finish(token), FADE_MS + 150);
    return () => window.clearTimeout(timer);
  }, [reel, finish]);

  const move = (step: number) => {
    if (reel.phase === "fading") return;
    const index = findNext(clips.length, reel.active.index, step, failed);
    if (index === null) return;
    const standby = reel.standby?.index === index ? reel.standby : { index, token: nextToken.current++ };
    nextDue.current = null;
    setReel({ ...reel, standby, phase: "waiting", manual: true });
  };
  const toggle = () => {
    if (playing) {
      nextDue.current = null;
      setPlaying(false);
      setReel((current) => current.phase === "waiting" && !current.manual ? { ...current, phase: "idle" } : current);
    } else {
      setPlaying(true);
    }
  };
  const currentClip = clips[reel.active.index];
  const currentTitle = reel.phase === "fading" && reel.standby ? clips[reel.standby.index]?.title : currentClip?.title;
  if (!currentClip) return null;

  return (
    <>
      <div className="heroFilmStack" aria-hidden="true" data-interval-ms={INTERVAL_MS} data-fade-ms={FADE_MS} data-phase={reel.phase}>
        {[reel.active, ...(reel.standby ? [reel.standby] : [])].map((slot) => {
          const clip = clips[slot.index];
          if (!clip) return null;
          const isActive = slot.token === reel.active.token;
          return <VideoLayer key={slot.token} clip={clip} slot={slot}
            stage={isActive ? "active" : "standby"}
            visible={isActive ? ready.has(slot.token) : reel.phase === "fading"}
            running={playing && (isActive || reel.phase !== "idle")}
            onReady={onReady} onFailed={onFailed} onBlocked={onBlocked} onFadeEnd={finish}
          />;
        })}
      </div>
      <div className={controlsClass} role="group" aria-label="Showcase video controls">
        <div className={titleClass}>
          <small>SHOWCASE</small>
          <span>{currentTitle}</span>
        </div>
        <div className={buttonsClass}>
          {clips.length > 1 && <button type="button" onClick={() => move(-1)} disabled={reel.phase === "fading"} aria-label="Previous showcase video">‹</button>}
          <button type="button" onClick={toggle} aria-label={playing ? "Pause showcase video" : "Play showcase video"}>{playing ? "Ⅱ" : "▶"}</button>
          {clips.length > 1 && <button type="button" onClick={() => move(1)} disabled={reel.phase === "fading"} aria-label="Next showcase video">›</button>}
        </div>
      </div>
    </>
  );
}
