export interface ExpenseSplitResponseDto {
  id: string;
  expenseId: string;
  userId: string;
  amount: number;
  percentage: number | null;
}

export interface ExpenseUserRefResponseDto {
  userId: string;
  displayName: string | null;
  email: string;
}

/** Objeto completo (findById/create/patch) — GET /expenses (search) usa el minificado. */
export interface ExpenseResponseDto {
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
  createdBy: ExpenseUserRefResponseDto;
  /** Quien pagó efectivamente. */
  paidByUserId: string;
  paidBy: ExpenseUserRefResponseDto;
  isRecurring: boolean;
  recurringTemplateId: string | null;
  installmentPlanId: string | null;
  installmentNumber: number | null;
  installmentsCount: number | null;
  installmentsTotalAmount: number | null;
  createdAt: Date;
  splits: ExpenseSplitResponseDto[];
}
