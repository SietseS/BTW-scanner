import { ProductCategory } from '../types';

export const productCategories: ProductCategory[] = [
  // Technology & Electronics
  { id: 'tech', label: 'Elektronica', icon: '💻' },
  { id: 'software', label: 'Software & Abonnementen', icon: '🖥️' },
  { id: 'telecom', label: 'Telefonie & Internet', icon: '📱' },

  // Office & Business
  { id: 'office', label: 'Kantoorbenodigdheden', icon: '📎' },
  { id: 'printing', label: 'Print & Kopie', icon: '🖨️' },
  { id: 'furniture', label: 'Kantoormeubilair', icon: '🪑' },

  // Food & Drink
  { id: 'groceries', label: 'Boodschappen', icon: '🛒' },
  { id: 'restaurant', label: 'Restaurant & Diner', icon: '🍽️' },
  { id: 'cafe', label: 'Café & Koffie', icon: '☕' },
  { id: 'catering', label: 'Catering', icon: '🍱' },

  // Transport & Travel
  { id: 'fuel', label: 'Brandstof', icon: '⛽' },
  { id: 'parking', label: 'Parkeren', icon: '🅿️' },
  { id: 'public_transport', label: 'Openbaar Vervoer', icon: '🚆' },
  { id: 'flights', label: 'Vluchten', icon: '✈️' },
  { id: 'accommodation', label: 'Verblijf & Hotel', icon: '🏨' },
  { id: 'taxi', label: 'Taxi & Rideshare', icon: '🚕' },

  // Vehicle
  { id: 'car_maintenance', label: 'Auto Onderhoud', icon: '🔧' },
  { id: 'car_insurance', label: 'Autoverzekering', icon: '🚗' },
  { id: 'car_lease', label: 'Lease & Huur', icon: '🔑' },

  // Clothing & Personal
  { id: 'clothing', label: 'Kleding', icon: '👔' },
  { id: 'workwear', label: 'Werkkleding & PBM', icon: '🦺' },
  { id: 'personal_care', label: 'Persoonlijke Verzorging', icon: '🧴' },

  // Housing & Utilities
  { id: 'rent', label: 'Huur & Vastgoed', icon: '🏠' },
  { id: 'utilities', label: 'Gas, Water & Licht', icon: '💡' },
  { id: 'maintenance', label: 'Onderhoud & Reparatie', icon: '🔨' },
  { id: 'cleaning', label: 'Schoonmaak', icon: '🧹' },

  // Health & Medical
  { id: 'medical', label: 'Medisch & Apotheek', icon: '💊' },
  { id: 'health_insurance', label: 'Zorgverzekering', icon: '🏥' },
  { id: 'fitness', label: 'Sport & Fitness', icon: '🏋️' },

  // Education & Training
  { id: 'education', label: 'Opleiding & Cursus', icon: '🎓' },
  { id: 'books', label: 'Boeken & Vakliteratuur', icon: '📚' },
  { id: 'conferences', label: 'Conferenties & Events', icon: '🎤' },

  // Marketing & Sales
  { id: 'marketing', label: 'Marketing & Reclame', icon: '📣' },
  { id: 'gifts', label: 'Relatiegeschenken', icon: '🎁' },
  { id: 'subscriptions', label: 'Lidmaatschappen', icon: '📋' },

  // Professional Services
  { id: 'legal', label: 'Juridisch & Notaris', icon: '⚖️' },
  { id: 'accounting', label: 'Boekhouding & Advies', icon: '📊' },
  { id: 'insurance', label: 'Verzekeringen', icon: '🛡️' },
  { id: 'bank', label: 'Bank & Financieel', icon: '🏦' },

  // Entertainment & Media
  { id: 'entertainment', label: 'Entertainment', icon: '🎬' },
  { id: 'media', label: 'Media & Streaming', icon: '📺' },

  // Shipping & Logistics
  { id: 'shipping', label: 'Verzending & Post', icon: '📦' },
  { id: 'packaging', label: 'Verpakkingsmateriaal', icon: '📬' },

  // Other
  { id: 'donations', label: 'Donaties & Giften', icon: '❤️' },
  { id: 'taxes', label: 'Belastingen & Heffingen', icon: '🏛️' },
  { id: 'miscellaneous', label: 'Overig', icon: '📌' },
];

// Categories that are typically fully business-deductible; used to default the
// deductible toggle when OCR / the user picks a category.
export const deductibleByDefault = new Set<string>([
  'fuel', 'parking', 'public_transport', 'flights', 'accommodation', 'taxi',
  'car_maintenance', 'car_insurance', 'car_lease', 'tech', 'software', 'telecom',
  'office', 'printing', 'furniture', 'workwear', 'education', 'books',
  'conferences', 'marketing', 'gifts', 'subscriptions', 'legal', 'accounting',
  'insurance', 'shipping', 'packaging',
]);

export function findCategory(
  id: string | undefined,
  custom: ProductCategory[] = []
): ProductCategory | undefined {
  if (!id) return undefined;
  return [...productCategories, ...custom].find((c) => c.id === id);
}
