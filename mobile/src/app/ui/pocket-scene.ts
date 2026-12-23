import { ChangeDetectionStrategy, Component } from '@angular/core'
import { BRAND_MARK } from './brand-mark'

/** The pocket Jaybi is named after, with cards and coins, in CSS 3D (src/motion.css). Decorative. */
@Component({
  selector: 'jb-pocket-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', class: 'pocket-scene block' },
  template: `<div class="pocket-view"><div class="pocket-lean"><div class="pocket-stage">
    <span class="pocket-shadow"></span>
    <span class="pocket-back"></span>
    @for (card of cards; track card.z; let order = $index) {
      <span class="pocket-item" [style.--y]="card.y" [style.--z]="card.z" [style.--light]="card.light" [style.--edge]="card.edge" [style.--order]="order">
        @for (depth of sheets; track depth; let last = $last) {
          <span class="pocket-sheet" [attr.data-face]="last ? '' : null" [style.--dz]="depth + 'em'">
            @if (last) {
              <span class="pocket-chip"></span>
              <span class="pocket-line"></span>
            }
          </span>
        }
      </span>
    }
    @for (depth of walls; track depth) {
      <span class="pocket-wall" [style.--z]="depth + 'em'"></span>
    }
    <span class="pocket-front">
      <span class="pocket-stitch"></span>
      <span class="pocket-mark" dir="rtl" lang="ar">{{ mark }}</span>
    </span>
    @for (coin of coins; track coin.x) {
      <span class="pocket-coin" [style.--x]="coin.x" [style.--y]="coin.y" [style.--z]="coin.z">
        <span class="pocket-rim"></span>
        @for (depth of discs; track depth; let first = $first; let last = $last) {
          <span class="pocket-disc" [attr.data-face]="first || last ? '' : null" [style.--dz]="depth + 'em'" [style.--turn]="first ? '180deg' : '0deg'"></span>
        }
      </span>
    }
  </div></div></div>`,
})
export class PocketScene {
  protected readonly mark = BRAND_MARK
  protected readonly walls = [-1, -0.67, -0.33, 0, 0.33, 0.67, 1]
  protected readonly sheets = [-0.08, 0, 0.08]
  protected readonly discs = [-0.2, -0.1, 0, 0.1, 0.2]
  protected readonly cards = [
    { y: '-3.4em', z: '-0.7em', light: '#6be08a', edge: '#1f9d45' },
    { y: '-2em', z: '0em', light: '#ffb84d', edge: '#ee7b00' },
    { y: '-0.6em', z: '0.7em', light: '#9b8cff', edge: '#4b48c8' },
  ]
  protected readonly coins = [
    { x: '13.6em', y: '-2.2em', z: '1.5em' },
    { x: '-3.6em', y: '1.2em', z: '2.4em' },
  ]
}
