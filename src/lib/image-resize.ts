/** Resizes an image file in the browser so it stays compact and fast for OCR/AI extraction. */
export async function fileToResizedJpegBase64(
  file: File,
  maxDimension = 1600,
  quality = 0.86,
): Promise<{ imageBase64: string; mimeType: "image/jpeg" }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Não foi possível ler a imagem "${file.name}".`));
      el.src = objectUrl;
    });

    const largestSide = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
    const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexto gráfico indisponível para processar a imagem.");
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const commaIndex = dataUrl.indexOf(",");
    if (commaIndex === -1) {
      throw new Error("Falha ao converter a foto.");
    }
    return {
      imageBase64: dataUrl.slice(commaIndex + 1),
      mimeType: "image/jpeg",
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
