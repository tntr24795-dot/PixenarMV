"use client";
import { PRICING_VERSION } from "@/lib/pricing";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { renderBlockReason, renderRequestError } from "@/lib/render-feedback";
import { creditsFor, videoModels } from "@/lib/models";
import { createClient } from "@/lib/supabase/client";
import { mainSiteUrl } from "@/lib/brand-links";
import type { ShowcaseTemplate } from "@/lib/showcase";
import { VIDEO_ASPECTS, aspectOptions, imageLimit, musicVideoImageSelection, promptLimit, referenceError } from "@/lib/video-inputs";
import ReferenceInputs, { type ReferenceAsset } from "@/components/reference-inputs";

type Mode = "film" | "music-video";
type InitialTemplate = Pick<ShowcaseTemplate, "slug" | "title" | "prompt" | "style" | "aspectRatio" | "modelId">;
type Scene = {
  id?: string;
  n: number;
  title: string;
  duration: number;
  prompt: string;
  status?: string;
  cameraDirection?: string | null;
  modelId?: string | null;
};
type InitialProject = {
  id: string;
  title: string;
  kind: string;
  status?: string | null;
  concept?: string | null;
  aspect_ratio?: string | null;
  storyboard?: {
    style?: string;
    aspect_ratio?: string;
    voiceover_status?: string;
  } | null;
  song_analysis: {
    sections?: { name: string; start: number; end: number }[];
  } | null;
  scenes: {
    id: string;
    position: number;
    title: string | null;
    duration_seconds: number;
    prompt: string;
    status: string;
    camera_direction?: string | null;
    model?: string | null;
  }[];
};
const filmScenes: Scene[] = [
  {
    n: 1,
    title: "The arrival",
    duration: 8,
    prompt:
      "Wide establishing shot. A lone car enters a rain-soaked city at midnight, cinematic reflections, slow dolly forward.",
  },
  {
    n: 2,
    title: "A familiar face",
    duration: 10,
    prompt:
      "Close-up of the lead character inside a quiet laundromat, soft practical lighting, restrained emotion.",
  },
  {
    n: 3,
    title: "The unanswered call",
    duration: 8,
    prompt:
      "Insert shot of a phone vibrating beside a paper coffee cup. The character hesitates before reaching for it.",
  },
];

