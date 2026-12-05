import type { LucideIcon } from 'lucide-react'

export function EmptyState({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon
  title: string
  detail: string
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">
        <Icon size={21} />
      </div>
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  )
}
