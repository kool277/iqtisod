import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input } from '@angular/core'
import {
  Archive, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BookOpen, Briefcase, ChevronLeft, ChevronRight, Copy, CreditCard, Ellipsis, ExternalLink, Eye, EyeOff,
  Heart, House, KeyRound, LayoutDashboard, Lock, LockKeyhole, Monitor, Moon, Paperclip, Pencil, Plane, Plus, RefreshCw, Repeat, Search, Shield, ShieldAlert,
  Star, StickyNote, Sun, Trash2, UserRound, Vault, Wallet, X, createElement, type IconNode,
} from 'lucide'

const ICONS = {
  archive: Archive, 'arrow-down-left': ArrowDownLeft, 'arrow-left-right': ArrowLeftRight, 'arrow-up-right': ArrowUpRight, 'book-open': BookOpen, briefcase: Briefcase,
  'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, copy: Copy, 'credit-card': CreditCard, ellipsis: Ellipsis, 'external-link': ExternalLink, eye: Eye,
  'eye-off': EyeOff, heart: Heart, home: House, key: KeyRound, dashboard: LayoutDashboard, lock: Lock, 'lock-keyhole': LockKeyhole, monitor: Monitor, moon: Moon,
  paperclip: Paperclip, pencil: Pencil, plane: Plane, plus: Plus, refresh: RefreshCw, repeat: Repeat, search: Search, shield: Shield, 'shield-alert': ShieldAlert,
  star: Star, note: StickyNote, sun: Sun, trash: Trash2, user: UserRound, vault: Vault, wallet: Wallet, x: X,
} satisfies Record<string, IconNode>

export type IconName = keyof typeof ICONS

/** Decorative: the control around it carries the label. */
@Component({
  selector: 'jb-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  host: { 'aria-hidden': 'true', class: 'inline-flex shrink-0' },
})
export class Icon {
  readonly name = input.required<IconName>()
  readonly size = input(18)
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement

  constructor() {
    effect(() => this.host.replaceChildren(createElement(ICONS[this.name()], { width: this.size(), height: this.size() })))
  }
}
