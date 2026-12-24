import { promptLimit, aspectOptions } from "../video-inputs";
import { providerApiCost } from "../pricing";

type StudioInput = {
  model: string;
  prompt: string;
  duration: number;
  aspectRatio: string;
  resolution: string;
  references?: readonly {uri:string;type:string}[];
};

// The existing lockfile predates these model IDs. Describe the verified
// provider payload locally rather than upgrade the shared SDK for every model.
type KlingPromptImage = string | {uri:string;position:"first"|"last"}[];
type NewStudioParams = {
  promptText: string;
  duration: number;
} & (
  { model: "happywan"; ratio: "1280:720" | "720:1280" | "1920:1080" | "1080:1920"; audio: true; references?: {uri:string}[] } |
  { model: "kling3.0_pro"; ratio: "1920:1080" | "1080:1920" | "1440:1440"; audio: true } |
  { model: "kling_4_5"; ratio: "1920:1080" | "1080:1920" | "1440:1440" } |
  { model: "kling3.0_pro"; promptImage: KlingPromptImage; audio: true } |
  { model: "kling_4_5"; promptImage: KlingPromptImage; ratio: "auto_1080p" }
);

// These models support native audio (always on for Kling 4.5).
// The server validates the same duration/resolution rules used for credit quotes.
export function buildNewStudioVideoParams(input: StudioInput): NewStudioParams | null {
  if (input.model !== "happywan" && input.model !== "kling-3-0-pro" && input.model !== "kling-4-5") return null;
  const refs = input.references ?? [];
  if (refs.some(ref=>ref.type!=="image" || !ref.uri)) throw new Error("Unsupported reference usage.");
  providerApiCost(input.model, input.duration, input.resolution, {imageCount:refs.length});
  const portrait = input.aspectRatio === "9:16";
  const promptText = input.prompt.trim();
  if(promptText.length>promptLimit(input.model)) throw new Error("Prompt exceeds model limit.");
  if(!aspectOptions(input.model).includes(input.aspectRatio)) throw new Error("Unsupported aspect ratio.");
  if (promptText.length < 3) throw new Error("A scene prompt is required.");
  if (input.model === "happywan") {
    const ratio = input.resolution === "1080p"
      ? portrait ? "1080:1920" : "1920:1080"
      : portrait ? "720:1280" : "1280:720";
    return { model: "happywan", promptText, duration: input.duration, ratio, audio: true, ...(input.references?.length ? {references:input.references.map(ref=>({uri:ref.uri}))}: {}) };
  }
  if (refs.length) {
    const promptImage: KlingPromptImage = refs.length === 1 ? refs[0].uri : [{uri:refs[0].uri,position:"first"},{uri:refs[1].uri,position:"last"}];
    return input.model === "kling-4-5"
      ? {model:"kling_4_5",promptText,duration:input.duration,ratio:"auto_1080p",promptImage}
      : {model:"kling3.0_pro",promptText,duration:input.duration,audio:true,promptImage};
  }
  // Kling 4.5 audio is always on; omit audio and draft mode for direct 1080p generation.
  if (input.model === "kling-4-5") {
    return { model: "kling_4_5", promptText, duration: input.duration, ratio: input.aspectRatio==="1:1" ? "1440:1440" : portrait ? "1080:1920" : "1920:1080" };
  }
  return {
    model: "kling3.0_pro", promptText, duration: input.duration,
    ratio: input.aspectRatio==="1:1" ? "1440:1440" : portrait ? "1080:1920" : "1920:1080", audio: true,
  };
}
