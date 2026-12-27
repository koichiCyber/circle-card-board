/**
 * Card stories. The case: Lord Ashby, a shipping owner with houses in London
 * and Boston, came home to his manor dead inside his own locked travel trunk.
 * Nobody knows where he was killed, so any place on his route may be the scene.
 *
 * Every suspect has a motive and every weapon and place has a clue, so no card
 * reads as more guilty than another. Keep each story under about 110 characters:
 * it has to fit on the card.
 */
export const CASE_INTRO =
  'Lord Ashby came home dead, locked inside his own travel trunk. Six suspects have fled. Find out who killed him, with what, and where, but be careful: someone at your table may be protecting the killer.';

export const CARD_STORIES: Record<string, string> = {
  // Suspects: why they wanted him dead
  s0: 'His fiancée. She found his letters to another woman, and the new will that left her nothing.',
  s1: 'Ashby knew which case he had fixed. The blackmail was due again on Friday.',
  s2: 'Signed a false death certificate for Ashby once. Ashby kept the original.',
  s3: 'Hired from Boston to follow Ashby. His client stopped paying, but he never stopped following.',
  s4: 'Sold Ashby her family jewels to clear a debt. He told all of London they were glass.',
  s5: 'His brother drowned on an Ashby ship. He crossed an ocean to ask why.',

  // Weapons: what makes each one suspicious
  w0: 'One of a pair. The other is still on the mantel, thick with dust. This one was polished last night.',
  w1: 'A gift engraved "To A., with love". The initial of the sender has been scratched away.',
  w2: 'Six chambers, five bullets. Everyone heard a bang. Everyone says it was the storm.',
  w3: 'Cut from the old boiler last week. The plumber swears he never touched it.',
  w4: 'His favorite bottle, two glasses poured. Only one of them was finished.',
  w5: 'Missing from the garage since Tuesday. It came back cleaner than it left.',

  // Locations: why he might have died there
  l0: 'The door was locked from the inside. The window was not.',
  l1: 'A boatman saw two people walk out along the pier in the fog. He saw one walk back.',
  l2: 'Ashby had a table here under a false name. That night, somebody asked for him by the real one.',
  l3: 'One file is missing from the shelf. The last name in the sign-out book is Ashby.',
  l4: 'The orchids were watered at midnight. The gardener goes home at six.',
  l5: 'The clock stopped at 11:52. It takes a strong pair of hands to stop it.',
  l6: 'The last train left with an empty first-class seat. It was booked for Ashby.',
  l7: 'A game left half played. The chalk is fresh, and one cue is gone from the rack.',
  l8: 'Fresh drag marks lead to the trunk room. The cellar key hangs where anyone can reach it.',
};
