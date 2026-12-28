import type { GraphNodeStatus } from './types'

/**
 * SHAPE per workflow status: the only mark of the status while the colour of a
 * node stands for its folder or tag, and the colour-free second mark while it
 * stands for the status.
 *
 * Shapes instead of the signs of the chips (`42-marke.css`): a node is only a
 * few pixels wide (`nodeRadius` in `layout.ts`). The signs blur at that size,
 * the silhouettes circle, diamond, triangle and square do not.
 *
 * A module of its own, so that the difference is testable and the legend draws
 * the same shapes as the canvas. All shapes stand in the circle of radius `r`,
 * so label distance and halo hold for each of them.
 */
export type StatusShape =
  /** `<circle r>` */
  | { readonly kind: 'circle'; readonly r: number }
  /** `<path d>` */
  | { readonly kind: 'path'; readonly d: string }

const round = (value: number) => Math.round(value * 100) / 100

export function statusShape(status: GraphNodeStatus, r: number): StatusShape {
  switch (status) {
    case 'released':
      return { kind: 'circle', r }
    case 'review':
      // Raute: Quadrat auf der Spitze, Ecken auf dem Umkreis.
      return { kind: 'path', d: `M0 ${round(-r)}L${round(r)} 0L0 ${round(r)}L${round(-r)} 0Z` }
    case 'working': {
      // Gleichseitiges Dreieck, Spitze oben (Ecken bei 0°/120°/240° auf dem
      // Umkreis). Optisch leichter als der Kreis, deshalb 12 % größer gerechnet
      // — bei gleichem r wirkte es merklich kleiner als die drei anderen.
      const t = r * 1.12
      return {
        kind: 'path',
        d: `M0 ${round(-t)}L${round(t * 0.866)} ${round(t * 0.5)}L${round(-t * 0.866)} ${round(t * 0.5)}Z`,
      }
    }
    case 'archived': {
      // Achsenparalleles Quadrat. Halbe Seite 0,8 r ergibt annähernd die Fläche
      // des Kreises (2,56 r² gegen 3,14 r²) bei gleicher Höhe wie die Raute.
      const s = round(r * 0.8)
      return { kind: 'path', d: `M${-s} ${-s}H${s}V${s}H${-s}Z` }
    }
  }
}
