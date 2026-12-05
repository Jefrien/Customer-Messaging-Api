import type { ConversationActivity } from "../lib/api";
import { timeLabel } from "../lib/presentation";

export function InternalActivity({
  activity,
}: {
  activity: ConversationActivity;
}) {
  return (
    <div className="pipeline-activity-row">
      <span>{activity.summary}</span>
      <time>{timeLabel(activity.createdAt)}</time>
    </div>
  );
}
