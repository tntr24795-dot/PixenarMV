export const VIDEO_ASPECTS = ["16:9", "9:16", "1:1"] as const;
export function promptLimit(model: string) {
  if (model === "happywan") return 25000;
  if (model === "kling-4-5") return 22000;
  if (model === "seedance-2-5") return 15000;
  if (model === "kling-3-0-pro") return 2500;
  if (model === "runway-4-5") return 1000;
  return 3500;
}
export function imageLimit(model: string, resolution: string) {
  if (model === "grok-imagine-1-5") return resolution === "1080p" ? 0 : 7;
  if (["wan-3-0","wan-3-0-prime","happywan","seedance-2-5"].includes(model)) return 10;
  if (["kling-3-0-pro","kling-4-5"].includes(model)) return resolution === "1080p" ? 2 : 0;
  if (model === "runway-4-5") return 1;
  return 0;
}
export function aspectOptions(model: string, imageCount = 0): readonly string[] {
  if (["seedance-2-0","seedance-2-5","grok-imagine-1-5","kling-3-0-pro","kling-4-5"].includes(model) || (model==="runway-4-5" && imageCount)) return VIDEO_ASPECTS;
  return VIDEO_ASPECTS.slice(0,2);
}
export function referenceError(model:string, resolution:string, imageCount:number, audioCount:number, videoCount:number) {
  if (imageCount>imageLimit(model,resolution)) return `This model/resolution supports up to ${imageLimit(model,resolution)} images. Remove extra references or change models.`;
  if (audioCount>(model==="seedance-2-5"?10:model==="grok-imagine-1-5"?3:0) || videoCount>(model==="seedance-2-5"?10:0)) return "Remove reference types not supported by this model.";
  if(model==="grok-imagine-1-5" && audioCount && !imageCount) return "Grok audio references require an image reference.";
  return "";
}

// Music videos may keep a reference bank even when a model accepts fewer images.
// Selection must be explicit if the bank does not fit: never silently drop images.
export const MUSIC_VIDEO_IMAGE_BANK_LIMIT = 10;
export function musicVideoImageSelection(savedIds: readonly string[], chosenIds: readonly string[] | undefined, modelLimit: number) {
  if (chosenIds !== undefined) {
    const ids = savedIds.filter(id => chosenIds.includes(id));
    return { ids, needsSelection: chosenIds.length > 0 && ids.length === 0 && savedIds.length > 0 };
  }
  if (savedIds.length <= modelLimit) return { ids: [...savedIds], needsSelection: false };
  return { ids: [] as string[], needsSelection: true };
}
