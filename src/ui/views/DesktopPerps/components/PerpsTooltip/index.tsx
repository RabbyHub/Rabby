import React from 'react';
import { Tooltip, TooltipProps } from 'antd';
import clsx from 'clsx';
import styles from './index.module.css';

// Hover-tip spec for the Perps pro page (design review 26.11):
//   - the arrow tip sits 3px from the trigger;
//   - the arrow points at the trigger's center;
//   - edge-aligned bubbles keep the arrow 6px clear of the bubble edge.
// The arrow is 16px wide and 8px tall, outside the bubble. "6px clear" puts
// the bubble edge 8 + 6 = 14px past the trigger's center. Anchoring the edge
// placements to the trigger's *center* point (`tc` / `bc`) expresses that
// without measuring the trigger; ./index.module.css puts their arrow there.
const GAP = 3 + 8;
const EDGE = 14;

const overflow = { adjustX: 1, adjustY: 1 };
const targetOffset = [0, 0];

// The edge placements place their arrow from CSS (`autoArrow: false`); the
// others center it on the trigger. rc-trigger flips between these entries
// when the bubble would overflow the viewport.
const PLACEMENTS: NonNullable<TooltipProps['builtinPlacements']> = {
  top: { points: ['bc', 'tc'], offset: [0, -GAP], overflow, targetOffset },
  bottom: { points: ['tc', 'bc'], offset: [0, GAP], overflow, targetOffset },
  left: { points: ['cr', 'cl'], offset: [-GAP, 0], overflow, targetOffset },
  right: { points: ['cl', 'cr'], offset: [GAP, 0], overflow, targetOffset },
  topLeft: {
    points: ['bl', 'tc'],
    offset: [-EDGE, -GAP],
    overflow,
    targetOffset,
    autoArrow: false,
  },
  topRight: {
    points: ['br', 'tc'],
    offset: [EDGE, -GAP],
    overflow,
    targetOffset,
    autoArrow: false,
  },
  bottomLeft: {
    points: ['tl', 'bc'],
    offset: [-EDGE, GAP],
    overflow,
    targetOffset,
    autoArrow: false,
  },
  bottomRight: {
    points: ['tr', 'bc'],
    offset: [EDGE, GAP],
    overflow,
    targetOffset,
    autoArrow: false,
  },
};

interface PerpsTooltipProps extends Omit<TooltipProps, 'classNames'> {
  classNames?: { root?: string; container?: string; arrow?: string };
}

/**
 * Tooltip for the Perps pro page. Same props as antd's Tooltip for the cases
 * used here.
 */
export const PerpsTooltip: React.FC<PerpsTooltipProps> = ({
  rootClassName,
  classNames,
  ...rest
}) => (
  <Tooltip
    rootClassName={clsx('rectangle', styles.tooltip, rootClassName)}
    classNames={{ ...classNames, arrow: clsx(styles.arrow, classNames?.arrow) }}
    builtinPlacements={PLACEMENTS}
    {...rest}
  />
);

export default PerpsTooltip;
