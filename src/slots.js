const { HOST, availability, eventTypes, bookings } = require('./store')

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

// Per-calendar-date cache of computed free slots.
// Key: `${dateStr}:${eventTypeId}` → slot list.
// Weekday `availability` remains the only hours source of truth; this map never stores hours.
const slotsByDate = new Map()

const getEventType = (eventTypeId) => eventTypes.find((e) => e.id === eventTypeId)

const pad = (n) => String(n).padStart(2, '0')

const minutesOf = (hhmm) => {
    const [hours, minutes] = hhmm.split(':').map(Number)
    return hours * 60 + minutes
}

const asTime = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

const cacheKey = (eventTypeId, dateStr) => `${dateStr}:${eventTypeId}`

const dateFromInstant = (iso) => {
    const shifted = new Date(new Date(iso).getTime() + HOST.offsetMinutes * 60 * 1000)
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}

// Drop every cached slot list for one calendar day (all event types).
// Other days / other weeks keep their entries — one day's bookings do not touch them.
const invalidateSlotsForDate = (dateStr) => {
    for (const key of slotsByDate.keys()) {
        if (key.startsWith(`${dateStr}:`)) slotsByDate.delete(key)
    }
}

const invalidateSlotsForBooking = (booking) => {
    invalidateSlotsForDate(dateFromInstant(booking.startsAt))
}

// '2026-08-13' + '09:00' -> the UTC instant for that wall clock time in the host's timezone
const toInstant = (dateStr, hhmm) => {
    const [year, month, day] = dateStr.split('-').map(Number)
    const [hours, minutes] = hhmm.split(':').map(Number)
    const utc = Date.UTC(year, month - 1, day, hours, minutes)
    return new Date(utc - HOST.offsetMinutes * 60 * 1000)
}

// the reverse: a UTC instant -> the host's wall clock time, '18:00'
const toLocalTime = (instant) => {
    const shifted = new Date(instant.getTime() + HOST.offsetMinutes * 60 * 1000)
    return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
}

const dayKeyFor = (dateStr) => {
    const [year, month, day] = dateStr.split('-').map(Number)
    return DAY_KEYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}

// Busy = meeting + that booking's buffer. Buffer does not shrink the day's hours.
const overlaps = (slot, booking) => {
    const bookedType = getEventType(booking.eventTypeId)
    const bufferMs = (bookedType ? bookedType.bufferMinutes : 0) * 60 * 1000
    const bookingStart = new Date(booking.startsAt)
    const bookingBusyEnd = new Date(new Date(booking.endsAt).getTime() + bufferMs)
    return slot.startsAt < bookingBusyEnd && slot.endsAt > bookingStart
}

// Only confirmed bookings on this host-local calendar day.
// Other days' events never enter the overlap check for this date.
const bookingsForDate = (dateStr) =>
    bookings.filter(
        (b) => b.status === 'confirmed' && dateFromInstant(b.startsAt) === dateStr
    )

// Copy windows only — do not subtract buffer from end.
// Working hours stay full (e.g. 09:00–19:00); buffer is enforced via overlaps on bookings.
const applyBuffer = (windows, _eventType) => {
    return windows.map((w) => ({
        day: w.day,
        start: w.start,
        end: w.end
    }))
}

const computeSlots = (eventTypeId, dateStr) => {
    const eventType = getEventType(eventTypeId)
    if (!eventType) return []

    const template = availability.filter((w) => w.day === dayKeyFor(dateStr))
    if (!template.length) return []

    const windows = applyBuffer(template, eventType)
    const dayBookings = bookingsForDate(dateStr)
    const durationMs = eventType.durationMinutes * 60 * 1000

    const slots = []

    windows.forEach((window) => {
        const windowStart = toInstant(dateStr, window.start)
        const windowEnd = toInstant(dateStr, window.end)
        let cursor = windowStart

        while (cursor < windowEnd) {
            const endsAt = new Date(cursor.getTime() + durationMs)
            // Meeting must finish by working-hours end; buffer may extend past that.
            if (endsAt > windowEnd) break

            const slot = { startsAt: new Date(cursor), endsAt }
            const taken = dayBookings.some((b) => overlaps(slot, b))

            if (!taken) {
                slots.push({
                    startsAt: slot.startsAt.toISOString(),
                    endsAt: slot.endsAt.toISOString(),
                    localTime: toLocalTime(slot.startsAt)
                })
            }

            cursor = endsAt
        }
    })

    return slots
}

const getSlots = (eventTypeId, dateStr) => {
    const key = cacheKey(eventTypeId, dateStr)
    if (slotsByDate.has(key)) return slotsByDate.get(key)

    const slots = computeSlots(eventTypeId, dateStr)
    slotsByDate.set(key, slots)
    return slots
}

module.exports = {
    getSlots,
    getEventType,
    overlaps,
    toInstant,
    toLocalTime,
    applyBuffer,
    invalidateSlotsForDate,
    invalidateSlotsForBooking,
    slotsByDate,
    minutesOf,
    asTime
}
