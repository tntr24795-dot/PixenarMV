import "server-only";
import { inspectWan } from "./wan";
import RunwayML from "@runwayml/sdk";
import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";

import { FAMILY_TIERS, isFamilyStudioModel } from "../family-video-pricing";
import { buildRunwayPayload, type RenderInput } from "./runway-payload";
export type { RenderInput, RenderReference } from "./runway-payload";

export type ProviderState = {
  status: "queued" | "processing" | "succeeded" | "failed";
  progress: number;
  outputUrl?: string;
  outputBase64?: string;
  outputMediaType?: string;
  error?: string;
  providerStatus: string;
  refundable?: boolean;
};

const gatewayModels: Record<string,string> = {
  "veo-3-1-fast": "google/veo-3.1-fast-generate-001",
};
const gatewayLanguageModels: Record<string,string> = {
  "gemini-omni-flash": "google/gemini-omni-flash-preview",
};

const providerModels: Record<string, string> = {
  "runway-4-5": "gen4.5",
  "wan-3-0": "wan3",
  "wan-3-0-prime": "wan3_prime",
  "grok-imagine-1-5": "grok_imagine_1_5",
  "seedance-2-0": "seedance2",
  "seedance-2-5": "seedance2_5",
  ...Object.fromEntries(FAMILY_TIERS.map(t => [t[1], t[2]])),
};

function client() {
  const apiKey = process.env.RUNWAYML_API_SECRET;
  if (!apiKey) throw new Error("RUNWAYML_API_SECRET is not configured.");
  return new RunwayML({ apiKey, maxRetries: 0 });
}

export function hasVideoProviderConfiguration(model = "runway-4-5") {
  if (gatewayModels[model] || gatewayLanguageModels[model]) {
    return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
  }
  return Boolean(providerModels[model] && process.env.RUNWAYML_API_SECRET);
}

export async function generateGeminiOmniVideo(input: RenderInput): Promise<ProviderState> {
  const modelId = gatewayLanguageModels[input.model];
  if (!modelId) throw new Error("Unsupported Gemini Omni model.");
  if (input.resolution !== "720p") throw new Error("Gemini Omni phase one supports 720p only.");
  if (input.duration < 3 || input.duration > 10) throw new Error("Gemini Omni duration must be 3 to 10 seconds.");
  if ((input.references ?? []).length) throw new Error("Gemini Omni references are not enabled in phase one.");

  const result = await generateText({
    model: modelId,
    prompt:
      `Generate a ${input.duration}-second 720p ${input.aspectRatio === "9:16" ? "9:16 vertical" : "16:9 landscape"} video. ` +
      `Return the finished video file. Scene: ${input.prompt.slice(0, 3500)}`,
    maxRetries: 1,
    timeout: 240000,
  });
  const file = result.files.find((item) => item.mediaType?.startsWith("video/"));
  if (!file) {
    return {status:"failed",progress:0,error:"Gemini Omni completed without a video file.",providerStatus:"NO_VIDEO_FILE",refundable:true};
  }
  return {
    status:"succeeded",
    progress:100,
    providerStatus:"COMPLETED",
    outputBase64:file.base64,
    outputMediaType:file.mediaType || "video/mp4",
  };
}

export async function submitVideo(input: RenderInput) {
  const gatewayModelId = gatewayModels[input.model];
  if (gatewayModelId) {
    if (![4, 6, 8].includes(input.duration)) throw new Error("Veo duration must be 4, 6 or 8 seconds.");
    const model = gateway.videoModel(gatewayModelId);
    if (!model.doStart || !model.doStatus) {
      throw new Error("AI Gateway model does not support asynchronous video generation.");
    }
    const started = await model.doStart({
      n: 1,
      fps: undefined,
      seed: undefined,
      image: undefined,
      frameImages: undefined,
      inputReferences: undefined,
      providerOptions: {},
      prompt: input.prompt.slice(0,3500),
      duration: input.duration,
      aspectRatio: input.aspectRatio === "9:16" ? "9:16" : "16:9",
      // Gateway uses a landscape resolution preset; aspectRatio controls orientation.
      resolution: "1280x720",
      generateAudio: false,
    });
    const taskId = Buffer.from(JSON.stringify(started.operation)).toString("base64url");
    return { taskId: `gateway:${input.model}:${taskId}`, providerStatus: "PENDING" };
  }
  const providerModel = providerModels[input.model];
  if (!providerModel) throw new Error(`Unsupported provider model: ${input.model}`);
  const body = buildRunwayPayload(input, providerModel);
  const options = { idempotencyKey: `pixenar-${input.generationId}` };
  const runway = client();
  const imageMode = isFamilyStudioModel(input.model) && Object.hasOwn(body, "promptImage");
  const task = imageMode
    ? await runway.imageToVideo.create(body as never, options)
    : await runway.textToVideo.create(body as never, options);
  return { taskId: task.id, providerStatus: "PENDING" };
}

export async function inspectVideo(taskId: string, provider = "runway"): Promise<ProviderState> {
  if (provider === "gateway") {
    const [, modelId, encoded] = taskId.split(":", 3);
    const gatewayModelId = gatewayModels[modelId];
    if (!gatewayModelId || !encoded) throw new Error("Invalid AI Gateway task handle.");
    const operation = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    const model = gateway.videoModel(gatewayModelId);
    if (!model.doStatus) {
      throw new Error("AI Gateway model does not support video status polling.");
    }
    const state = await model.doStatus({ operation });
    if (state.status === "completed") {
      const video = state.videos?.find((item) => item.type === "url" || item.type === "base64");
      return video
        ? { status:"succeeded",progress:100,providerStatus:"COMPLETED",...(video.type === "url" ? {outputUrl:video.url} : {outputBase64:video.data,outputMediaType:video.mediaType}) }
        : { status:"failed",progress:0,error:"AI Gateway completed without a downloadable video URL.",providerStatus:"COMPLETED",refundable:false };
    }
    if (state.status === "error") {
      return { status:"failed",progress:0,error:state.error || "AI Gateway video generation failed.",providerStatus:"FAILED",refundable:true };
    }
    return { status:"processing",progress:20,providerStatus:String(state.status).toUpperCase() };
  }
  if (provider === "alibaba") return { ...await inspectWan(taskId), refundable: false };
  const task = await client().tasks.retrieve(taskId);
  if (task.status === "SUCCEEDED") {
    return { status:"succeeded",progress:100,outputUrl:task.output[0],providerStatus:task.status };
  }
  if (task.status === "FAILED" || task.status === "CANCELLED") {
    return {
      status:"failed",progress:0,
      error: task.status === "FAILED" ? task.failure : "Provider task was cancelled.",
      providerStatus:task.status,
      refundable: task.status === "CANCELLED" || (typeof task.failureCode === "string" && !task.failureCode.startsWith("SAFETY.INPUT.")),
    };
  }
  return {
    status: task.status === "RUNNING" ? "processing" : "queued",
    progress: task.status === "RUNNING" ? Math.max(5, Math.min(99, Math.round(task.progress * 100))) : 5,
    providerStatus: task.status,
  };
}
