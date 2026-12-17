import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const extractLabelInputSchema = z.object({
  imageBase64: z
    .string()
    .min(20, "Imagem inválida.")
    .max(6_000_000, "Imagem demasiado grande após compressão."),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).default("image/jpeg"),
  contextHint: optionalText(200),
});

export const extractedUnitSchema = z.object({
  unitCode: optionalText(80),
  imei: optionalText(40),
  imei2: optionalText(40),
  serialNumber: optionalText(80),
});

export const extractedLabelResultSchema = z.object({
  productName: optionalText(120),
  brand: optionalText(80),
  model: optionalText(80),
  color: optionalText(50),
  storage: optionalText(50),
  condition: optionalText(50),
  skuSuggestion: optionalText(64),
  variantNameSuggestion: optionalText(120),
  units: z.array(extractedUnitSchema).max(30).default([]),
});

export type ExtractedUnit = z.infer<typeof extractedUnitSchema>;
export type ExtractedLabelResult = z.infer<typeof extractedLabelResultSchema>;
