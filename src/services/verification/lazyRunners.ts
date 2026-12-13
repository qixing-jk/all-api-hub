/** Defer loading the verification executor until a caller starts a probe. */
export const runApiVerificationProbe: typeof import("./aiApiVerification/apiVerificationService").runApiVerificationProbe =
  async (...args) => {
    const runner = await import("./aiApiVerification/apiVerificationService")
    return runner.runApiVerificationProbe(...args)
  }

/** Leave the provider SDK behind the same lazy boundary as other quality tests. */
export const runIdentityProbe: typeof import("./modelQuality/identityProbe").runIdentityProbe =
  async (...args) => {
    const runner = await import("./modelQuality/identityProbe")
    return runner.runIdentityProbe(...args)
  }

/** Preserve the streaming and cancellation contract across the loading boundary. */
export const runQuestionAnswerTest: typeof import("./modelQuality/questionAnswer").runQuestionAnswerTest =
  async (...args) => {
    const runner = await import("./modelQuality/questionAnswer")
    return runner.runQuestionAnswerTest(...args)
  }

/** Keep context probing and its tokenizer out of startup. */
export const runContextCapacity: typeof import("./modelQuality/contextCapacityRun").runContextCapacity =
  async (...args) => {
    const runner = await import("./modelQuality/contextCapacityRun")
    return runner.runContextCapacity(...args)
  }

/** Load the drawing executor when a drawing test is requested. */
export const runPelicanTest: typeof import("./modelQuality/pelican").runPelicanTest =
  async (...args) => {
    const runner = await import("./modelQuality/pelican")
    return runner.runPelicanTest(...args)
  }

/** Keep retrieval execution out of checkpoint and history initialization. */
export const runNeedleTest: typeof import("./modelQuality/needleRun").runNeedleTest =
  async (...args) => {
    const runner = await import("./modelQuality/needleRun")
    return runner.runNeedleTest(...args)
  }
