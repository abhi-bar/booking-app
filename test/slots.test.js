const { expect } = require('chai')
const { availability, bookings } = require('../src/store')
const bookingsService = require('../src/bookings')
const {
    getSlots,
    overlaps,
    toInstant,
    toLocalTime,
    applyBuffer,
    slotsByDate,
    invalidateSlotsForDate
} = require('../src/slots')

describe('slots', () => {
    beforeEach(() => {
        slotsByDate.clear()
        bookings.length = 0
    })

    it('builds a slot list for a working day', () => {
        const slots = getSlots('strategy-call', '2026-09-14')
        expect(slots.length).to.be.greaterThan(0)
    })

    it('returns nothing on a weekend', () => {
        const slots = getSlots('strategy-call', '2026-09-13')
        expect(slots.length).to.equal(0)
    })

    it('converts a wall clock time to an instant and back', () => {
        const instant = toInstant('2026-09-14', '18:00')
        expect(toLocalTime(instant)).to.equal('18:00')
    })

    it('spots an overlapping booking', () => {
        const slot = {
            startsAt: toInstant('2026-09-14', '18:00'),
            endsAt: toInstant('2026-09-14', '19:00')
        }
        const booking = {
            startsAt: toInstant('2026-09-14', '18:30').toISOString(),
            endsAt: toInstant('2026-09-14', '19:30').toISOString()
        }
        expect(overlaps(slot, booking)).to.equal(true)
    })

    it('does not shrink weekday availability across refreshes', () => {
        const before = availability.map((w) => ({ ...w }))

        getSlots('strategy-call', '2026-09-14')
        getSlots('strategy-call', '2026-09-14')
        getSlots('intro-call', '2026-09-14')
        getSlots('strategy-call', '2026-09-14')

        expect(availability).to.deep.equal(before)
    })

    it('keeps the same slots for strategy -> intro -> strategy', () => {
        const first = getSlots('strategy-call', '2026-09-14')
        getSlots('intro-call', '2026-09-14')
        const again = getSlots('strategy-call', '2026-09-14')

        expect(again).to.deep.equal(first)
    })

    it('does not let one calendar date mutate another sharing the same weekday', () => {
        const thuA = '2026-09-10'
        const thuB = '2026-09-17'

        const a1 = getSlots('strategy-call', thuA)
        getSlots('strategy-call', thuA)
        getSlots('intro-call', thuA)
        const a2 = getSlots('strategy-call', thuA)
        const b1 = getSlots('strategy-call', thuB)

        expect(a2).to.deep.equal(a1)
        expect(b1.map((s) => s.localTime)).to.deep.equal(a1.map((s) => s.localTime))
        expect(availability.find((w) => w.day === 'thu').end).to.equal('19:00')
    })

    it('applyBuffer copies windows without reducing end', () => {
        const template = availability.filter((w) => w.day === 'mon')
        const originalEnd = template[0].end
        const eventType = { bufferMinutes: 60 }

        const buffered = applyBuffer(template, eventType)

        expect(buffered[0].end).to.equal('19:00')
        expect(template[0].end).to.equal(originalEnd)
        expect(buffered[0]).to.not.equal(template[0])
    })

    it('offers a 6:00 pm strategy slot when hours end at 19:00', () => {
        const slots = getSlots('strategy-call', '2026-09-14')
        const last = slots[slots.length - 1]

        expect(last.localTime).to.equal('18:00')
        expect(last.endsAt).to.equal(toInstant('2026-09-14', '19:00').toISOString())
    })

    it('treats an existing booking buffer as busy on that day', () => {
        const date = '2026-09-14'
        bookingsService.create({
            eventTypeId: 'strategy-call',
            attendeeName: 'Nine',
            attendeeEmail: 'nine@example.com',
            startsAt: toInstant(date, '09:00').toISOString()
        })

        const slots = getSlots('strategy-call', date)
        expect(slots.some((s) => s.localTime === '09:00')).to.equal(false)
        expect(slots.some((s) => s.localTime === '10:00')).to.equal(false)
        expect(slots.some((s) => s.localTime === '11:00')).to.equal(true)
    })

    it('caches per date and drops only that date on invalidate', () => {
        getSlots('strategy-call', '2026-09-14')
        getSlots('strategy-call', '2026-09-15')

        expect(slotsByDate.has('2026-09-14:strategy-call')).to.equal(true)
        expect(slotsByDate.has('2026-09-15:strategy-call')).to.equal(true)

        invalidateSlotsForDate('2026-09-14')

        expect(slotsByDate.has('2026-09-14:strategy-call')).to.equal(false)
        expect(slotsByDate.has('2026-09-15:strategy-call')).to.equal(true)
    })

    it('only uses bookings for the requested date when computing slots', () => {
        const date = '2026-09-14'
        const otherDate = '2026-09-15'
        const startsAt = toInstant(date, '10:00').toISOString()

        bookingsService.create({
            eventTypeId: 'strategy-call',
            attendeeName: 'Other Day',
            attendeeEmail: 'other@example.com',
            startsAt: toInstant(otherDate, '10:00').toISOString()
        })

        const slots = getSlots('strategy-call', date)
        expect(slots.some((s) => s.startsAt === startsAt)).to.equal(true)
    })

    it('removes a cancelled booking and frees that day slot', () => {
        const date = '2026-09-14'
        const startsAt = toInstant(date, '10:00').toISOString()

        const booking = bookingsService.create({
            eventTypeId: 'strategy-call',
            attendeeName: 'Guest',
            attendeeEmail: 'guest@example.com',
            startsAt
        })

        expect(getSlots('strategy-call', date).some((s) => s.startsAt === startsAt)).to.equal(false)

        bookingsService.cancel(booking.id)

        expect(bookings.find((b) => b.id === booking.id)).to.equal(undefined)
        expect(bookingsService.list().some((b) => b.id === booking.id)).to.equal(false)
        expect(getSlots('strategy-call', date).some((s) => s.startsAt === startsAt)).to.equal(true)
    })
})
