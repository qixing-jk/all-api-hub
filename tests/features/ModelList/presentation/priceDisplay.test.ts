import { expect, it } from "vitest"

import {
  projectPrice,
  projectQuote,
} from "~/features/ModelList/presentation/priceDisplay"

it("keeps the published amount when conversion would overflow either display", () => {
  const price = { amount: 2, currency: "USD" as const }
  expect(projectPrice(price, { target: "CNY" }, 7).main).toEqual({
    amount: 14,
    currency: "CNY",
  })
  for (const target of ["CNY", "USD"] as const)
    expect(projectPrice(price, { target, showReference: true }, 1e308)).toEqual(
      { main: price, converted: false },
    )
})

it("retains a converted quote's exact total alongside its published amount", () => {
  const amount = 1.23456789
  const quote = {
    currency: "CNY" as const,
    amount,
    unit: "request" as const,
    status: "complete" as const,
    source: { kind: "catalog" as const },
    matchedRules: [],
    issues: [],
    lines: [],
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          request: {
            amount: amount / 7,
            currency: "USD" as const,
            per: 1,
            unit: "request" as const,
          },
        },
      },
    ],
  }
  expect(
    projectQuote(quote, amount, { target: "CNY", showReference: true }, 7),
  ).toEqual({
    main: { amount, currency: "CNY" },
    reference: { amount: amount / 7, currency: "USD" },
    converted: true,
  })
})
