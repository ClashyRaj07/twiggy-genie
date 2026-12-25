// Any order above this needs a second, explicit yes, whatever the user's own budget.
const RECONFIRM_ABOVE_RUPEES = 2000;

const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

// The single spending rule, shared by the cart view and the order preview. An empty list means no second yes is needed.
export function reconfirmationReasons(totalRupees: number, budgetRupees: number | null): string[] {
  const reasons: string[] = [];
  if (budgetRupees !== null && totalRupees > budgetRupees) {
    reasons.push(`${rupees(totalRupees)} is above your ${rupees(budgetRupees)} budget`);
  }
  if (totalRupees > RECONFIRM_ABOVE_RUPEES) {
    reasons.push(`${rupees(totalRupees)} is above ${rupees(RECONFIRM_ABOVE_RUPEES)}`);
  }
  return reasons;
}
