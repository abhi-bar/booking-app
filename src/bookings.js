const { bookings, nextBookingId } = require('./store')
const { getEventType, invalidateSlotsForBooking } = require('./slots')

const create = (payload) => {
    const eventType = getEventType(payload.eventTypeId)
    if (!eventType) throw new Error('unknown event type')

    const startsAt = new Date(payload.startsAt)
    const endsAt = new Date(startsAt.getTime() + eventType.durationMinutes * 60 * 1000)

    const clash = bookings.find((b) => b.startsAt === startsAt.toISOString())
    if (clash) throw new Error('that slot is already booked')

    const booking = {
        id: nextBookingId(),
        eventTypeId: payload.eventTypeId,
        attendeeName: payload.attendeeName,
        attendeeEmail: payload.attendeeEmail,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        status: 'confirmed',
        createdAt: new Date().toISOString()
    }

    bookings.push(booking)
    invalidateSlotsForBooking(booking)

    return booking
}

const list = () => {
    return bookings
        .filter((b) => b.status === 'confirmed')
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
}

// Simple cancel: remove the booking for that day so its slots become free again.
const cancel = (id) => {
    const index = bookings.findIndex((b) => b.id === id)
    if (index === -1) throw new Error('booking not found')

    const [booking] = bookings.splice(index, 1)
    invalidateSlotsForBooking(booking)

    return booking
}

module.exports = { create, list, cancel }
