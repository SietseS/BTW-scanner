import { PaymentMethod } from '../types';

// Payment methods from the Gekko "themes" screen (Betaling section).
export const paymentMethods: PaymentMethod[] = [
  { id: 'cash_private', label: 'Contant of privé rekening', icon: '💶', hint: 'Cash of eigen/privérekening' },
  { id: 'bank', label: 'Bank transactie', icon: '🏦', hint: 'Pinpas, Maestro, V PAY, iDEAL, overboeking' },
  { id: 'creditcard', label: 'Creditcard', icon: '💳', hint: 'Mastercard, VISA, American Express' },
  { id: 'unpaid', label: 'Nog niet betaald', icon: '🕗', hint: 'Op rekening / nog te betalen' },
];

export function paymentMethodLabel(id: string): string {
  return paymentMethods.find((m) => m.id === id)?.label ?? id;
}

export function paymentMethodIcon(id: string): string {
  return paymentMethods.find((m) => m.id === id)?.icon ?? '💳';
}
