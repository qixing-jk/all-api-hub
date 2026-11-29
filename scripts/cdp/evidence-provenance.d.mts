declare const EVIDENCE_PROVENANCE_STATUSES: {
  readonly Present: "present"
  readonly Missing: "missing"
  readonly Invalid: "invalid"
}

type EvidenceProvenanceStatus =
  (typeof EVIDENCE_PROVENANCE_STATUSES)[keyof typeof EVIDENCE_PROVENANCE_STATUSES]

export interface EvidenceProvenance {
  capturedAt: string
  source: {
    gitHead: string
    dirtyPaths: string[]
    inputHash: string
    excludedInputPaths: string[]
  }
  build: {
    status: Exclude<
      EvidenceProvenanceStatus,
      typeof EVIDENCE_PROVENANCE_STATUSES.Invalid
    >
    artifactHash: string | null
    manifestVersion?: string
    metadata?: {
      status: EvidenceProvenanceStatus
      inputHash?: string
      gitHead?: string
      builtAt?: string
    }
  }
}
export function captureEvidenceProvenance(options: {
  cwd?: string
  extensionPath: string
}): Promise<EvidenceProvenance>
