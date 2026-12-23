import type { Routes } from '@angular/router'

export const routes: Routes = [
  { path: 'setup', loadComponent: () => import('./auth/setup').then((module) => module.Setup) },
  { path: 'login', loadComponent: () => import('./auth/login').then((module) => module.Login) },
  { path: 'register', loadComponent: () => import('./auth/register').then((module) => module.Register) },
  {
    path: 'app',
    loadComponent: () => import('./shell').then((module) => module.Shell),
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./pages/overview').then((module) => module.Overview) },
      { path: 'transactions', loadComponent: () => import('./pages/ledger').then((module) => module.Ledger) },
      { path: 'safes', loadComponent: () => import('./safes/safes-home').then((module) => module.SafesHome) },
      { path: 'safes/trash', loadComponent: () => import('./safes/trash').then((module) => module.Trash) },
      { path: 'safes/:safeId', loadComponent: () => import('./safes/safe-view').then((module) => module.SafeView) },
      { path: 'rates', loadComponent: () => import('./pages/rates').then((module) => module.Rates) },
      { path: 'backup', loadComponent: () => import('./pages/backup').then((module) => module.Backup) },
      { path: 'account', loadComponent: () => import('./pages/account').then((module) => module.Account) },
      { path: 'more', loadComponent: () => import('./pages/more').then((module) => module.More) },
      // Pages that exist only in the full version.
      { path: '**', redirectTo: '/app/more' },
    ],
  },
  { path: '**', redirectTo: '/app' },
]
