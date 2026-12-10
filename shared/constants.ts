export const COMPANIES = [
  // Indian IT Services
  'TCS',
  'Infosys',
  'Wipro',
  'Accenture',
  'Cognizant',
  'Capgemini',
  'HCL',
  'Tech Mahindra',
  'L&T Infotech',
  'Mindtree',
  'Zoho',
  // Global Tech
  'Google',
  'Microsoft',
  'Amazon',
  'Meta',
  'IBM',
  // Indian Startups
  'Flipkart',
  'Paytm',
  'Razorpay',
  'Freshworks',
  'CRED',
  // BFSI
  'Goldman Sachs',
  'Deloitte',
] as const;

export type Company = typeof COMPANIES[number];

export const COMPANY_CATEGORIES = {
  'Indian IT Services': ['TCS', 'Infosys', 'Wipro', 'Accenture', 'Cognizant', 'Capgemini', 'HCL', 'Tech Mahindra', 'L&T Infotech', 'Mindtree', 'Zoho'],
  'Global Tech': ['Google', 'Microsoft', 'Amazon', 'Meta', 'IBM'],
  'Indian Startups': ['Flipkart', 'Paytm', 'Razorpay', 'Freshworks', 'CRED'],
  'BFSI': ['Goldman Sachs', 'Deloitte'],
} as const;
