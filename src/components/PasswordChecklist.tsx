import { CheckCircle2, Circle } from 'lucide-react'
import { getPasswordRequirements } from '../lib/format'

interface PasswordChecklistProps {
  password: string
}

export function PasswordChecklist({ password }: PasswordChecklistProps) {
  const checks = getPasswordRequirements(password)
  return (
    <ul className="mt-2 grid grid-cols-1 gap-1 rounded-xl bg-stone-50 px-3 py-2.5 text-xs sm:grid-cols-2">
      {checks.map((item) => (
        <li
          key={item.key}
          className={`flex items-center gap-1.5 ${
            item.passed ? 'font-medium text-emerald-700' : 'text-stone-500'
          }`}
        >
          {item.passed ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          ) : (
            <Circle className="h-3.5 w-3.5 shrink-0 text-stone-300" />
          )}
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
