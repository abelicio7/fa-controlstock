import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  extractLabelInputSchema,
  extractedLabelResultSchema,
  type ExtractedLabelResult,
} from "@/lib/vision";
import { assertActiveAdmin } from "@/server/staff-guard";

const EXTRACTION_PROMPT = `És um assistente de inventário de uma loja de eletrónicos (telemóveis, TVs, colunas, Starlinks e acessórios).
Analisa a imagem fornecida (etiqueta de caixa, autocolante traseiro, fatura ou ecrã *#06#) e extrai APENAS o que conseguires ler com confiança.
Não inventes dados. Se um campo não estiver visível na imagem, devolve null.

Regras:
- "imei" e "imei2": apenas dígitos (normalmente 15 dígitos). Se houver apenas um IMEI, coloca em "imei" e deixa "imei2" como null.
- "serialNumber": número de série (S/N, Serial No.) exatamente como escrito.
- "unitCode": usa "imei" se existir, caso contrário usa "serialNumber".
- "color": traduz para português simples se estiver em inglês (ex.: Black -> Preto, White -> Branco, Natural Titanium -> Titânio Natural), ou null.
- "storage": capacidade ou tamanho (ex.: "256GB", "128GB", "55\\""), ou null.
- "condition": apenas se estiver explícito (ex.: "Selado" / "Novo"), caso contrário null.
- "skuSuggestion": código curto em MAIÚSCULAS sem espaços (ex.: "IP15P-256-BLK") apenas se houver dados suficientes, ou null.
- "variantNameSuggestion": resumo curto da variante (ex.: "256GB · Preto"), ou null.

Responde exclusivamente em JSON válido com este formato exato:
{
  "productName": string | null,
  "brand": string | null,
  "model": string | null,
  "color": string | null,
  "storage": string | null,
  "condition": string | null,
  "skuSuggestion": string | null,
  "variantNameSuggestion": string | null,
  "units": [
    {
      "unitCode": string | null,
      "imei": string | null,
      "imei2": string | null,
      "serialNumber": string | null
    }
  ]
}`;

type GeminiApiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    message?: string;
    status?: string;
  };
};

export const extractLabelFromPhotoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => extractLabelInputSchema.parse(data))
  .handler(async ({ data, context }): Promise<ExtractedLabelResult> => {
    await assertActiveAdmin(context.supabase, context.userId);

    const apiKey = process.env["GEMINI_API_KEY"]?.trim();
    if (!apiKey) {
      throw new Error(
        "Chave GEMINI_API_KEY não configurada no servidor (Vercel / .env). Gere uma chave gratuita no Google AI Studio para ativar a leitura por foto.",
      );
    }

    const primaryModel = process.env["GEMINI_MODEL"]?.trim();
    const candidateModels = Array.from(
      new Set(
        [
          primaryModel,
          "gemini-2.5-flash",
          "gemini-flash-lite-latest",
          "gemini-2.5-flash-lite",
          "gemini-3.5-flash-lite",
          "gemini-flash-latest",
        ].filter((m): m is string => Boolean(m)),
      ),
    );

    const promptText = data.contextHint
      ? `${EXTRACTION_PROMPT}\n\nContexto do produto já selecionado na loja: ${data.contextHint}`
      : EXTRACTION_PROMPT;

    const requestBody = JSON.stringify({
      contents: [
        {
          parts: [
            { text: promptText },
            {
              inlineData: {
                mimeType: data.mimeType,
                data: data.imageBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    let payload: GeminiApiResponse | null = null;
    let lastStatus = 0;
    let lastErrorMessage: string | null = null;

    for (const model of candidateModels) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: requestBody,
          signal: AbortSignal.timeout(18000),
        });
      } catch (err) {
        lastErrorMessage = err instanceof Error ? err.message : "Tempo limite excedido ao ler foto.";
        continue;
      }

      payload = (await response.json().catch(() => null)) as GeminiApiResponse | null;
      lastStatus = response.status;

      if (response.ok) {
        break;
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error("Chave GEMINI_API_KEY inválida ou sem permissão no Google AI Studio.");
      }

      lastErrorMessage = payload?.error?.message ?? null;

      // Retry with the next fallback model when the current model is temporarily unavailable/throttled
      if (response.status === 404 || response.status === 429 || response.status >= 500) {
        payload = null;
        continue;
      }

      throw new Error(
        lastErrorMessage || `Erro ao consultar a API Gemini (HTTP ${response.status}).`,
      );
    }

    if (!payload) {
      if (lastStatus === 429 || lastStatus === 503) {
        throw new Error(
          "Os servidores gratuitos da Gemini estão temporariamente congestionados. Tente novamente em alguns segundos ou use 'Bipar código'.",
        );
      }
      throw new Error(
        lastErrorMessage || "Não foi possível contactar o serviço de leitura por foto neste momento.",
      );
    }

    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("Não foi possível ler texto estruturado desta foto. Tente aproximar mais da etiqueta.");
    }

    let parsedJson: unknown;
    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      parsedJson = JSON.parse(cleaned);
    } catch {
      throw new Error("A leitura devolveu formato inesperado. Tente tirar uma foto mais nítida da etiqueta.");
    }

    const validated = extractedLabelResultSchema.parse(parsedJson);
    const normalizedUnits = validated.units
      .map((u) => {
        const cleanImei = u.imei ? u.imei.replace(/\D/g, "") || null : null;
        const cleanImei2 = u.imei2 ? u.imei2.replace(/\D/g, "") || null : null;
        const cleanSn = u.serialNumber ? u.serialNumber.trim() : null;
        const code = u.unitCode?.trim() || cleanImei || cleanSn;
        return {
          unitCode: code,
          imei: cleanImei,
          imei2: cleanImei2,
          serialNumber: cleanSn,
        };
      })
      .filter((u) => Boolean(u.unitCode || u.imei || u.serialNumber));

    return {
      ...validated,
      units: normalizedUnits,
    };
  });
