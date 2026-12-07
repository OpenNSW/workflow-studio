/**
 * The colours of every region and block visual: the collapsed box, its count on the minimap and the panel notices about
 * collapsed blocks. They have a Radix scale of their own, so a box never reads as a gateway or a warning, which are amber.
 */
export const REGION_SCALE = 'purple' as const

/** Class names and CSS values in `REGION_SCALE`; Radix steps keep their contrast in light and dark. */
export const REGION_TONE = {
  /** The box's fill: the scale's translucent step 3 over the panel colour, so the canvas dots don't show through. */
  fill: 'linear-gradient(var(--purple-a3), var(--purple-a3)), var(--color-panel-solid)',
  /** The stacked card drawn behind the box. */
  stack: '5px 5px 0 -1px var(--color-panel-solid), 5px 5px 0 0 var(--purple-7)',
  border: 'border-(--purple-8)',
  /** Labels and counts. */
  text: 'text-(--purple-11)',
  /** The name. */
  strong: 'text-(--purple-12)',
  /** The expand control under the pointer. */
  hover: 'hover:bg-(--purple-a5)',
  /** A panel notice's background. */
  notice: 'bg-(--purple-a3)',
  /** The box on the minimap. */
  minimap: 'var(--purple-8)',
} as const
