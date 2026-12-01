import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { expect, it, vi } from "vitest"

import { exportShareSnapshotWithToast } from "~/features/ShareSnapshots/utils/exportShareSnapshotWithToast"
import toast from "~/lib/notify"
import { exportShareSnapshot } from "~/services/sharing/shareSnapshots"
import { SHARE_SNAPSHOT_EXPORT_METHODS } from "~/services/sharing/shareSnapshots/constants"
import { buildShareSnapshotPayload } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const { customToast } = vi.hoisted(() => ({
  customToast:
    vi.fn<(renderBody: (instance: { id: string }) => ReactNode) => void>(),
}))

vi.mock("~/lib/notify", () => ({
  default: { custom: customToast, error: vi.fn(), success: vi.fn() },
}))
vi.mock("~/services/sharing/shareSnapshots", () => ({
  exportShareSnapshot: vi.fn(),
}))
vi.mock("~/utils/i18n/core", () => ({ t: (key: string) => key }))

it("reports a rejected caption copy and lets the user retry from the export toast", async () => {
  const user = userEvent.setup()
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValueOnce(new Error("Clipboard unavailable"))
  const caption = "Public share caption"
  vi.mocked(exportShareSnapshot).mockResolvedValue({
    caption,
    didCopyCaption: false,
    didCopyImage: false,
    filename: "snapshot.png",
    method: SHARE_SNAPSHOT_EXPORT_METHODS.Download,
  })

  try {
    await exportShareSnapshotWithToast({ payload: buildShareSnapshotPayload() })
    const [renderBody] = atIndex(customToast.mock.calls, 0)
    render(renderBody({ id: "caption" }))
    const copy = screen.getByRole("button", {
      name: "shareSnapshots:toast.copyCaption",
    })

    await user.click(copy)

    expect(writeText).toHaveBeenCalledWith(caption)
    expect(toast.error).toHaveBeenCalledWith("common:feedback.copyFailed")
    expect(toast.success).not.toHaveBeenCalledWith(
      "messages:toast.success.shareSnapshotCaptionCopied",
    )

    await user.click(copy)

    expect(writeText).toHaveBeenCalledTimes(2)
    expect(toast.success).toHaveBeenCalledWith(
      "messages:toast.success.shareSnapshotCaptionCopied",
    )
  } finally {
    writeText.mockRestore()
  }
})
