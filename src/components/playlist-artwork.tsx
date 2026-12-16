import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { coverUrl, fetchCovers } from "@/mobile/playlist-covers";
import { useOwner } from "@/lib/browser-library";

export function useCoverIndex(id: string, ownerId: string, shared: boolean) {
  const owner = useOwner();
  const list = { id, ownerId, isPublic: shared, own: owner === ownerId, track_ids: [], name: "" };
  return useQuery({ queryKey: ["playlist-art", owner, ownerId, shared], staleTime: 300_000,
    enabled: !!ownerId && (!!shared || list.own),
    queryFn: ({signal}) => fetchCovers(owner, [list], signal, true) });
}

export function PlaylistArtwork({id, ownerId, shared, children}: {id:string; ownerId:string; shared:boolean; children:ReactNode}) {
  const name = useCoverIndex(id, ownerId, shared).data?.[id];
  const url = useQuery({ queryKey: ["playlist-image",ownerId,shared,name], enabled: !!name,
    staleTime: 45 * 60_000, queryFn: async () => await coverUrl({id,ownerId,isPublic:shared,own:false,track_ids:[],name:""},name!) || null });
  return url.data ? <img src={url.data} alt="" className="size-14 shrink-0 rounded-lg object-cover" /> : <>{children}</>;
}

export async function playlistPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size > 16 * 1024 * 1024) throw Error("Choose an image smaller than 16 MB.");
  const src = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = src; await img.decode();
    const canvas = document.createElement("canvas");
    const size = Math.min(640, img.width, img.height), edge = Math.min(img.width, img.height);
    if (!size) throw Error("Couldn’t open this image.");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d"); if (!context) throw Error("Couldn’t open this image.");
    context.drawImage(img,(img.width-edge)/2,(img.height-edge)/2,edge,edge,0,0,size,size);
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error("Couldn’t prepare this image.")),"image/jpeg",.88));
  } finally { URL.revokeObjectURL(src); }
}
