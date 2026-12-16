import type { Plugin } from "vite"

const auditModule =
  /\/src\/(?:services\/modelPricing\/audit\/|features\/(?:DevPanel\/(?:auditPackets|modelCardAudit|SamplePricingAudit)|ModelList\/pricing\/PricingFieldAudit)\.)/

/** Production must contain neither diagnostics nor the sample audit, even after minification. */
export function excludePricingAudit(): Plugin {
  return {
    name: "exclude-pricing-audit",
    // There is no startup work to preserve when the mode guards are false.
    transform(code, id) {
      if (auditModule.test(id)) return { code, moduleSideEffects: false }
    },
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue
        for (const [id, info] of Object.entries(file.modules)) {
          if (auditModule.test(id) && info.renderedLength > 0)
            this.error("Pricing diagnostics in " + file.fileName + ": " + id)
        }
        if (
          /\[pricing-audit\]|generic-write-precedence|known-unmapped|diagnostics\.audit\./.test(
            file.code,
          )
        )
          this.error("Pricing diagnostics in " + file.fileName)
      }
    },
  }
}
