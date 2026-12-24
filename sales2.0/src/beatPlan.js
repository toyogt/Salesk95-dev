const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_SET = new Set(DAYS)

const emailKey = (value) => String(value || '').trim().toLowerCase()
const normalizeDay = (value) => {
  const day = String(value || '').trim().toLowerCase()
  if (day.startsWith('flex')) return 'Flexible'
  return DAYS.find((item) => item.toLowerCase() === day || item.slice(0, 3).toLowerCase() === day.slice(0, 3)) || ''
}
const daysOf = (value) => (Array.isArray(value) ? value : String(value || '').split(/[,|]/)).map(normalizeDay).filter(Boolean)
const distributorIdsOf = (value) => (Array.isArray(value) ? value : String(value || '').split(/[,|]/)).map((item) => String(item || '').trim()).filter(Boolean)
const isoDate = (value) => String(value || '').slice(0, 10)

export function weekdayForDate(value) {
  const date = new Date(`${isoDate(value)}T12:00:00+05:30`)
  return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(date)
}

export function dateForWeekday(day, reference) {
  const name = normalizeDay(day)
  if (!name) return isoDate(reference)
  const [year, month, date] = isoDate(reference).split('-').map(Number)
  const base = new Date(Date.UTC(year, month - 1, date))
  const currentIndex = (base.getUTCDay() + 6) % 7
  const targetIndex = DAYS.indexOf(name)
  if (targetIndex < 0) return isoDate(reference)
  base.setUTCDate(base.getUTCDate() + targetIndex - currentIndex)
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}-${String(base.getUTCDate()).padStart(2, '0')}`
}

const parityFor = (date, anchor, cycleWeeks) => {
  const selected = Date.parse(`${isoDate(date)}T00:00:00Z`)
  const start = Date.parse(`${isoDate(anchor || '2026-11-02')}T00:00:00Z`)
  const cycle = Math.max(1, Number(cycleWeeks) || 2)
  const weeks = Math.floor((selected - start) / (7 * 86400000))
  return ((weeks % cycle) + cycle) % cycle + 1
}

export function getBeatPlanForDate(rules = [], email, date) {
  const normalizedEmail = emailKey(email)
  const userRules = (Array.isArray(rules) ? rules : []).filter((rule) => {
    const ruleEmail = emailKey(rule.userEmail ?? rule.user_email)
    return ruleEmail === normalizedEmail && (rule.isActive ?? rule.is_active) !== false
  })
  const weekday = weekdayForDate(date)
  if (!DAY_SET.has(weekday)) return { weekday, custom: userRules.length > 0, active: false, distributorIds: [] }
  if (!userRules.length) return { weekday, custom: false, active: true, distributorIds: [] }

  const activeRules = userRules.filter((rule) => {
    const cycle = Number(rule.cycleWeeks ?? rule.cycle_weeks) || 2
    const anchor = rule.anchorMonday ?? rule.anchor_monday
    const parity = parityFor(date, anchor, cycle)
    const ruleParity = Number(rule.weekParity ?? rule.week_parity)
    return ruleParity === parity && daysOf(rule.days ?? rule.visitDays ?? rule.visit_days).includes(weekday)
  })
  const distributorIds = [...new Set(activeRules.flatMap((rule) => distributorIdsOf(rule.distributorIds ?? rule.distributor_ids)))]
  return { weekday, custom: true, active: distributorIds.length > 0, distributorIds }
}

export function isOutletOnBeat(outlet, rules = [], email, date) {
  if (!outlet) return false
  const plan = getBeatPlanForDate(rules, email, date)
  const assignedDay = normalizeDay(outlet.visitDay ?? outlet.visit_day)
  if (assignedDay !== 'Flexible' && assignedDay !== plan.weekday) return false
  if (!plan.custom) return plan.active
  return plan.active && plan.distributorIds.includes(String(outlet.distributorId ?? outlet.distributor_id))
}

export function currentWeekDays(reference) {
  return DAYS.map((day) => ({ day, date: dateForWeekday(day, reference) }))
}
