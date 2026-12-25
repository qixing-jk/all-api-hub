import { expect, it, vi } from "vitest"

import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  classifyResourceChangedMutation,
  mapMutationOperation,
} from "~/services/apiAdapters/accountKeyResources/operationErrors"
import {
  ACCOUNT_KEY_MUTATION_CERTAINTIES,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { ApiError } from "~/services/apiTransport/errors"

it("only classifies an actual rejected baseline comparison as not applied", () => {
  const failure = { code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ResourceChanged }
  expect(
    classifyResourceChangedMutation(new AccountKeyResourceError(failure)),
  ).toBe(ACCOUNT_KEY_MUTATION_CERTAINTIES.NotApplied)
  expect(classifyResourceChangedMutation({ failure })).toBeUndefined()
})

it("keeps other errors unclassified for the mutation runner to inspect", () => {
  expect(
    classifyResourceChangedMutation(
      new AccountKeyResourceError({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
      }),
    ),
  ).toBeUndefined()
  expect(
    classifyResourceChangedMutation(new Error("resource_changed")),
  ).toBeUndefined()
  expect(classifyResourceChangedMutation(null)).toBeUndefined()
})

it("keeps a thrown HTTP 429 mutation uncertain and does not retry it", async () => {
  const request = vi.fn(async () => {
    throw new ApiError("Too Many Requests", 429, "/api/token/")
  })

  await expect(
    mapMutationOperation(request, mapAccountKeyResourceFailure),
  ).rejects.toMatchObject({
    mutationCertainty: ACCOUNT_KEY_MUTATION_CERTAINTIES.PossiblyApplied,
    failure: {
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
      rateLimited: true,
    },
  })
  expect(request).toHaveBeenCalledTimes(1)
})
