import type { BoardSlot } from '../types';

const BOARD_SLOTS_PER_SEAT = 3;
/** How far round the table from you the nearest opponent sits, with four or more players. */
const OPPONENT_ARC_START = (103 * Math.PI) / 180;

/** Where every card can lie, seen from seat 0. */
export function generateCircularSlots(seatCount: number): BoardSlot[] {
  const slots: BoardSlot[] = [];

  slots.push({
    id: 'deck-0',
    zone: 'deck',
    seatIndex: null,
    slotIndex: 0,
    position: { x: -1.35, y: 0.04, z: 0 },
    rotationY: 0,
    occupiedByCardId: null,
  });

  slots.push({
    id: 'discard-0',
    zone: 'discard',
    seatIndex: null,
    slotIndex: 0,
    position: { x: 1.35, y: 0.04, z: 0 },
    rotationY: 0,
    occupiedByCardId: null,
  });

  const centerCount = 3;
  const centerRadius = 1.9;
  for (let i = 0; i < centerCount; i++) {
    const angle = (i / centerCount) * Math.PI * 2;
    slots.push({
      id: `center-${i}`,
      zone: 'center',
      seatIndex: null,
      slotIndex: i,
      position: {
        x: Math.sin(angle) * centerRadius,
        y: 0.04,
        z: Math.cos(angle) * centerRadius,
      },
      rotationY: angle,
      occupiedByCardId: null,
    });
  }

  // Seat 0 gets the near side of the table to itself. The others share the far side,
  // so from your chair every opponent is in view, even with six players.
  const evenSpan = (Math.PI * 2) / seatCount;
  const firstAngle = seatCount > 3 ? Math.max(evenSpan, OPPONENT_ARC_START) : evenSpan;
  const sectorSpan =
    seatCount > 3 ? (Math.PI * 2 - firstAngle * 2) / (seatCount - 2) : evenSpan;
  const boardRadius = 3.95;
  const handRadius = 5.95;
  const handSlotsPerSeat = Math.max(5, Math.ceil(18 / seatCount));

  for (let seat = 0; seat < seatCount; seat++) {
    const seatAngle = seat === 0 ? 0 : firstAngle + (seat - 1) * sectorSpan;

    const boardArcStep = Math.min(0.32, sectorSpan * 0.22);
    const boardHalf = (BOARD_SLOTS_PER_SEAT - 1) / 2;
    for (let i = 0; i < BOARD_SLOTS_PER_SEAT; i++) {
      const angle = seatAngle + (i - boardHalf) * boardArcStep;
      slots.push({
        id: `board_slot-${seat}-${i}`,
        zone: 'board_slot',
        seatIndex: seat,
        slotIndex: i,
        position: {
          x: Math.sin(angle) * boardRadius,
          y: 0.04,
          z: Math.cos(angle) * boardRadius,
        },
        rotationY: angle,
        occupiedByCardId: null,
      });
    }

    const handArcStep = Math.min(0.18, (sectorSpan * 0.72) / handSlotsPerSeat);
    const handHalf = (handSlotsPerSeat - 1) / 2;
    for (let i = 0; i < handSlotsPerSeat; i++) {
      const angle = seatAngle + (i - handHalf) * handArcStep;
      slots.push({
        id: `hand-${seat}-${i}`,
        zone: 'hand',
        seatIndex: seat,
        slotIndex: i,
        position: {
          x: Math.sin(angle) * handRadius,
          y: 0.05,
          z: Math.cos(angle) * handRadius,
        },
        rotationY: angle,
        occupiedByCardId: null,
      });
    }
  }

  return slots;
}
