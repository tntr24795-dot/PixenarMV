import "server-only";
import { inspectWan } from "./wan";
import RunwayML from "@runwayml/sdk";
import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";
import { buildNewStudioVideoParams } from "./studio-video-params";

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
  "happywan": "happywan",
  "kling-3-0-pro": "kling3.0_pro",
  "kling-4-5": "kling_4_5",
};

function client() {
  const apiKey = process.env.RUNWAYML_API_SECRET;
  if (!apiKey) throw new Error("RUNWAYML_API_SECRET is not configured.");
  return new RunwayML({ apiKey, maxRetries: 0 });
}

function pixelRatio(aspectRatio: string, resolution: string) {
  if (aspectRatio==="1:1") return resolution==="480p"?"640:640":resolution==="1080p"?"1440:1440":"960:960";
  const portrait = aspectRatio === "9:16";
  if (resolution === "480p") return portrait ? "480:854" : "854:480";
  if (resolution === "1080p") return portrait ? "1080:1920" : "1920:1080";
  return portrait ? "720:1280" : "1280:720";
}

function runwayParams(input: RenderInput, providerModel: string) {
  const promptText = input.prompt;
  const images=(input.references ?? []).filter(r=>r.type==="image").map(r=>({uri:r.uri}));
  const videos=(input.references ?? []).filter(r=>r.type==="video").map(r=>({type:"video" as const,uri:r.uri}));
  const audio=(input.references ?? []).filter(r=>r.type==="audio").map(r=>({type:"audio" as const,uri:r.uri}));

  if (input.model === "grok-imagine-1-5") {
    return {
      model: providerModel,
      promptText,
      duration: input.duration,
      ratio: input.aspectRatio,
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

  return { model: providerModel, promptText, duration: input.duration, ratio, ...(images.length ? { references:images } : {}) };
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
      `Return the finished video file. Scene: ${input.prompt}`,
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
      prompt: input.prompt,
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
  const params = buildNewStudioVideoParams(input) ?? runwayParams(input, providerModel);
  const options = {idempotencyKey: `pixenar-${input.generationId}`};
  const task = "promptImage" in params
    ? await client().imageToVideo.create(params as never, options)
    : input.model === "runway-4-5" && input.references?.length
    ? await client().imageToVideo.create({model:providerModel,promptText:input.prompt,duration:input.duration,ratio:pixelRatio(input.aspectRatio,input.resolution),promptImage:input.references[0].uri} as never,options)
    : await client().textToVideo.create(params as never, options);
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
