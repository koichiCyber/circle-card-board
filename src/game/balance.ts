/** Every number that decides who tends to win. Re-simulate after changing one. */
export const BALANCE = {
  /** Chance that a bot takes in a suggestion it was not part of. 1 = perfect memory. */
  botAttention: 0,
  /** Chance that a bot takes in that another player was publicly cleared. */
  botNoticesCleared: 0.35,
  /** Confidence a bot needs to accuse, and in the last round, when waiting loses anyway. */
  accuseAt: 0.8,
  accuseLastRoundAt: 0.34,
  /** Confidence the Accomplice bot needs to seize the answer. A miss loses it the game. */
  seizeAt: 0.5,
  /** Certainty a bot needs to shoot or arrest someone. */
  shootAt: 0.9,
  arrestAt: 0.8,
  lieChance: 0.5,
  /** First round the Accomplice may seize the answer in Team mode, by number of players. */
  seizeFromRound: { 3: 5, 4: 4, 5: 3, 6: 3 } as Record<number, number>,
  seizeFromRoundFfa: 5,
  /** The revolver stays locked early, and in 3-player games, where roles are too easy to work out. */
  gunFromRound: 5,
  gunMinPlayers: 4,
};
