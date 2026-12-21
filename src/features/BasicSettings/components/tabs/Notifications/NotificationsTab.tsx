import TaskNotificationSettings from "./TaskNotificationSettings"
import { VerificationReminders } from "./VerificationReminders"

/** Keeps time-sensitive verification prompts separate from scheduled task results. */
export default function NotificationsTab() {
  return (
    <div className="space-y-density-6">
      <VerificationReminders />
      <TaskNotificationSettings />
    </div>
  )
}
