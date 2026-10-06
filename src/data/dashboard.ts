export type Review = { id: string; source: 'EMAIL' | 'BILLING' | 'DISCORD'; customer: string; issue: string; classification: string; reason: string; risk: 'HIGH' | 'MEDIUM'; waiting: string; initials: string }

export const activityData = [
  { name: '00:00', received: 8, resolved: 6, reviewed: 2 }, { name: '04:00', received: 12, resolved: 9, reviewed: 3 },
  { name: '08:00', received: 25, resolved: 20, reviewed: 5 }, { name: '12:00', received: 32, resolved: 27, reviewed: 5 },
  { name: '16:00', received: 22, resolved: 18, reviewed: 4 }, { name: '20:00', received: 29, resolved: 25, reviewed: 4 },
]

export const reviews: Review[] = [
  { id: 'RV-2841', source: 'EMAIL', customer: 'billing@example.com', issue: 'I was charged twice for my subscription.', classification: 'Billing Dispute', reason: 'Financial discrepancy detected', risk: 'HIGH', waiting: '12 min', initials: 'BE' },
  { id: 'RV-2840', source: 'DISCORD', customer: 'maya.builds', issue: 'Our team cannot log in and production access is blocked.', classification: 'Urgent Support', reason: 'Account access issue', risk: 'HIGH', waiting: '31 min', initials: 'MB' },
  { id: 'RV-2838', source: 'EMAIL', customer: 'partnerships@northstar.io', issue: 'Exploring an integration partnership with Automation System.', classification: 'Partnership', reason: 'Business-development inquiry', risk: 'MEDIUM', waiting: '1 hr', initials: 'NI' },
  { id: 'RV-2836', source: 'BILLING', customer: 'Acme Workspace', issue: 'Invoice INV-8392 is 6 days overdue.', classification: 'Overdue Payment', reason: 'Reminder requires approval', risk: 'HIGH', waiting: '3 days', initials: 'AW' },
]

export const operationsNavigation = [
  { label: 'Overview', iconName: 'dashboard', to: '/' }, { label: 'Inbox', iconName: 'inbox', to: '/inbox' }, { label: 'Review Queue', iconName: 'shield', to: '/review', count: 7 }, { label: 'Billing', iconName: 'billing', to: '/billing' }, { label: 'Discord', iconName: 'discord', to: '/discord' },
]

export const systemNavigation = [{ label: 'Automations', iconName: 'zap', to: '/automations' }, { label: 'Health', iconName: 'activity', to: '/health' }, { label: 'Activity', iconName: 'branch', to: '/activity' }, { label: 'Analytics', iconName: 'arrow', to: '/analytics' }]
