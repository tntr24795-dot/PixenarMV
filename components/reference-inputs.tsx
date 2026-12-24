"use client";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { imageLimit, MUSIC_VIDEO_IMAGE_BANK_LIMIT } from "@/lib/video-inputs";
import { createClient } from "@/lib/supabase/client";

export type ReferenceAsset = {
  id: string;
  scene_id: string;
  kind: "reference_image" | "reference_video" | "reference_audio";
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  duration_seconds: number | null;
};

function mediaDuration(file: File) {
  if (!file.type.startsWith("video/") && !file.type.startsWith("audio/")) return Promise.resolve<number | null>(null);
  return new Promise<number | null>((resolve, reject) => {
    const url=URL.createObjectURL(file);
    const media=document.createElement(file.type.startsWith("video/") ? "video" : "audio");
    media.preload="metadata";
    media.onloadedmetadata=()=>{
      const value=media.duration;
      URL.revokeObjectURL(url);
      Number.isFinite(value) ? resolve(value) : resolve(null);
    };
    media.onerror=()=>{ URL.revokeObjectURL(url); reject(new Error("Unable to read reference duration.")); };
    media.src=url;
  });
}

export default function ReferenceInputs({projectId,sceneId,modelId,resolution,assets,onChange,onEnsureTarget,onBusy,disabled,musicVideoBank=false,selectedImageIds,needsImageSelection=false,onChooseImages}:{
  projectId?:string; sceneId?:string; modelId:string; resolution:string; assets:ReferenceAsset[];
  onChange:(assets:ReferenceAsset[])=>void;
  onEnsureTarget:()=>Promise<{projectId:string;sceneId:string}>;
  onBusy:(busy:boolean)=>void; disabled?:boolean;
  musicVideoBank?:boolean;
  selectedImageIds?:readonly string[];
  needsImageSelection?:boolean;
  onChooseImages?:(ids:string[])=>void;
}) {
  const [uploading,setUploading]=useState(false);
  const [message,setMessage]=useState("");
  const [previews,setPreviews]=useState<Record<string,string>>({});
  const sceneAssets=useMemo(()=>assets.filter(a=>a.scene_id===sceneId),[assets,sceneId]);
  const maxImages=imageLimit(modelId,resolution);
  const uploadImageLimit=musicVideoBank?MUSIC_VIDEO_IMAGE_BANK_LIMIT:maxImages;
  const kling=["kling-3-0-pro","kling-4-5"].includes(modelId);
  const maxAudio=modelId==="seedance-2-5"?10:modelId==="grok-imagine-1-5"?3:0;
  const maxVideo=modelId==="seedance-2-5"?10:0;
  const savedImages=sceneAssets.filter(a=>a.kind==="reference_image");
  const imageCount=savedImages.length;
  const selectedIds=selectedImageIds??savedImages.map(asset=>asset.id);
  const selectedCount=selectedIds.length;
  const enabled=uploadImageLimit>0 || maxAudio>0 || maxVideo>0;
  const accept=[uploadImageLimit?(kling?"image/jpeg,image/png":"image/jpeg,image/png,image/webp"):"",maxAudio?"audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/flac":"",maxVideo?"video/mp4,video/quicktime":""].filter(Boolean).join(",");
  useEffect(()=>{
    let cancelled=false;
    const supabase=createClient();
    Promise.all(sceneAssets.filter(a=>a.kind==="reference_image").map(async asset=>{
      const {data}=await supabase.storage.from("source-media").createSignedUrl(asset.storage_path,3600);
      return [asset.id,data?.signedUrl||""] as const;
    })).then(rows=>{if(!cancelled)setPreviews(Object.fromEntries(rows));});
    return ()=>{cancelled=true;};
  },[sceneAssets]);
  if(!enabled && !sceneAssets.length) return null;

  async function upload(event:ChangeEvent<HTMLInputElement>) {
    const files=Array.from(event.target.files||[]);event.target.value="";
    if(!files.length || uploading || disabled) return;
    const kind=(file:File)=>file.type.startsWith("image/")?"reference_image":file.type.startsWith("video/")?"reference_video":file.type.startsWith("audio/")?"reference_audio":null;
    const count=(type:string)=>sceneAssets.filter(a=>a.kind===type).length+files.filter(f=>kind(f)===type).length;
    if(files.some(f=>!kind(f) || (kind(f)==="reference_image" && (!["image/jpeg","image/png","image/webp"].includes(f.type) || f.size>10*1024*1024)))) {setMessage("Use JPG, PNG or WebP images up to 10 MB each, or supported video/audio.");return;}
    if(count("reference_image")>uploadImageLimit || count("reference_audio")>maxAudio || count("reference_video")>maxVideo){setMessage(musicVideoBank?`Save up to ${uploadImageLimit} images per scene. This model supports ${maxVideo} video and ${maxAudio} audio references.`:`This model supports up to ${maxImages} images, ${maxVideo} videos and ${maxAudio} audio references.`);return;}
    if (kling && files.some(f=>!["image/jpeg","image/png"].includes(f.type))) {setMessage("Kling requires JPG or PNG images.");return;}
    setUploading(true);onBusy(true);setMessage("Uploading private references…");
    const accumulated=[...assets];
    try {
      if (kling) for (const file of files) {
        const bitmap=await createImageBitmap(file);
        const valid=bitmap.width>=300 && bitmap.height>=300 && bitmap.width/bitmap.height>=0.4 && bitmap.width/bitmap.height<=2.5;
        bitmap.close();
        if(!valid) throw new Error("Kling images must be at least 300 × 300 pixels and have an aspect ratio between 0.4 and 2.5.");
      }
      const target=projectId&&sceneId?{projectId,sceneId}:await onEnsureTarget();
      const supabase=createClient();
      const {data:{user}}=await supabase.auth.getUser();
      if(!user) throw new Error("Please sign in again.");
      for(const file of files){
        const type=kind(file)!;
        const duration=await mediaDuration(file);
        if(modelId==="grok-imagine-1-5" && type==="reference_audio" && (duration===null || duration<3 || duration>15)) throw new Error("Grok audio references must be 3–15 seconds.");
        const mediaSeconds=accumulated.filter(a=>a.scene_id===target.sceneId&&a.kind!=="reference_image").reduce((sum,a)=>sum+Number(a.duration_seconds||0),0)+Number(duration||0);
        if(modelId==="seedance-2-5" && mediaSeconds>=30) throw new Error("Seedance 2.5 video + audio references must total less than 30 seconds.");
        const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"-");
        const path=`${user.id}/${target.projectId}/references/${target.sceneId}/${crypto.randomUUID()}-${safe}`;
        const {error:uploadError}=await supabase.storage.from("source-media").upload(path,file,{contentType:file.type,upsert:false});
        if(uploadError)throw uploadError;
        const {data,error}=await supabase.from("project_assets").insert({project_id:target.projectId,user_id:user.id,scene_id:target.sceneId,kind:type,storage_path:path,mime_type:file.type,size_bytes:file.size,duration_seconds:duration}).select("id,scene_id,kind,storage_path,mime_type,size_bytes,duration_seconds").single();
        if(error){await supabase.storage.from("source-media").remove([path]);throw error;}
        accumulated.push(data as ReferenceAsset);
        onChange([...accumulated]);
      }
      setMessage(musicVideoBank?"References saved. Choose which images to use in this scene.":"References ready. Estimated credits updated.");
    } catch(error) {setMessage(error instanceof Error?error.message:typeof error==="object"&&error&&"message" in error?String(error.message):"Reference upload failed. Uploaded files were kept.");}
    finally {setUploading(false);onBusy(false);}
  }

  async function remove(asset:ReferenceAsset) {
    setUploading(true);onBusy(true);
    try{
      const supabase=createClient();
      const {error}=await supabase.from("project_assets").delete().eq("id",asset.id);
      if(error){setMessage(error.message);return;}
      await supabase.storage.from("source-media").remove([asset.storage_path]);
      onChange(assets.filter(a=>a.id!==asset.id));setMessage("Reference removed.");
    } finally {setUploading(false);onBusy(false);}
  }

  function toggleImage(id:string) {
    if(!onChooseImages) return;
    if(selectedIds.includes(id)) onChooseImages(selectedIds.filter(value=>value!==id));
    else if(maxImages===1) onChooseImages([id]);
    else if(selectedCount<maxImages) onChooseImages([...selectedIds,id]);
  }

  return <div className="referencePanel">
    <div className="referenceHead"><b>Generation references</b><small>{musicVideoBank?`${imageCount}/${uploadImageLimit} saved · ${selectedCount}/${maxImages} selected`:`${imageCount}/${maxImages} images · model limit`}</small></div>
    {musicVideoBank && <small className="referenceMessage" role="status">
      {modelId==="runway-4-5" ? "Runway 4.5 uses one start image per clip. Save up to 10 images here, then select one. Choose HappyWan or WAN 3.0 to use multiple images in the same clip." : maxImages ? `Save up to 10 images and select up to ${maxImages} for this model.` : "You can save images here, but the selected model does not accept image references."}
      {needsImageSelection ? " Select images or choose Text only before generating." : imageCount && !selectedCount ? " No images selected — text-only generation." : ""}
    </small>}
    {musicVideoBank && imageCount>0 && <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
      {imageCount<=maxImages && <button type="button" disabled={disabled||uploading} onClick={()=>onChooseImages?.(savedImages.map(asset=>asset.id))} style={{padding:"8px 12px",border:"1px solid var(--line)",color:"var(--accent)",background:"var(--panel)",cursor:"pointer"}}>Use all</button>}
      <button type="button" disabled={disabled||uploading} onClick={()=>onChooseImages?.([])} style={{padding:"8px 12px",border:"1px solid var(--line)",color:"var(--text)",background:"var(--panel)",cursor:"pointer"}}>Text only</button>
    </div>}
    {kling && <small className="referenceMessage">First frame + optional last frame. JPG or PNG, at least 300 × 300 pixels. Clips follow the first frame’s aspect ratio; the project aspect ratio controls the final export.</small>}
    {enabled && <label className={`referenceUpload ${uploading?"disabled":""}`}>
      <span>＋</span><div><b>{uploading?"Uploading…":"Add reference images"}</b><small>Choose multiple images · private · up to {uploadImageLimit}</small></div>
      <input hidden disabled={disabled||uploading} type="file" multiple accept={accept} onChange={upload}/>
    </label>}
    {sceneAssets.length>0 && <div className="referenceList">{sceneAssets.map((asset,index)=><div className="referenceItem" key={asset.id}>
      {previews[asset.id]?<img src={previews[asset.id]} alt={`Reference ${index+1}`} style={{width:44,height:44,objectFit:"cover",borderRadius:4}}/>:<span>{asset.kind==="reference_image"?"IMG":asset.kind==="reference_audio"?"AUD":"VID"}</span>}
      <small>{kling && asset.kind==="reference_image" && selectedIds.includes(asset.id) ? (savedImages.filter(a=>selectedIds.includes(a.id)).findIndex(a=>a.id===asset.id)===0?"First frame":"Last frame") : asset.kind.replace("reference_","")}{asset.duration_seconds?` · ${Number(asset.duration_seconds).toFixed(1)}s`:""}</small>
      <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center",justifyContent:"flex-end"}}>
        {musicVideoBank && asset.kind==="reference_image" && <button type="button" disabled={disabled||uploading||(!selectedIds.includes(asset.id)&&maxImages!==1&&selectedCount>=maxImages)} aria-pressed={selectedIds.includes(asset.id)} aria-label={`${selectedIds.includes(asset.id)?"Unselect":"Select"} reference image ${index+1}`} onClick={()=>toggleImage(asset.id)} style={{color:selectedIds.includes(asset.id)?"var(--accent)":"var(--muted)",border:"1px solid var(--line)",padding:"8px 10px",borderRadius:2,opacity:!selectedIds.includes(asset.id)&&maxImages!==1&&selectedCount>=maxImages ? .55 : 1}}>{selectedIds.includes(asset.id)?"✓ Selected":"Select"}</button>}
        <button type="button" disabled={disabled||uploading} aria-label={`Remove reference ${index+1}`} onClick={()=>remove(asset)}>Remove</button>
      </div>
    </div>)}</div>}
    {message && <small className="referenceMessage">{message}</small>}
  </div>;
}
