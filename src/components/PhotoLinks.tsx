import { Camera } from "lucide-react";

type PhotoLinksProps = {
  urls: string[];
  fallbackUrl: string | null;
  singleLabel: string;
  multiPrefix?: string;
};

/** Renders clickable signed links for one or more attached product photos. */
export function PhotoLinks({
  urls,
  fallbackUrl,
  singleLabel,
  multiPrefix = "Foto",
}: PhotoLinksProps) {
  const resolvedUrls = urls.length > 0 ? urls : fallbackUrl ? [fallbackUrl] : [];
  if (resolvedUrls.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 pt-0.5">
      {resolvedUrls.map((url, idx) => (
        <a
          className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
          href={url}
          key={url}
          rel="noreferrer"
          target="_blank"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>{resolvedUrls.length === 1 ? singleLabel : `${multiPrefix} ${idx + 1}`}</span>
        </a>
      ))}
    </div>
  );
}
