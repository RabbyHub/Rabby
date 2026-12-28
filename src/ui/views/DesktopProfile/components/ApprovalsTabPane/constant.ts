// const ROW_SIZES = {
//   ROW_INNER_HEIGHT: /* 60 */ 54,
//   ROW_GAP: 8,
//   RISKY_ROW_INNER_HEIGHT: /* 96 */ 90,
// };

const ROW_SIZES = {
  ROW_INNER_HEIGHT: 56,
  ROW_GAP: 0,
  RISKY_ROW_INNER_HEIGHT: /* 96 */ 90,
};

export const ROW_HEIGHT = ROW_SIZES.ROW_INNER_HEIGHT + ROW_SIZES.ROW_GAP;
export const RISKY_ROW_HEIGHT =
  ROW_SIZES.RISKY_ROW_INNER_HEIGHT + ROW_SIZES.ROW_GAP;

/** On the desktop profile's tab, a table's body grows with its rows up to this. */
export const DESKTOP_TABLE_BODY_MAX_HEIGHT = 556;