export default function CreateStudio({
  initialMode = "film",
  initialProject,
  initialTemplate,
  initialReferenceAssets = [],
  configuredModelIds = [],
  voiceConfigured = false,
}: {
  configuredModelIds?: string[];
  voiceConfigured?: boolean;
  initialMode?: Mode;
  initialProject?: InitialProject;
  initialTemplate?: InitialTemplate;
  initialReferenceAssets?: ReferenceAsset[];
}) {
  const [mode, setMode] = useState<Mode>(
    initialProject
      ? initialProject.kind === "music_video"
        ? "music-video"
        : "film"
      : initialMode,
  );
  const firstScene = initialProject?.scenes[0];
  const initialModel =
    videoModels.find(m => m.id === (firstScene?.model ?? initialTemplate?.modelId)) ??
    videoModels.find(m => m.id === "runway-4-5")!;
  const initialDuration = firstScene?.duration_seconds ?? 8;
  const [modelId, setModelId] = useState(initialModel.id);
  const [duration, setDuration] = useState(initialModel.durations.includes(initialDuration) ? initialDuration : initialModel.durations[0]);
  const [resolution, setResolution] = useState(initialModel.resolutions?.includes("720p") ? "720p" : initialModel.resolutions?.[0] ?? "720p");
  const [selected, setSelected] = useState(1);
  const [title, setTitle] = useState(
    initialProject?.title ?? initialTemplate?.title ?? "Untitled project",
  );
  const [projectId, setProjectId] = useState<string | undefined>(
    initialProject?.id,
  );
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [analysisSections, setAnalysisSections] = useState<
    { name: string; start: number; end: number }[]
  >(initialProject?.song_analysis?.sections ?? []);
  const [story, setStory] = useState(initialProject?.concept ?? initialTemplate?.prompt ?? "");
  const [storyStyle, setStoryStyle] = useState(initialProject?.storyboard?.style ?? initialTemplate?.style ?? "cinematic-realism");
  const [aspectRatio, setAspectRatio] = useState<string>(initialProject?.aspect_ratio ?? initialProject?.storyboard?.aspect_ratio ?? initialTemplate?.aspectRatio ?? "9:16");
  const [buildingStory, setBuildingStory] = useState(false);
  const [generatingVoices, setGeneratingVoices] = useState(false);
  const [voicesReady, setVoicesReady] = useState(initialProject?.storyboard?.voiceover_status === "ready" || initialProject?.storyboard?.voiceover_status === "not_required");
  const [dramaReady, setDramaReady] = useState(
    Boolean(initialProject?.kind === "short_film" && initialProject.scenes.length),
  );
  const [scenes, setScenes] = useState<Scene[]>(
    initialProject?.scenes.length
      ? initialProject.scenes.map((scene) => ({
          id: scene.id,
          n: scene.position + 1,
          title: scene.title ?? `Scene ${scene.position + 1}`,
          duration: scene.duration_seconds,
          prompt: scene.prompt,
          status: scene.status,
          cameraDirection: scene.camera_direction,
          modelId: scene.model,
        }))
      : filmScenes,
  );
  const [generating, setGenerating] = useState(false);
  const submittingRender = useRef(false);
  const [availableCredits, setAvailableCredits] = useState<number | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [renderFeedback, setRenderFeedback] = useState<{ scene: number; kind: "pending" | "success" | "error"; message: string } | null>(null);
  async function refreshBalance() {
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setAvailableCredits(null); setIsAdmin(false); return; }
      const [{ data, error }, { data: profile, error: profileError }] = await Promise.all([
        supabase.from("credit_wallets").select("balance,reserved").eq("user_id", user.id).maybeSingle(),
        supabase.from("profiles").select("role").eq("user_id", user.id).maybeSingle(),
      ]);
      setIsAdmin(!profileError && profile?.role === "admin");
      setAvailableCredits(error || !data ? null : Math.max(0, Number(data.balance) - Number(data.reserved)));
    } catch {
      setAvailableCredits(null);
      setIsAdmin(false);
    }
  }
  useEffect(() => {
    void refreshBalance();
    const refresh = () => { void refreshBalance(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const [exporting, setExporting] = useState(false);
  const [referenceAssets, setReferenceAssets] = useState<ReferenceAsset[]>(initialReferenceAssets);
  const [musicReferenceSelection, setMusicReferenceSelection] = useState<Record<string, string[]>>({});
  const model = videoModels.find((m) => m.id === modelId)!;
  const currentScene = scenes[selected - 1] ?? scenes[0];
  const currentReferences = referenceAssets.filter((asset) => asset.scene_id === currentScene.id);
  const musicMode = mode === "music-video";
  const savedImageIds = currentReferences.filter(asset => asset.kind === "reference_image").map(asset => asset.id);
  const modelImageLimit = imageLimit(modelId, resolution);
  const musicSelection = musicVideoImageSelection(savedImageIds, currentScene.id ? musicReferenceSelection[currentScene.id] : undefined, modelImageLimit);
  const activeReferences = musicMode
    ? currentReferences.filter(asset => asset.kind !== "reference_image" || musicSelection.ids.includes(asset.id))
    : currentReferences;
  function chooseMusicReferences(ids: string[]) {
    if (currentScene.id) setMusicReferenceSelection(previous => ({ ...previous, [currentScene.id!]: ids }));
  }
  const [referenceUploading, setReferenceUploading] = useState(false);
  const referenceUsage = {
    imageCount: activeReferences.filter((asset) => asset.kind === "reference_image").length,
    audioCount: activeReferences.filter((asset) => asset.kind === "reference_audio").length,
    videoSeconds: activeReferences
      .filter((asset) => asset.kind === "reference_video")
      .reduce((sum, asset) => sum + Number(asset.duration_seconds || 0), 0),
  };
  const selectionError = musicMode && musicSelection.needsSelection
    ? modelImageLimit > 0
      ? `Choose up to ${modelImageLimit} saved image${modelImageLimit === 1 ? "" : "s"} to use, or choose Text only. The other images will remain saved.`
      : "This model does not accept images. Choose a compatible model or select Text only."
    : "";
  const klingImageError = musicMode && ["kling-3-0-pro", "kling-4-5"].includes(modelId)
    && activeReferences.some(asset => asset.kind === "reference_image" && !["image/jpeg", "image/png"].includes(asset.mime_type || ""))
    ? "Choose JPG or PNG reference images for Kling." : "";
  const refError=selectionError || klingImageError || referenceError(modelId,resolution,referenceUsage.imageCount,referenceUsage.audioCount,activeReferences.filter(asset=>asset.kind==="reference_video").length);
  const validAspects=aspectOptions(modelId,referenceUsage.imageCount);
  const ratioError=!validAspects.includes(aspectRatio);
  const promptError=currentScene.prompt.length>promptLimit(modelId);
  const estimatedSceneCredits = creditsFor(modelId, duration, resolution, referenceUsage);
  const generationBlock = renderBlockReason({
    refError, ratioError, promptError: promptError || currentScene.prompt.trim().length < 3,
    configured: configuredModelIds.includes(modelId), cost: estimatedSceneCredits,
  });
  const insufficientCredits = !isAdmin && availableCredits !== null && estimatedSceneCredits > availableCredits;
  const visibleRenderFeedback = renderFeedback?.scene === selected ? renderFeedback : null;
  const total = useMemo(
    () =>
      scenes.reduce(
        (sum, scene) =>
          sum +
          creditsFor(
            modelId,
            model.durations.includes(scene.duration)
              ? scene.duration
              : model.durations[0],
            resolution,
          ),
        0,
      ),
    [modelId, model, scenes, resolution],
  );
  function chooseModel(id: string, requestedDuration = duration) {
    const next = videoModels.find((m) => m.id === id)!;
    setModelId(id);
    if (
      !next.resolutions?.includes(resolution) ||
      (id === "grok-imagine-1-5" && resolution === "1080p" && currentReferences.some((asset) => asset.kind === "reference_image"))
    ) setResolution(next.resolutions?.includes("720p") ? "720p" : next.resolutions?.[0] ?? "720p");
    const nextDuration = next.durations.includes(requestedDuration) ? requestedDuration : requestedDuration > next.durations[next.durations.length - 1] ? next.durations[next.durations.length - 1] : next.durations[0];
    setDuration(nextDuration);
    return nextDuration;
  }
  async function ensureProject() {
    if (projectId) return projectId;
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, type: mode, aspectRatio }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to create project");
    setProjectId(data.id);
    return data.id as string;
  }
  async function uploadAudio(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const extensions = ["mp3", "wav", "m4a", "flac"];
    if (!extensions.includes(file.name.split(".").pop()?.toLowerCase() || "")) {
      setNotice("Please choose an MP3, WAV, M4A or FLAC file.");
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setNotice("Audio must be smaller than 500 MB.");
      return;
    }
    setUploading(true);
    setNotice("Creating project…");
    try {
      const id = await ensureProject();
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const path = `${user.id}/${id}/${crypto.randomUUID()}-${safe}`;
      setNotice("Uploading securely…");
      const { error: uploadError } = await supabase.storage
        .from("source-media")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { error: assetError } = await supabase
        .from("project_assets")
        .insert({
          project_id: id,
          user_id: user.id,
          kind: "audio",
          storage_path: path,
          mime_type: file.type,
          size_bytes: file.size,
        });
      if (assetError) throw assetError;
      const { error: updateError } = await supabase
        .from("projects")
        .update({ audio_path: path })
        .eq("id", id);
      if (updateError) throw updateError;
      setNotice("Analyzing song structure and building the storyboard…");
      const audioDuration = await new Promise<number>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () => {
          const value = audio.duration;
          URL.revokeObjectURL(url);
          Number.isFinite(value)
            ? resolve(value)
            : reject(new Error("Unable to read audio duration."));
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Unable to read audio metadata."));
        };
        audio.src = url;
      });
      const analysisResponse = await fetch("/api/song-analysis", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: id, duration: audioDuration }),
      });
      const analysisData = await analysisResponse.json();
      if (!analysisResponse.ok)
        throw new Error(analysisData.error || "Song analysis failed.");
      setScenes(
        analysisData.scenes.map(
          (scene: {
            id: string;
            position: number;
            title: string;
            duration_seconds: number;
            prompt: string;
            status: string;
          }) => ({
            id: scene.id,
            n: scene.position + 1,
            title: scene.title,
            duration: scene.duration_seconds,
            prompt: scene.prompt,
            status: scene.status,
          }),
        ),
      );
      setAnalysisSections(analysisData.analysis.sections);
      setSelected(1);
      setNotice(
        `${file.name} analyzed — ${analysisData.analysis.scene_count} editable scenes ready.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }
  async function buildDramaStoryboard() {
    if (story.trim().length < 40) {
      setNotice("Tell us a little more — use at least 40 characters.");
      return;
    }
    setBuildingStory(true);
    setNotice("Turning your story into editable scenes…");
    try {
      const id = await ensureProject();
      const response = await fetch("/api/storyboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingVersion: PRICING_VERSION,
          projectId: id,
          story,
          style: storyStyle,
          aspectRatio,
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to build the storyboard.");
      setScenes(
        data.scenes.map(
          (scene: {
            id: string;
            position: number;
            title: string;
            duration_seconds: number;
            prompt: string;
            status: string;
          }) => ({
            id: scene.id,
            n: scene.position + 1,
            title: scene.title,
            duration: scene.duration_seconds,
            prompt: scene.prompt,
            status: scene.status,
          }),
        ),
      );
      setSelected(1);
      setDramaReady(true);
      setNotice(
        `${data.storyboard.scene_count} editable drama scenes are ready. Add your cast, review prompts, then render.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Unable to build the storyboard.",
      );
    } finally {
      setBuildingStory(false);
    }
  }
  async function generateDialogueVoices() {
    if (!projectId) {
      setNotice("Build the storyboard before generating dialogue voices.");
      return;
    }
    setGeneratingVoices(true);
    setNotice("Generating character dialogue voices…");
    try {
      const response = await fetch("/api/voice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to generate dialogue voices.");
      setVoicesReady(data.status === "ready" || data.status === "not_required");
      setNotice(
        data.status === "not_required"
          ? "This storyboard has no dialogue to generate."
          : `${data.generated} dialogue voice clips are ready for final export.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Unable to generate dialogue voices.",
      );
    } finally {
      setGeneratingVoices(false);
    }
  }

  function updatePrompt(prompt: string) {
    setScenes((current) =>
      current.map((scene, index) =>
        index === selected - 1 ? { ...scene, prompt } : scene,
      ),
    );
  }
  async function patchScene(values: Record<string, unknown>) {
    if (!currentScene.id) return;
    const response = await fetch("/api/scenes", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sceneId: currentScene.id,
        projectId,
        ...values,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to save scene changes.");
    return data;
  }

  async function saveScenePrompt() {
    try {
      await patchScene({ prompt: currentScene.prompt.trim() });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save scene prompt.");
    }
  }

  async function saveSceneTitle() {
    try {
      const title = currentScene.title.trim();
      if (!title) return;
      await patchScene({ title });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save scene title.");
    }
  }

  async function setSceneCamera(cameraDirection: string) {
    setScenes((current) =>
      current.map((scene, index) =>
        index === selected - 1 ? { ...scene, cameraDirection } : scene,
      ),
    );
    try {
      await patchScene({ cameraDirection });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save camera direction.");
    }
  }

  async function setSceneDuration(nextDuration: number) {
    setDuration(nextDuration);
    setScenes((current) =>
      current.map((scene, index) =>
        index === selected - 1 ? { ...scene, duration: nextDuration } : scene,
      ),
    );
    try {
      await patchScene({ durationSeconds: nextDuration });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save scene duration.");
    }
  }

  async function setSceneModel(nextModelId: string) {
    const nextDuration = chooseModel(nextModelId, currentScene.duration);
    setScenes((current) =>
      current.map((scene, index) =>
        index === selected - 1 ? { ...scene, modelId: nextModelId, duration: nextDuration } : scene,
      ),
    );
    try {
      // Save model and normalized duration together (e.g. 45s HappyWan to 15s Kling).
      await patchScene({ modelId: nextModelId, ...(nextDuration !== currentScene.duration ? { durationSeconds: nextDuration } : {}) });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to save scene model.");
    }
  }

  function selectScene(scene: Scene) {
    if(referenceUploading || generating) return;
    setSelected(scene.n);
    const savedModel = scene.modelId && videoModels.some((item) => item.id === scene.modelId)
      ? scene.modelId
      : modelId;
    chooseModel(savedModel, scene.duration);
  }

  async function deleteCurrentScene() {
    if (!projectId || !currentScene.id) return;
    if (scenes.length <= 1) {
      setNotice("A project must keep at least one scene.");
      return;
    }
    if (!window.confirm(`Delete Scene ${currentScene.n}: ${currentScene.title}?`)) return;
    try {
      const response = await fetch("/api/scenes", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sceneId: currentScene.id, projectId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to delete scene.");
      const remaining = scenes
        .filter((scene) => scene.id !== currentScene.id)
        .map((scene, index) => ({ ...scene, n: index + 1 }));
      setScenes(remaining);
      setSelected(Math.min(selected, remaining.length));
      setNotice("Scene deleted. Timeline timing was rebuilt automatically.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to delete scene.");
    }
  }

  async function addScene() {
    try {
      const id = await ensureProject();
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const n = scenes.length + 1;
      const startSeconds = scenes.reduce((sum, scene) => sum + scene.duration, 0);
      const payload = {
        project_id: id,
        user_id: user.id,
        position: scenes.length,
        start_seconds: startSeconds,
        duration_seconds: 8,
        title: `Scene ${n}`,
        prompt: "Describe the next shot, action, characters, location and camera movement.",
        status: "queued",
      };
      const { data, error } = await supabase
        .from("scenes")
        .insert(payload)
        .select("id,position,title,duration_seconds,prompt,status,camera_direction,model")
        .single();
      if (error) throw error;
      setScenes((current) => [
        ...current,
        {
          id: data.id,
          n: data.position + 1,
          title: data.title ?? `Scene ${n}`,
          duration: data.duration_seconds,
          prompt: data.prompt,
          status: data.status,
          cameraDirection: data.camera_direction,
          modelId: data.model,
        },
      ]);
      setSelected(n);
      setDramaReady(mode === "film" ? true : dramaReady);
      setNotice(`Scene ${n} added and saved.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to add scene.");
    }
  }

  async function saveTitle() {
    if (!projectId) return;
    await createClient()
      .from("projects")
      .update({ title: title.trim() || "Untitled project" })
      .eq("id", projectId);
  }
  async function ensureReferenceTarget() {
      const id = await ensureProject();
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      let sceneId = currentScene.id;
      if (!sceneId) {
        const { data, error } = await supabase
          .from("scenes")
          .insert({
            project_id: id,
            user_id: user.id,
            position: selected - 1,
            title: currentScene.title,
            duration_seconds: duration,
            prompt: currentScene.prompt,
            model: modelId,
            status: "queued",
          })
          .select("id")
          .single();
        if (error) throw error;
        sceneId = data.id;
        setScenes((current) =>
          current.map((scene, index) =>
            index === selected - 1 ? { ...scene, id: sceneId } : scene,
          ),
        );
      }
      return {projectId:id, sceneId:sceneId as string};
  }
  async function generateScene() {
    if (submittingRender.current || referenceUploading) return;
    const sceneNumber = selected;
    if (generationBlock) {
      setRenderFeedback({ scene: sceneNumber, kind: "error", message: generationBlock });
      return;
    }
    submittingRender.current = true;
    setGenerating(true);
    setRenderFeedback({ scene: sceneNumber, kind: "pending", message: "Submitting scene and checking credits…" });
    try {
      const {projectId:id,sceneId}=await ensureReferenceTarget();
      const response = await fetch("/api/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingVersion: PRICING_VERSION,
          projectId: id,
          sceneId,
          modelId,
          resolution,
          duration,
          prompt: currentScene.prompt,
          referenceAssetIds: activeReferences.map((asset) => asset.id),
          aspectRatio,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(renderRequestError(response.status, data?.error, estimatedSceneCredits));
      if (response.status !== 202 || !data?.jobId) throw new Error("Could not confirm the render was queued. Check Review renders before trying again.");
      setScenes(previous => previous.map(scene => scene.n === sceneNumber ? { ...scene, status: "queued", modelId, duration } : scene));
      setRenderFeedback({
        scene: sceneNumber, kind: "success",
        message: data.credits === 0 ? "Scene queued successfully · Admin: no credits reserved. Follow its progress in Review renders." : `Scene queued successfully · ${data.credits ?? estimatedSceneCredits} credits reserved. Follow its progress in Review renders.`,
      });
    } catch (error) {
      setRenderFeedback({
        scene: sceneNumber, kind: "error",
        message: error instanceof Error ? error.message : "Unable to queue scene. Check Review renders before trying again.",
      });
    } finally {
      submittingRender.current = false;
      setGenerating(false);
      void refreshBalance();
    }
  }
  async function exportProject() {
    setExporting(true);
    setNotice("");
    try {
      const id = await ensureProject();
      const response = await fetch("/api/exports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to start final export.");
      window.location.assign("/renders");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to start final export.";
      setNotice(message);
      window.alert(message);
      setExporting(false);
    }
  }
  return (
    <div className="studio">
      <div className="studioBar">
        <a href="/studio" className="back">
          ←
        </a>
        <div className="brand compact">
          <span className="brandMark">P</span>
          <span>
            PIXENAR <span>STUDIO</span>
          </span>
        </div>
        <div className="projectTitle">
          <input
            aria-label="Project title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
          />
          <span>{projectId ? "Saved privately" : "Draft"} · Autosaved</span>
        </div>
        <div className="barActions">
          <a className="homeLink" href={mainSiteUrl}>
            Main website
          </a>
          <button className="ghost" onClick={() => (location.href = "/renders")}>Review renders</button>
          <button className="primary" disabled={exporting} onClick={exportProject}>
            {exporting ? "Preparing…" : "Export"}
          </button>
        </div>
      </div>
      <div className="studioBody">
        <aside className="sceneRail">
          <div className="railHead">
            <div>
              <b>Storyboard</b>
              <span>
                {scenes.length} scenes ·{" "}
                {Math.round(
                  scenes.reduce((sum, scene) => sum + scene.duration, 0),
                )}
                s
              </span>
            </div>
            <button onClick={addScene} aria-label="Add scene">＋</button>
          </div>
          {scenes.map((scene) => (
            <button
              onClick={() => selectScene(scene)}
              className={`sceneItem ${selected === scene.n ? "selected" : ""}`}
              key={scene.n}
            >
              <span className="sceneThumb">
                {scene.n}
                <i>▶</i>
              </span>
              <span>
                <b>{scene.title}</b>
                <small>{scene.duration}s · {scene.status ? scene.status.replaceAll("_", " ") : "draft"}</small>
              </span>
            </button>
          ))}
          <button className="addScene" onClick={addScene}>＋ Add scene</button>
        </aside>
        <section className="canvasArea">
          <div className="modeTabs" role="tablist">
            <button
              onClick={() => setMode("film")}
              className={mode === "film" ? "active" : ""}
              disabled={Boolean(projectId)}
              title={projectId ? "Project type is locked after the project is created." : undefined}
            >
              Short film
            </button>
            <button
              onClick={() => setMode("music-video")}
              className={mode === "music-video" ? "active" : ""}
              disabled={Boolean(projectId)}
              title={projectId ? "Project type is locked after the project is created." : undefined}
            >
              Music video
            </button>
          </div>
          {mode === "music-video" && analysisSections.length ? (
            <div className="analysisReady">
              <span className="analysisIcon">✓</span>
              <p className="eyebrow">SONG ANALYSIS COMPLETE</p>
              <h2>Your full-song storyboard is ready.</h2>
              <p>
                {scenes.length} editable scenes mapped across{" "}
                {analysisSections.length} song sections. Select any scene in the
                storyboard to direct its prompt, model and camera.
              </p>
              <div className="sectionMap">
                {analysisSections.map((section) => (
                  <span key={section.name}>
                    <b>{section.name}</b>
                    <small>
                      {Math.floor(section.start / 60)}:
                      {String(section.start % 60).padStart(2, "0")}–
                      {Math.floor(section.end / 60)}:
                      {String(section.end % 60).padStart(2, "0")}
                    </small>
                  </span>
                ))}
              </div>
              <button className="ghost" onClick={() => setAnalysisSections([])}>
                Replace audio
              </button>
            </div>
          ) : mode === "music-video" ? (
            <div className="audioDrop">
              <span>♫</span>
              <h2>Upload your master track</h2>
              <p>MP3, WAV, M4A or FLAC · private storage</p>
              <label className={`primary ${uploading ? "disabled" : ""}`}>
                {uploading ? "Uploading…" : "Choose audio file"}
                <input
                  hidden
                  disabled={uploading}
                  type="file"
                  accept=".mp3,.wav,.m4a,.flac,audio/*"
                  onChange={uploadAudio}
                />
              </label>
              {notice && <p className="uploadNotice">{notice}</p>}
              <small>
                Only upload audio you own or have permission to use.
              </small>
            </div>
          ) : !dramaReady ? (
            <div className="storyBuilder">
              <div className="storyBuilderHead">
                <span className="storyIcon">✦</span>
                <div>
                  <p className="eyebrow">AI SHORT DRAMA CREATOR</p>
                  <h2>Turn any story into a mini drama.</h2>
                  <p>
                    Paste a story or script. Pixenar Studio will break it into
                    editable scenes with continuity-ready visual prompts.
                  </p>
                </div>
              </div>
              <label>
                Story or script
                <textarea
                  value={story}

                  onChange={(event) => setStory(event.target.value)}
                  placeholder="Example: A shy office worker discovers that the anonymous notes on his desk are from the colleague he has secretly admired…"
                />
                <small>{story.length.toLocaleString()} / 6,000</small>
              </label>
              <div className="storyOptions">
                <label>
                  Visual style
                  <select
                    value={storyStyle}
                    onChange={(event) => setStoryStyle(event.target.value)}
                  >
                    <option value="cinematic-realism">Cinematic realism</option>
                    <option value="anime">Anime</option>
                    <option value="3d-animation">3D animation</option>
                    <option value="manga">Manga drama</option>
                    <option value="noir">Cinematic noir</option>
                  </select>
                </label>
                <label>
                  Format
                  <select
                    value={aspectRatio}
                    onChange={(event) => setAspectRatio(event.target.value)}
                  >
                    <option value="9:16">9:16 · Reels / Shorts</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="16:9">16:9 · YouTube / Film</option>
                  </select>
                </label>
              </div>
              <div className="storyFeatures">
                <span>✓ Automatic scene breakdown</span>
                <span>✓ Character continuity prompts</span>
                <span>✓ Editable 8-second shots</span>
              </div>
              <button
                className="primary storyBuildButton"
                disabled={buildingStory}
                onClick={buildDramaStoryboard}
              >
                {buildingStory
                  ? "Building storyboard…"
                  : "Create mini drama storyboard →"}
              </button>
              {notice && <p className="uploadNotice">{notice}</p>}
              <small className="voiceNote">
                Pixenar Studio plans recurring characters and dialogue before rendering.
                After the storyboard is created, generate character voices and they
                will be mixed automatically into the final export.
              </small>
            </div>
          ) : (
            <>
              <div className="viewer">
                <div className="safeFrame">
                  <span>SCENE {selected}</span>
                  <div className="cinemaOrb" />
                  <p>{currentScene.title}</p>
                </div>
                <button
                  className="viewerPlay"
                  disabled
                  title="Preview becomes available after this scene has a completed render."
                  aria-label="Preview available after render"
                >
                  ▶
                </button>
                <span className="timecode">
                  00:00 / 00:
                  {String(currentScene.duration).padStart(2, "0")}
                </span>
              </div>
              <div className="dramaActions">
                <button className="editStory" onClick={() => setDramaReady(false)}>
                  Edit story and rebuild storyboard
                </button>
                <button
                  className="primary"
                  disabled={generatingVoices || !voiceConfigured}
                  onClick={generateDialogueVoices}
                >
                  {!voiceConfigured
                    ? "Dialogue voice setup pending"
                    : generatingVoices
                      ? "Generating voices…"
                      : voicesReady
                        ? "Dialogue voices ready ✓"
                        : "Generate dialogue voices"}
                </button>
              </div>
              {notice && <p className="uploadNotice">{notice}</p>}
            </>
          )}
          {((mode === "film" && dramaReady) || analysisSections.length > 0) && (
            <div className="timeline">
              <div className="timelineTop">
                <b>Timeline</b>
                <span>{scenes.length} scenes · {Math.round(scenes.reduce((sum, scene) => sum + scene.duration, 0))}s</span>
              </div>
              <div className="tracks">
                <div className="trackLabel">VIDEO</div>
                {scenes.map((s) => (
                  <div
                    key={s.n}
                    className={`clip c${s.n}`}
                    style={{ flex: s.duration }}
                  >
                    <b>{s.n}. {s.title}</b>
                    <small>{s.duration}s</small>
                  </div>
                ))}
              </div>
              <div className="tracks audio">
                <div className="trackLabel">AUDIO</div>
                <div className="wave">
                  {mode === "music-video" ? "MASTER TRACK · " : "SCENE AUDIO · "}
                  ▂▃▅▇▆▄▂▃▆▇▅▃▂▃▅▆▇▅▃▂▂▄▆▇▆▄▃▂▃▅▇▆▃
                </div>
              </div>
            </div>
          )}
        </section>
        <aside
          className={`inspector ${
            mode === "film" && !dramaReady ? "storyInspectorHidden" : ""
          }`}
        >
          <div className="inspectorTitle">
            <div>
              <b>Scene {selected}</b>
              <input
                aria-label="Scene title"
                value={currentScene.title}
                onChange={(event) =>
                  setScenes((current) =>
                    current.map((scene, index) =>
                      index === selected - 1 ? { ...scene, title: event.target.value } : scene,
                    ),
                  )
                }
                onBlur={saveSceneTitle}
              />
            </div>
            <button className="dangerMenu" onClick={deleteCurrentScene} aria-label="Delete scene">Delete</button>
          </div>
          <label>
            Scene prompt
            <textarea
              value={currentScene.prompt}
              onChange={(event) => updatePrompt(event.target.value)}
              onBlur={saveScenePrompt}
            />
            <small style={{color:promptError?"#ff9e9e":"inherit"}}>{currentScene.prompt.length.toLocaleString()} characters · model max {promptLimit(modelId).toLocaleString()}</small>
          </label>
          <div className="labelRow">
            <label>
              Video model
              <select
                value={modelId}
                disabled={referenceUploading || generating}
                onChange={(e) => setSceneModel(e.target.value)}
              >
                {videoModels.map((m) => (
                  <option disabled={!m.available || !configuredModelIds.includes(m.id)} value={m.id} key={m.id}>
                    {m.name}
                    {!m.available || !configuredModelIds.includes(m.id) ? " — Setup required" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Duration · {duration}s
              <input type="range" aria-label="Scene duration" min={0} max={model.durations.length-1} step={1} value={Math.max(0,model.durations.indexOf(duration))} disabled={generating || referenceUploading}
                onChange={event=>{const next=model.durations[Number(event.target.value)];setDuration(next);setScenes(current=>current.map((scene,index)=>index===selected-1?{...scene,duration:next}:scene));}}
                onBlur={()=>void setSceneDuration(duration)}
                style={{width:"100%",accentColor:"var(--accent, #60a5fa)"}} />
              <small style={{display:"flex",justifyContent:"space-between"}}><span>{model.durations[0]}s</span><span>{model.durations[model.durations.length-1]}s</span></small>
            </label>
          </div>
          <label>
            Resolution
            <select value={resolution} disabled={referenceUploading || generating} onChange={event => setResolution(event.target.value)}>
              {(model.resolutions ?? ["720p"])
                .filter((value) => !(modelId === "grok-imagine-1-5" && referenceUsage.imageCount > 0 && value === "1080p"))
                .map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>
            Aspect ratio
            <select value={aspectRatio} onChange={async event=>{const value=event.target.value;setAspectRatio(value);if(projectId){const {error}=await createClient().from("projects").update({aspect_ratio:value}).eq("id",projectId);if(error)setNotice(error.message);}}} disabled={generating || referenceUploading}>
            {VIDEO_ASPECTS.map(value=><option key={value} value={value} disabled={!validAspects.includes(value)}>{value} · {value==="16:9"?"Landscape":value==="9:16"?"Portrait":"Square"}</option>)}
            </select>
            {ratioError && <small>Choose a ratio supported by this model.</small>}
          </label>
          {refError && <p style={{color:"#ff9e9e",fontSize:"12px"}}>{refError}</p>}
          <div className="modelHint">
            <b>{model.badge}</b>
            <span>{model.bestFor}</span>
          </div>
          <ReferenceInputs
            projectId={projectId}
            sceneId={currentScene.id}
            modelId={modelId}
            resolution={resolution}
            onEnsureTarget={ensureReferenceTarget}
            onBusy={setReferenceUploading}
            musicVideoBank={musicMode}
            selectedImageIds={musicMode ? musicSelection.ids : undefined}
            needsImageSelection={musicMode && musicSelection.needsSelection}
            onChooseImages={musicMode ? chooseMusicReferences : undefined}
            disabled={generating}
            assets={referenceAssets}
            onChange={(nextAssets) => {
              setReferenceAssets(nextAssets);

            }}
          />
          <label>
            Character reference
            <button
              className="reference"
              onClick={() => (location.href = "/characters")}
            >
              <span>＋</span>
              <div>
                <b>Add a character</b>
                <small>Keep identity consistent</small>
              </div>
            </button>
          </label>
          <label>
            Camera direction
            <select
              value={currentScene.cameraDirection || "Slow dolly forward"}
              onChange={(event) => setSceneCamera(event.target.value)}
            >
              <option value="Slow dolly forward">Slow dolly forward</option>
              <option value="Static tripod">Static tripod</option>
              <option value="Handheld follow">Handheld follow</option>
              <option value="Wide orbit">Wide orbit</option>
            </select>
          </label>
          <div className="cost">
            <span>Estimated scene cost</span>
            <b>{isAdmin ? "0 credits · Admin" : `${estimatedSceneCredits} credits`}</b>
          </div>
          <div className="sceneCreditStatus">
            <span>{isAdmin ? "Admin access: " : "Available credits: "}<b>{isAdmin ? "Unlimited" : availableCredits === null ? "Checking / unavailable" : availableCredits.toLocaleString()}</b></span>
            <button type="button" onClick={() => void refreshBalance()}>Refresh</button>
          </div>
          {insufficientCredits && <div className="sceneRenderFeedback error" role="status">
            <p>Not enough credits for this scene: {estimatedSceneCredits.toLocaleString()} required, {(estimatedSceneCredits - availableCredits!).toLocaleString()} more needed.</p>
            <a href="/pricing" target="_blank" rel="noopener noreferrer">Add credits</a> · Shorten the duration or select a lower-cost model.
          </div>}
          {generationBlock && <p className="sceneRenderFeedback error" role="status">{generationBlock}</p>}
          <button
            className="generate"
            disabled={generating || referenceUploading || Boolean(generationBlock)}
            onClick={generateScene}
          >
            {generating ? "Queuing…" : "✦ Generate scene"}
          </button>
          {visibleRenderFeedback && <div className={`sceneRenderFeedback ${visibleRenderFeedback.kind}`} role={visibleRenderFeedback.kind === "error" ? "alert" : "status"} aria-live={visibleRenderFeedback.kind === "error" ? "assertive" : "polite"}>
            <p>{visibleRenderFeedback.message}</p>
            {visibleRenderFeedback.kind === "success" && <a href="/renders">Review renders</a>}
            {visibleRenderFeedback.kind === "error" && <><a href="/renders">Review renders</a>{!isAdmin && <> · <a href="/pricing" target="_blank" rel="noopener noreferrer">Add credits</a></>}</>}
          </div>}
          <p className="total">{isAdmin ? "Admin: no Studio credits charged for scene generation." : `Estimated storyboard: ${total} credits`}</p>
          <p className="total">{isAdmin ? "Provider usage costs still apply to the business. Model limits and content policies remain in effect." : "Provider-billed input policy violations are charged. Confirmed refundable failures return credits; uncertain jobs await review."}</p>
          <details>
            <summary>Wan 3.0 pricing · 2–30 seconds</summary>
            <table><thead><tr><th>Model</th><th>480p</th><th>720p</th><th>1080p</th></tr></thead>
              <tbody><tr><td>Standard</td><td>5 cr/s</td><td>10 cr/s</td><td>19 cr/s</td></tr>
              <tr><td>Prime</td><td>8 cr/s</td><td>16 cr/s</td><td>32 cr/s</td></tr></tbody>
            </table>
            <p>720p is the default. Generation becomes available after provider setup. Multi-scene projects are quoted separately.</p>
          </details>
        </aside>
      </div>
      <footer className="studioCopyright">
        © 2026 Pixenar Studio. All rights reserved.
      </footer>
    </div>
  );
}

