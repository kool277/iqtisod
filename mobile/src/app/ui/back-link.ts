import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { RouterLink } from '@angular/router'
import { Icon } from './icon'

@Component({
  selector: 'jb-back',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<a [routerLink]="to()" data-testid="back" class="-ml-1 inline-flex min-h-10 items-center text-sm text-accent-ink"><jb-icon name="chevron-left" [size]="20" />{{ label() }}</a>`,
})
export class BackLink {
  readonly to = input.required<string>()
  readonly label = input.required<string>()
}
