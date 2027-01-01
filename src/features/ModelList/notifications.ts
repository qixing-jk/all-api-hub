import toast from "~/lib/notify"

/** Keep the latest success clear of the dock, mobile sheet and account controls. */
export function showModelListSuccess(message: string) {
  toast.success(message, { id: "model-list-success", position: "top-center" })
}
