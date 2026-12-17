import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";

export type UploadedPhoto = {
  path: string;
  name: string;
  previewUrl: string;
};

export const MAX_UPLOAD_PHOTOS = 10;

async function uploadSinglePhoto(folder: string, file: File): Promise<UploadedPhoto> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error(`A foto "${file.name}" excede o limite de 10 MB.`);
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName}`;
  const { error } = await supabase.storage
    .from("delivery-attachments")
    .upload(path, file, {
      contentType: file.type || "image/jpeg",
      upsert: false,
    });
  if (error) {
    throw new Error(error.message);
  }
  return {
    path,
    name: file.name,
    previewUrl: URL.createObjectURL(file),
  };
}

/** Uploads up to `MAX_UPLOAD_PHOTOS` selected image files into `delivery-attachments`. */
export async function uploadPhotoBatch({
  fileList,
  folder,
  existingCount,
  appendPhotos,
  setUploading,
  successLabel,
}: {
  fileList: FileList | File[] | null;
  folder: string;
  existingCount: number;
  appendPhotos: (items: UploadedPhoto[]) => void;
  setUploading: (loading: boolean) => void;
  successLabel: string;
}) {
  if (!fileList || fileList.length === 0) return;
  const files = Array.from(fileList);
  const availableSlots = MAX_UPLOAD_PHOTOS - existingCount;
  if (availableSlots <= 0) {
    toast.error(`Limite máximo de ${MAX_UPLOAD_PHOTOS} fotos atingido.`);
    return;
  }
  const batch = files.slice(0, availableSlots);
  if (files.length > availableSlots) {
    toast.warning(
      `Apenas ${availableSlots} foto(s) adicionada(s) devido ao limite de ${MAX_UPLOAD_PHOTOS}.`,
    );
  }

  setUploading(true);
  const uploaded: UploadedPhoto[] = [];
  try {
    for (const file of batch) {
      const photo = await uploadSinglePhoto(folder, file);
      uploaded.push(photo);
    }
    if (uploaded.length > 0) {
      appendPhotos(uploaded);
      toast.success(
        uploaded.length === 1
          ? `1 foto anexada à ${successLabel}.`
          : `${uploaded.length} fotos anexadas à ${successLabel}.`,
      );
    }
  } catch (err) {
    if (uploaded.length > 0) {
      appendPhotos(uploaded);
    }
    toast.error(err instanceof Error ? err.message : "Erro ao enviar foto.");
  } finally {
    setUploading(false);
  }
}

/** Revokes local preview URLs and clears the photo list. */
export function clearUploadedPhotos(
  photos: UploadedPhoto[],
  setPhotos: (next: UploadedPhoto[]) => void,
) {
  for (const photo of photos) {
    URL.revokeObjectURL(photo.previewUrl);
  }
  setPhotos([]);
}

/** Revokes and removes a single uploaded photo by storage path. */
export function removeUploadedPhoto(
  path: string,
  setPhotos: (updater: (prev: UploadedPhoto[]) => UploadedPhoto[]) => void,
) {
  setPhotos((prev) => {
    const target = prev.find((p) => p.path === path);
    if (target) URL.revokeObjectURL(target.previewUrl);
    return prev.filter((p) => p.path !== path);
  });
}

type MultiPhotoPickerProps = {
  title: string;
  description: string;
  photos: UploadedPhoto[];
  uploading: boolean;
  onFilesPicked: (files: FileList | null) => void;
  onRemovePhoto: (path: string) => void;
};

/** Multi-photo picker supporting camera capture, multi-select gallery, previews, and removal. */
export function MultiPhotoPicker({
  title,
  description,
  photos,
  uploading,
  onFilesPicked,
  onRemovePhoto,
}: MultiPhotoPickerProps) {
  const remaining = MAX_UPLOAD_PHOTOS - photos.length;
  return (
    <div className="space-y-3 rounded-xl border border-dashed border-border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <span>{title}</span>
            <Badge className="text-[10px]" variant="secondary">
              {photos.length}/{MAX_UPLOAD_PHOTOS}
            </Badge>
          </div>
          <div className="text-muted-foreground">{description}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <label
            className={`inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-xs font-semibold shadow-sm ${
              uploading || remaining <= 0
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer hover:bg-accent"
            }`}
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            <span>Tirar foto</span>
            <input
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={uploading || remaining <= 0}
              multiple
              onChange={(e) => {
                onFilesPicked(e.target.files);
                e.target.value = "";
              }}
              type="file"
            />
          </label>
          <label
            className={`inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-xs font-semibold shadow-sm ${
              uploading || remaining <= 0
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer hover:bg-accent"
            }`}
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            <span>{uploading ? "A enviar..." : "Galeria (várias)"}</span>
            <input
              accept="image/*"
              className="sr-only"
              disabled={uploading || remaining <= 0}
              multiple
              onChange={(e) => {
                onFilesPicked(e.target.files);
                e.target.value = "";
              }}
              type="file"
            />
          </label>
        </div>
      </div>

      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
          {photos.map((photo, index) => (
            <div
              className="group relative overflow-hidden rounded-lg border border-border bg-muted/30"
              key={photo.path}
            >
              <img
                alt={`Foto ${index + 1}: ${photo.name}`}
                className="aspect-square w-full object-cover"
                src={photo.previewUrl}
              />
              <button
                aria-label={`Remover foto ${photo.name}`}
                className="absolute top-1.5 right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm transition-colors hover:bg-destructive hover:text-destructive-foreground"
                onClick={() => onRemovePhoto(photo.path)}
                type="button"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <div className="truncate bg-background/85 px-2 py-1 text-[10px] text-muted-foreground">
                {index + 1}. {photo.name}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
