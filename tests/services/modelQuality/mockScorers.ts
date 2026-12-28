import * as vendor from "~~/vendor/model-fingerprints/index.js"

import { marker } from "./mockFingerprints"

export * from "~~/vendor/model-fingerprints/index.js"

/** Synthetic scores leave the application in charge of thresholds, grouping and agreement. */
function rank(outputs: vendor.Output[], trace: boolean) {
  const replies = outputs.filter((output) => output.text)
  const sample = Number.parseInt(replies[0]?.text ?? "", 10)
  if (sample === marker.broken) throw new Error("Synthetic scoring failure")
  const group = sample === marker.group
  const close = sample === marker.close
  const candidate = group
    ? trace
      ? "gpt-6.1-sol"
      : "gpt-6-astra"
    : sample === marker.conflict && !trace
      ? "gpt-6.3-astra"
      : "gpt-5.4"
  return {
    used_outputs: replies.length,
    results:
      sample === marker.invalid
        ? []
        : [
            { model: candidate, probability: close ? 0.51 : 0.9 },
            { model: "gpt-5.5", probability: close ? 0.49 : 0.08 },
            {
              model: trace ? "claude-opus-4-7" : "claude-opus-4.7",
              probability: 0.015,
            },
            { model: "gpt-6-astra", probability: 0.005 },
          ],
    accepted_model: close ? null : candidate,
  }
}

export const analyzeSharedOutputs: typeof vendor.analyzeSharedOutputs = (
  ...args
) =>
  args[2].ranker === "mock-dubias"
    ? rank(args[0], false)
    : vendor.analyzeSharedOutputs(...args)

/** Preserve the real lazy import and score non-fixture banks normally. */
export const loadModelTrace: typeof vendor.loadModelTrace = async () => {
  const real = await vendor.loadModelTrace()
  return {
    analyzeGlobalOutputs(outputs, bank) {
      return bank.v6_portable && "mock" in bank.v6_portable
        ? rank(outputs, true)
        : real.analyzeGlobalOutputs(outputs, bank)
    },
  }
}

/** Only synthetic scores omit the portable tensors. */
export function validateModelTraceBank(bank: vendor.Bank) {
  if (
    bank.v6_portable &&
    "mock" in bank.v6_portable &&
    bank.v6_portable.mock === true
  )
    return
  vendor.validateModelTraceBank(bank)
}
