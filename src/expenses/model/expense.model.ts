export interface ExpenseSplitModel {
  id: string;
  expenseId: string;
  userId: string;
  amount: number;
  percentage: number | null;
}

/** Referencia mínima a un usuario, para mostrar "cargado por" / "pagado por" sin otro request. */
export interface ExpenseUserRefModel {
  userId: string;
  displayName: string | null;
  email: string;
}

export interface ExpenseModel {
  id: string;
  date: Date;
  amount: number;
  currency: string;
  description: string;
  category: string;
  groupId: string;
  /** null si el gasto se cargó a nombre de otro y el pagador todavía no lo completó. */
  paymentMethodId: string | null;
  /** Quien cargó el gasto en el sistema. */
  createdByUserId: string;
  createdBy: ExpenseUserRefModel;
  /** Quien pagó efectivamente (puede ser otro miembro del grupo). */
  paidByUserId: string;
  paidBy: ExpenseUserRefModel;
  isRecurring: boolean;
  recurringTemplateId: string | null;
  installmentPlanId: string | null;
  installmentNumber: number | null;
  /** Denormalizado desde el InstallmentPlan incluido — null si no es un gasto en cuotas. */
  installmentsCount: number | null;
  installmentsTotalAmount: number | null;
  createdAt: Date;
  splits: ExpenseSplitModel[];
}
