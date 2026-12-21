"use client";

import { useMemo } from "react";
import type { ShowcaseTemplate } from "@/lib/showcase";
import HeroVideoCrossfade from "@/components/HeroVideoCrossfade";

export default function HeroShowcasePreview({items}:{items:ShowcaseTemplate[]}) {
  const clips = useMemo(() => items.flatMap((item) => item.videoSrc
    ? [{ id: item.slug, title: item.title, src: item.videoSrc, poster: item.thumbnailSrc }]
    : []), [items]);
  const poster = !clips.length ? items.find((item) => item.thumbnailSrc)?.thumbnailSrc : undefined;

  return (
    <div className="heroReel">
      {clips.length > 0 ? (
        <HeroVideoCrossfade clips={clips} controlsClass="heroReelControls"
          titleClass="heroReelTitle" buttonsClass="heroReelButtons" />
      ) : poster ? <img className="heroReelVideo" src={poster} alt="" /> : null}
      <div className="heroReelShade" aria-hidden="true" />
    </div>
  );
}
