import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, ScanBarcode, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fileToResizedJpegBase64 } from "@/lib/image-resize";
import type { ExtractedLabelResult } from "@/lib/vision";
import { extractLabelFromPhotoFn } from "@/server/vision.functions";

type BrowserBarcodeDetector = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type WindowWithBarcodeDetector = Window & {
  BarcodeDetector?: new (opts?: { formats?: string[] }) => BrowserBarcodeDetector;
};

type LabelCaptureToolsProps = {
  contextHint?: string | undefined;
  onExtracted: (results: ExtractedLabelResult[], sourceFiles: File[]) => void;
  onBarcodeDetected?: ((rawValue: string) => void) | undefined;
  allowMultiplePhotos?: boolean | undefined;
  compact?: boolean | undefined;
};

/**
 * Provides AI-powered photo extraction (via Gemini) and optional native camera barcode scanning
 * for product boxes, IMEI stickers, and serial number labels.
 */
export function LabelCaptureTools({
  contextHint,
  onExtracted,
  onBarcodeDetected,
  allowMultiplePhotos = true,
  compact = false,
}: LabelCaptureToolsProps) {
  const [extracting, setExtracting] = useState(false);
  const [supportsBarcode, setSupportsBarcode] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastScannedRef = useRef<{ value: string; at: number } | null>(null);

  useEffect(() => {
    setSupportsBarcode(typeof (window as WindowWithBarcodeDetector).BarcodeDetector === "function");
  }, []);

  useEffect(() => {
    if (!scannerOpen || !onBarcodeDetected) return;

    const DetectorCtor = (window as WindowWithBarcodeDetector).BarcodeDetector;
    if (!DetectorCtor) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const detector = new DetectorCtor({
      formats: ["code_128", "code_39", "ean_13", "ean_8", "qr_code", "data_matrix", "itf"],
    });

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanLoop = async () => {
          if (stopped) return;
          if (videoRef.current && videoRef.current.readyState >= 2) {
            try {
              const codes = await detector.detect(videoRef.current);
              const first = codes.find((c) => c.rawValue && c.rawValue.trim().length > 0)?.rawValue?.trim();
              if (first) {
                const now = Date.now();
                const prev = lastScannedRef.current;
                if (!prev || prev.value !== first || now - prev.at > 1800) {
                  lastScannedRef.current = { value: first, at: now };
                  onBarcodeDetected(first);
                }
              }
            } catch {
              // Ignore per-frame detection errors while camera autofocuses.
            }
          }
          if (!stopped) {
            timerId = window.setTimeout(() => void scanLoop(), 250);
          }
        };

        void scanLoop();
      } catch (err) {
        toast.error(
          err instanceof Error
            ? `Não foi possível abrir a câmara: ${err.message}`
            : "Não foi possível abrir a câmara para leitura do código.",
        );
        setScannerOpen(false);
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [scannerOpen, onBarcodeDetected]);

  const handlePhotoFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, allowMultiplePhotos ? 10 : 1);
    setExtracting(true);
    const extractedList: ExtractedLabelResult[] = [];
    const processedFiles: File[] = [];

    try {
      for (const file of files) {
        const resized = await fileToResizedJpegBase64(file);
        const result = await extractLabelFromPhotoFn({
          data: {
            imageBase64: resized.imageBase64,
            mimeType: resized.mimeType,
            contextHint: contextHint ?? null,
          },
        });
        extractedList.push(result);
        processedFiles.push(file);
      }

      if (extractedList.length > 0) {
        onExtracted(extractedList, processedFiles);
      }
    } catch (err) {
      if (extractedList.length > 0) {
        onExtracted(extractedList, processedFiles);
      }
      toast.error(err instanceof Error ? err.message : "Erro ao extrair dados da foto.");
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-dashed border-brand/40 bg-brand/5 p-3.5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Sparkles className="h-3.5 w-3.5 text-brand" />
            <span>Preenchimento automático pela etiqueta</span>
          </div>
          {!compact && (
            <p className="text-muted-foreground">
              Tire foto da etiqueta da caixa (ou carregue da galeria) para extrair IMEI, Série, cor e
              capacidade automaticamente.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-semibold shadow-sm ${
              extracting ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-accent"
            }`}
          >
            {extracting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5 text-brand" />
            )}
            <span>{extracting ? "A ler foto..." : "Foto (Câmara)"}</span>
            <input
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={extracting}
              multiple={allowMultiplePhotos}
              onChange={(e) => {
                void handlePhotoFiles(e.target.files);
                e.target.value = "";
              }}
              type="file"
            />
          </label>

          <label
            className={`inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-semibold shadow-sm ${
              extracting ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-accent"
            }`}
          >
            {extracting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5 text-brand" />
            )}
            <span>{allowMultiplePhotos ? "Fotos (Galeria)" : "Galeria"}</span>
            <input
              accept="image/*"
              className="sr-only"
              disabled={extracting}
              multiple={allowMultiplePhotos}
              onChange={(e) => {
                void handlePhotoFiles(e.target.files);
                e.target.value = "";
              }}
              type="file"
            />
          </label>

          {supportsBarcode && onBarcodeDetected && (
            <Button
              onClick={() => setScannerOpen((prev) => !prev)}
              size="sm"
              type="button"
              variant={scannerOpen ? "secondary" : "outline"}
            >
              <ScanBarcode className="h-3.5 w-3.5" />
              <span>{scannerOpen ? "Fechar câmara" : "Bipar código"}</span>
            </Button>
          )}
        </div>
      </div>

      {scannerOpen && (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">
              Aponte a câmara para o código de barras do IMEI ou Nº de Série
            </span>
            <button
              aria-label="Fechar leitor de código de barras"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setScannerOpen(false)}
              type="button"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <video
            className="max-h-56 w-full rounded-md bg-black object-cover"
            muted
            playsInline
            ref={videoRef}
          />
        </div>
      )}
    </div>
  );
}
