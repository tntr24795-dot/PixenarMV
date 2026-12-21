import type { TextToVideoCreateParams } from "@runwayml/sdk/resources/text-to-video";
import { providerApiCost } from "../pricing";

type StudioInput = {
  model: string;
  prompt: string;
  duration: number;
  aspectRatio: string;
  resolution: string;
  references?: readonly unknown[];
};

// Both new models use Runway text-to-video and explicitly include native audio.
// The server validates the same duration/resolution rules used for credit quotes.
export function buildNewStudioVideoParams(input: StudioInput): TextToVideoCreateParams | null {
  if (input.model !== "happywan" && input.model !== "kling-3-0-pro") return null;
  providerApiCost(input.model, input.duration, input.resolution);
  if (input.references?.length) throw new Error("References are not enabled for this model.");
  const portrait = input.aspectRatio === "9:16";
  const promptText = input.prompt.slice(0, input.model === "kling-3-0-pro" ? 2500 : 3500).trim();
  if (promptText.length < 3) throw new Error("A scene prompt is required.");
  if (input.model === "happywan") {
    const ratio = input.resolution === "1080p"
      ? portrait ? "1080:1920" : "1920:1080"
      : portrait ? "720:1280" : "1280:720";
    return { model: "happywan", promptText, duration: input.duration, ratio, audio: true };
  }
  return {
    model: "kling3.0_pro", promptText, duration: input.duration,
    ratio: portrait ? "1080:1920" : "1920:1080", audio: true,
  };
}
