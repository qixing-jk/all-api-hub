export type Format = "openai" | "responses" | "anthropic" | "gemini"
export type Output = { text: string; expected_count: number }
type Config = { format: Format; model: string; effort: string }
export function generateChallenges(): Array<{
  prompt: string
  expected_count: number
}>
export function completionBody(
  config: Config,
  prompt: string,
): Record<string, unknown>
export function completionHeaders(
  config: Config,
  key: string,
  stream: boolean,
): Record<string, string>
export function readCompletion(
  response: Response,
  format: Format,
  onText: undefined,
  onProgress: undefined,
  maxNumbers: number,
): Promise<{ text: string; responseModel?: string }>
export function parseNumbers(text: string): number[]
export type Detector = {
  schema: string
  model_ids: string[]
  response_counts: number[]
  bank_built_at: string
  ranker: unknown
}
export type Bank = {
  built_at: string
  models: { id: string; response_count: number }[]
  schema?: string
  v6_portable?: { M: number; present_sources: string[] }
}
export function decodeDetector(bytes: Uint8Array): Detector
export function validateModelTraceBank(bank: Bank): void
type Analysis = {
  results: { model: string; probability: number | null }[]
  decision?: string
  accepted_model?: string | null
  used_outputs: number
}
export function analyzeSharedOutputs(
  outputs: Output[],
  bank: Bank,
  detector: Detector,
  options: { allowPartial: boolean },
): Analysis
export function loadModelTrace(): Promise<{
  analyzeGlobalOutputs(outputs: Output[], bank: Bank): Analysis
}>
