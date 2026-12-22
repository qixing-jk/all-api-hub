import { describe, expect, it } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import {
  classifySiblingStatusDto,
  getCheckInFamilyDiscriminators,
  SIBLING_DTO_VERDICTS,
  SIBLING_STATUS_DTO_DISCRIMINATORS,
} from "~/services/apiService/sub2api/checkin/siblingStatusContracts"

const CLAWHUD_DTO = {
  enabled: true,
  checked_in_today: true,
  today_amount: 1.14,
  total_count: 1,
  total_amount: 1.14,
}
const FREE_API_DTO = {
  enabled: true,
  checked_in_today: false,
  min_amount: 1,
  max_amount: 999,
}
const SHARED_REWARD_FIELDS = { ...FREE_API_DTO, ...CLAWHUD_DTO }
const FREE_API_HISTORY = { recent: [] }
const CLAWHUD_CALENDAR = { today: "2026-10-11", timezone: "Asia/Taipei" }
const GENIUS_DTO = {
  enabled: true,
  today_checked_in: false,
  recent_records: [],
}
const BIZDECIPHER_DTO = {
  date: "2026-11-24",
  free_claimed: false,
  balance: 8,
  credit_balance: 40,
}
const TOKEN_FUTURE_DTO = {
  enabled: true,
  checked_in: false,
  server_date: "2026-11-24",
  timezone: "Asia/Shanghai",
}

describe("sibling status DTO discriminators", () => {
  it("declares exactly the methods sharing the user checkin status family", () => {
    expect(
      SIBLING_STATUS_DTO_DISCRIMINATORS.map((entry) => entry.methodId).sort(),
    ).toEqual([
      "bizdecipher:free-checkin",
      "clawhud:daily-checkin",
      "freeapi:daily-checkin",
      "genius-programmer:daily-checkin",
      "hanhegufei:daily-checkin",
      "huihui:daily-checkin",
      "tokenfuture:daily-checkin",
      "vc:daily-checkin",
      "xingchi:daily-checkin",
    ])
  })

  it("keeps every entry on the shared user checkin path family", () => {
    expect(
      new Set(getCheckInFamilyDiscriminators().map((entry) => entry.endpoint)),
    ).toEqual(new Set(["/api/v1/user/checkin", "/api/v1/user/checkin/status"]))
    expect(
      getCheckInFamilyDiscriminators(
        AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
      ),
    ).toHaveLength(1)
  })

  it.each([
    [
      AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
      BIZDECIPHER_DTO,
      SIBLING_DTO_VERDICTS.Own,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      BIZDECIPHER_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
      BIZDECIPHER_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
      CLAWHUD_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
      GENIUS_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
      FREE_API_DTO,
      SIBLING_DTO_VERDICTS.Own,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      CLAWHUD_DTO,
      SIBLING_DTO_VERDICTS.Own,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
      { ...SHARED_REWARD_FIELDS, ...FREE_API_HISTORY },
      SIBLING_DTO_VERDICTS.Own,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      { ...SHARED_REWARD_FIELDS, ...CLAWHUD_CALENDAR },
      SIBLING_DTO_VERDICTS.Own,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
      GENIUS_DTO,
      SIBLING_DTO_VERDICTS.Own,
    ],
    // The Genius Programmer fork answers today_checked_in; the other two
    // deployments answer checked_in_today. Each side must read the other as a
    // contract served elsewhere, not as a malformed probe.
    [
      AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
      GENIUS_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      GENIUS_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
      FREE_API_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
      CLAWHUD_DTO,
      SIBLING_DTO_VERDICTS.Foreign,
    ],
    // A payload that carries only the shared checked_in_today names matches
    // neither discriminating fingerprint, so it stays unknown: the table
    // cannot claim it belongs elsewhere.
    [
      AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
      { enabled: true, checked_in_today: false },
      SIBLING_DTO_VERDICTS.Unknown,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      { enabled: true, checked_in_today: false },
      SIBLING_DTO_VERDICTS.Unknown,
    ],
  ] as const)("classifies %s against %j as %s", (methodId, data, verdict) => {
    expect(classifySiblingStatusDto(methodId, data)).toBe(verdict)
  })

  it.each([
    [
      AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
      { ...BIZDECIPHER_DTO, date: "2026-02-30" },
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
      { ...BIZDECIPHER_DTO, credit_balance: Number.NaN },
    ],
    [AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn, { enabled: true }],
    [AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn, { checked_in_today: false }],
    [
      AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
      { enabled: "true", checked_in_today: false },
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
      { today_checked_in: false },
    ],
  ] as const)(
    "keeps an unrecognized %s payload unknown: %j",
    (methodId, data) => {
      expect(classifySiblingStatusDto(methodId, data)).toBe(
        SIBLING_DTO_VERDICTS.Unknown,
      )
    },
  )

  it("does not mistake unrelated eligibility metadata for a completion flag", () => {
    expect(
      classifySiblingStatusDto(AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn, {
        ...FREE_API_DTO,
        eligible: true,
      }),
    ).toBe(SIBLING_DTO_VERDICTS.Own)
  })
  it("never classifies an unregistered method", () => {
    expect(
      classifySiblingStatusDto(
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        FREE_API_DTO,
      ),
    ).toBe(SIBLING_DTO_VERDICTS.Unknown)
    expect(classifySiblingStatusDto(undefined, GENIUS_DTO)).toBe(
      SIBLING_DTO_VERDICTS.Unknown,
    )
  })

  it.each([
    { ...TOKEN_FUTURE_DTO, ...BIZDECIPHER_DTO },
    { ...TOKEN_FUTURE_DTO, ...FREE_API_DTO },
    { ...TOKEN_FUTURE_DTO, claimed_today: true },
  ])(
    "keeps mixed completion fields from matching any contract: %j",
    (status) => {
      for (const { methodId } of getCheckInFamilyDiscriminators()) {
        expect(classifySiblingStatusDto(methodId, status)).toBe(
          SIBLING_DTO_VERDICTS.Mixed,
        )
      }
    },
  )

  it.each([
    SHARED_REWARD_FIELDS,
    { ...SHARED_REWARD_FIELDS, ...FREE_API_HISTORY, ...CLAWHUD_CALENDAR },
  ])(
    "rejects two complete fingerprints sharing a completion field: %j",
    (status) => {
      for (const { methodId } of getCheckInFamilyDiscriminators()) {
        expect(classifySiblingStatusDto(methodId, status)).toBe(
          SIBLING_DTO_VERDICTS.Mixed,
        )
      }
    },
  )

  it.each(["Not/A_Zone", "UTC"])(
    "does not recognize %s as TokenFuture calendar evidence",
    (timezone) => {
      for (const { methodId } of getCheckInFamilyDiscriminators()) {
        expect(
          classifySiblingStatusDto(methodId, { ...TOKEN_FUTURE_DTO, timezone }),
        ).toBe(SIBLING_DTO_VERDICTS.Unknown)
      }
    },
  )

  it("requires a discriminator not to match its owner's sibling sample", () => {
    // The sample documents a payload the entry must NOT claim as its own; a
    // table entry that swallowed it would erase the distinction it exists for.
    for (const entry of getCheckInFamilyDiscriminators()) {
      expect(entry.ownDtoMatches(entry.siblingDtoSample)).toBe(false)
    }
  })
})
