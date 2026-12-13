export const POLICY_LINKS = [
  { id: 'refund', label: 'Refund policy', href: '/refund/' },
  { id: 'privacy', label: 'Privacy policy', href: '/privacy/' },
  { id: 'terms', label: 'Terms', href: '/terms/' },
  { id: 'faq', label: 'FAQ', href: '/faq/' },
] as const;

export type PolicyId = (typeof POLICY_LINKS)[number]['id'];
