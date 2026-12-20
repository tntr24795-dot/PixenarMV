// A Studio reference is a prompt-addressable reference, not necessarily a
// start frame. Preserve multimodal references and the selected paid resolution.
export type RenderReference = { uri: string; type: "image" | "video" | "audio" };
export type RenderInput = {
  generationId: string;
  model: string;
  prompt: string;
  duration: number;
  aspectRatio: string;
  resolution: string;
  references?: RenderReference[];
};

function pixelRatio(aspectRatio: string, resolution: string) {
  const portrait = aspectRatio === "9:16";
  if (resolution === "480p") return portrait ? "480:854" : "854:480";
  if (resolution === "1080p") return portrait ? "1080:1920" : "1920:1080";
  return portrait ? "720:1280" : "1280:720";
}

export function buildRunwayPayload(input: RenderInput, providerModel: string) {
  const promptText = input.prompt.slice(0, input.model === "runway-4-5" ? 1000 : 3500);
  const images=(input.references ?? []).filter(r=>r.type==="image").map(r=>({uri:r.uri}));
  const videos=(input.references ?? []).filter(r=>r.type==="video").map(r=>({type:"video" as const,uri:r.uri}));
  const audio=(input.references ?? []).filter(r=>r.type==="audio").map(r=>({type:"audio" as const,uri:r.uri}));

  if (input.model === "grok-imagine-1-5") {
    return {
      model: providerModel,
      promptText,
      duration: input.duration,
      ratio: input.aspectRatio === "9:16" ? "9:16" : "16:9",
      resolution: input.resolution,
      ...(images.length ? { references: images } : {}),
      ...(audio.length ? { referenceAudio: audio } : {}),
    };
  }

  if (input.model === "seedance-2-5") {
    return {
      model: providerModel,
      promptText,
      duration: input.duration,
      ratio: pixelRatio(input.aspectRatio, input.resolution),
      audio: true,
      ...(images.length ? { references: images } : {}),
      ...(videos.length ? { referenceVideos: videos } : {}),
      ...(audio.length ? { referenceAudio: audio } : {}),
    };
  }

  if (input.model === "seedance-2-0") {
    return {
      model: providerModel,
      promptText,
      duration: input.duration,
      ratio: pixelRatio(input.aspectRatio, input.resolution),
      audio: true,
    };
  }

  const portrait = input.aspectRatio === "9:16";
  const supports1080 = input.model !== "runway-4-5";
  const ratio =
    input.resolution === "480p"
      ? portrait ? "480:832" : "832:480"
      : input.resolution === "1080p" && supports1080
        ? portrait ? "1080:1920" : "1920:1080"
        : portrait ? "720:1280" : "1280:720";

  return { model: providerModel, promptText, duration: input.duration, ratio,
    ...((providerModel === "wan3" || providerModel === "wan3_prime" || providerModel === "happywan" || providerModel === "happywan_prime") ? { audio: true } : {}),
  };
}

