import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ExpensesService } from './expenses.service';
import { ExpensesRepository, CreateExpenseData } from './expenses.repository';
import { GroupsService } from '../groups/groups.service';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service';
import { CreateExpenseDto } from './dto/request/create-expense.dto';
import { ExpenseModel } from './model/expense.model';

const USER_ID = 'user-1';
const GROUP_ID = 'group-1';
const PAYMENT_METHOD_ID = 'pm-1';

function userRef(userId: string) {
  return { userId, displayName: null, email: `${userId}@example.com` };
}

function baseDto(overrides: Partial<CreateExpenseDto> = {}): CreateExpenseDto {
  return {
    date: '2026-01-01',
    amount: 1000,
    currency: 'ARS',
    description: 'test',
    category: 'groceries',
    groupId: GROUP_ID,
    paymentMethodId: PAYMENT_METHOD_ID,
    ...overrides,
  };
}

/** Simula lo que haría el Repository real: arma un ExpenseModel a partir de la data recibida. */
function fakeCreate(data: CreateExpenseData): Promise<ExpenseModel> {
  return Promise.resolve({
    id: 'expense-1',
    date: data.date,
    amount: data.amount,
    currency: data.currency,
    description: data.description,
    category: data.category,
    groupId: data.groupId,
    paymentMethodId: data.paymentMethodId,
    createdByUserId: data.createdByUserId,
    createdBy: userRef(data.createdByUserId),
    paidByUserId: data.paidByUserId,
    paidBy: userRef(data.paidByUserId),
    isRecurring: false,
    recurringTemplateId: null,
    installmentPlanId: data.installmentPlanId ?? null,
    installmentNumber: data.installmentNumber ?? null,
    installmentsCount: null,
    installmentsTotalAmount: null,
    createdAt: new Date('2026-01-01'),
    splits: data.splits.map((s, index) => ({
      id: `split-${index}`,
      expenseId: 'expense-1',
      userId: s.userId,
      amount: s.amount,
      percentage: s.percentage ?? null,
    })),
  });
}

describe('ExpensesService', () => {
  let service: ExpensesService;
  let expensesRepository: {
    create: jest.Mock<Promise<ExpenseModel>, [CreateExpenseData]>;
    search: jest.Mock;
    count: jest.Mock;
    findById: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    createInstallmentPlan: jest.Mock;
    findActiveInstallmentPlans: jest.Mock;
    advanceInstallmentPlan: jest.Mock;
    findLatestByInstallmentPlanId: jest.Mock;
  };
  let groupsService: {
    assertMembership: jest.Mock;
    findById: jest.Mock;
    getMemberUserIds: jest.Mock;
    getMemberGroupIds: jest.Mock;
  };
  let paymentMethodsService: {
    assertOwnedByUser: jest.Mock;
    assertIsCreditOwnedByUser: jest.Mock;
  };

  beforeEach(async () => {
    expensesRepository = {
      create: jest
        .fn<Promise<ExpenseModel>, [CreateExpenseData]>()
        .mockImplementation(fakeCreate),
      search: jest.fn(),
      count: jest.fn(),
      findById: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      createInstallmentPlan: jest.fn(),
      findActiveInstallmentPlans: jest.fn(),
      advanceInstallmentPlan: jest.fn(),
      findLatestByInstallmentPlanId: jest.fn(),
    };
    groupsService = {
      assertMembership: jest.fn().mockResolvedValue(undefined),
      findById: jest.fn(),
      getMemberUserIds: jest.fn(),
      getMemberGroupIds: jest.fn(),
    };
    paymentMethodsService = {
      assertOwnedByUser: jest.fn().mockResolvedValue(undefined),
      assertIsCreditOwnedByUser: jest.fn().mockResolvedValue(undefined),
    };

    const module = await Test.createTestingModule({
      providers: [
        ExpensesService,
        { provide: ExpensesRepository, useValue: expensesRepository },
        { provide: GroupsService, useValue: groupsService },
        { provide: PaymentMethodsService, useValue: paymentMethodsService },
      ],
    }).compile();

    service = module.get(ExpensesService);
  });

  it('no crea splits para el grupo Personal', async () => {
    groupsService.findById.mockResolvedValue({ id: GROUP_ID, isDefault: true });

    const result = await service.create(USER_ID, baseDto());

    expect(expensesRepository.create.mock.calls[0][0].splits).toEqual([]);
    expect(result.splits).toEqual([]);
  });

  describe('quién pagó (paidByUserId)', () => {
    const OTHER_ID = 'user-2';

    it('por defecto el pagador es quien carga el gasto y su medio de pago se valida', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: true,
      });

      const result = await service.create(USER_ID, baseDto());

      expect(expensesRepository.create.mock.calls[0][0].createdByUserId).toBe(
        USER_ID,
      );
      expect(expensesRepository.create.mock.calls[0][0].paidByUserId).toBe(
        USER_ID,
      );
      expect(paymentMethodsService.assertOwnedByUser).toHaveBeenCalledWith(
        PAYMENT_METHOD_ID,
        USER_ID,
      );
      expect(result.createdBy.userId).toBe(USER_ID);
      expect(result.paidBy.userId).toBe(USER_ID);
    });

    it('un miembro puede cargar un gasto a nombre de otro: queda registrado quién lo cargó y quién pagó', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue([USER_ID, OTHER_ID]);

      const result = await service.create(
        USER_ID,
        baseDto({ splitStrategy: 'EQUAL' as never, paidByUserId: OTHER_ID }),
      );

      const persisted = expensesRepository.create.mock.calls[0][0];
      expect(persisted.createdByUserId).toBe(USER_ID);
      expect(persisted.paidByUserId).toBe(OTHER_ID);
      expect(result.createdBy.userId).toBe(USER_ID);
      expect(result.paidBy.userId).toBe(OTHER_ID);
    });

    it('el medio de pago se valida contra el pagador, no contra quien carga', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue([USER_ID, OTHER_ID]);

      await service.create(
        USER_ID,
        baseDto({ splitStrategy: 'EQUAL' as never, paidByUserId: OTHER_ID }),
      );

      expect(paymentMethodsService.assertOwnedByUser).toHaveBeenCalledWith(
        PAYMENT_METHOD_ID,
        OTHER_ID,
      );
      expect(paymentMethodsService.assertOwnedByUser).not.toHaveBeenCalledWith(
        PAYMENT_METHOD_ID,
        USER_ID,
      );
    });

    it('rechaza un pagador que no es miembro del grupo', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue([USER_ID]);

      await expect(
        service.create(
          USER_ID,
          baseDto({ splitStrategy: 'EQUAL' as never, paidByUserId: OTHER_ID }),
        ),
      ).rejects.toThrow('paid_by_not_a_group_member');
      expect(expensesRepository.create).not.toHaveBeenCalled();
    });

    it('en el grupo Personal el pagador solo puede ser el propio usuario', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: true,
      });

      await expect(
        service.create(USER_ID, baseDto({ paidByUserId: OTHER_ID })),
      ).rejects.toThrow('paid_by_must_be_self_in_personal_group');
      expect(expensesRepository.create).not.toHaveBeenCalled();
    });

    it('un gasto cargado a nombre de otro puede omitir el medio de pago (lo completa el pagador)', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue([USER_ID, OTHER_ID]);

      const result = await service.create(
        USER_ID,
        baseDto({
          splitStrategy: 'EQUAL' as never,
          paidByUserId: OTHER_ID,
          paymentMethodId: undefined,
        }),
      );

      expect(
        expensesRepository.create.mock.calls[0][0].paymentMethodId,
      ).toBeNull();
      expect(paymentMethodsService.assertOwnedByUser).not.toHaveBeenCalled();
      expect(result.paymentMethodId).toBeNull();
    });

    it('si pagás vos, el medio de pago sigue siendo obligatorio', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: true,
      });
      await expect(
        service.create(USER_ID, baseDto({ paymentMethodId: undefined })),
      ).rejects.toThrow('payment_method_required');
      expect(expensesRepository.create).not.toHaveBeenCalled();
    });

    it('las cuotas a nombre de otro exigen medio de pago (el plan cuelga de la tarjeta)', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue([USER_ID, OTHER_ID]);
      await expect(
        service.create(
          USER_ID,
          baseDto({
            splitStrategy: 'EQUAL' as never,
            paidByUserId: OTHER_ID,
            paymentMethodId: undefined,
            installmentsCount: 3,
          }),
        ),
      ).rejects.toThrow('payment_method_required_for_installments');
    });

    it('solo el pagador puede elegir el medio de pago de un gasto que cargó otro', async () => {
      expensesRepository.findById.mockResolvedValue({
        id: 'expense-1',
        groupId: GROUP_ID,
        installmentPlanId: null,
        paymentMethodId: null,
        paidByUserId: OTHER_ID,
      });
      await expect(
        service.patch(USER_ID, 'expense-1', { paymentMethodId: 'pm-9' }),
      ).rejects.toThrow('only_payer_can_set_payment_method');
      expect(expensesRepository.update).not.toHaveBeenCalled();
    });

    it('el pagador completa el medio de pago de un gasto que cargó otro', async () => {
      expensesRepository.findById.mockResolvedValue({
        id: 'expense-1',
        groupId: GROUP_ID,
        installmentPlanId: null,
        paymentMethodId: null,
        paidByUserId: OTHER_ID,
      });
      expensesRepository.update.mockResolvedValue({
        id: 'expense-1',
        splits: [],
        createdBy: userRef(USER_ID),
        paidBy: userRef(OTHER_ID),
      });

      await service.patch(OTHER_ID, 'expense-1', { paymentMethodId: 'pm-9' });

      expect(paymentMethodsService.assertOwnedByUser).toHaveBeenCalledWith(
        'pm-9',
        OTHER_ID,
      );
      expect(
        (expensesRepository.update.mock.calls as unknown[][])[0][1],
      ).toMatchObject({ paymentMethodId: 'pm-9' });
    });

    it('search con pending_payment_method filtra por los gastos que pagó el usuario sin medio de pago', async () => {
      groupsService.getMemberGroupIds.mockResolvedValue([GROUP_ID]);
      expensesRepository.search.mockResolvedValue([]);
      expensesRepository.count.mockResolvedValue(0);

      await service.search(USER_ID, { pendingPaymentMethod: true });

      expect(
        (expensesRepository.search.mock.calls as unknown[][])[0][0],
      ).toMatchObject({
        pendingPaymentMethodForUserId: USER_ID,
      });
    });

    it('patch valida el nuevo medio de pago contra quien pagó el gasto', async () => {
      expensesRepository.findById.mockResolvedValue({
        id: 'expense-1',
        groupId: GROUP_ID,
        installmentPlanId: null,
        paidByUserId: OTHER_ID,
      });
      expensesRepository.update.mockResolvedValue({ id: 'expense-1' });

      await service
        .patch(OTHER_ID, 'expense-1', { paymentMethodId: 'pm-9' })
        .catch(() => undefined);

      expect(paymentMethodsService.assertOwnedByUser).toHaveBeenCalledWith(
        'pm-9',
        OTHER_ID,
      );
    });
  });

  it('exige splitStrategy en un grupo no-Personal', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });

    await expect(service.create(USER_ID, baseDto())).rejects.toThrow(
      BadRequestException,
    );
  });

  it('EQUAL reparte el resto de centavos entre los primeros miembros para que la suma cierre exacto', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });
    groupsService.getMemberUserIds.mockResolvedValue(['a', 'b', 'c']);

    const result = await service.create(
      USER_ID,
      baseDto({
        amount: 1000,
        splitStrategy: 'EQUAL' as CreateExpenseDto['splitStrategy'],
      }),
    );

    expect(result.splits.map((s) => s.amount)).toEqual([334, 333, 333]);
    expect(result.splits.reduce((sum, s) => sum + s.amount, 0)).toBe(1000);
  });

  it('PERCENTAGE valida que los porcentajes sumen 100 y reconcilia el redondeo', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });
    groupsService.getMemberUserIds.mockResolvedValue(['a', 'b']);

    const result = await service.create(
      USER_ID,
      baseDto({
        amount: 1000,
        splitStrategy: 'PERCENTAGE' as CreateExpenseDto['splitStrategy'],
        splitMembers: [
          { userId: 'a', percentage: 33.33 },
          { userId: 'b', percentage: 66.67 },
        ],
      }),
    );

    expect(result.splits.reduce((sum, s) => sum + s.amount, 0)).toBe(1000);
  });

  it('PERCENTAGE rechaza porcentajes que no suman 100', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });
    groupsService.getMemberUserIds.mockResolvedValue(['a', 'b']);

    await expect(
      service.create(
        USER_ID,
        baseDto({
          splitStrategy: 'PERCENTAGE' as CreateExpenseDto['splitStrategy'],
          splitMembers: [
            { userId: 'a', percentage: 40 },
            { userId: 'b', percentage: 40 },
          ],
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('ROMANA exige que los montos provistos sumen exactamente el total', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });
    groupsService.getMemberUserIds.mockResolvedValue(['a', 'b']);

    await expect(
      service.create(
        USER_ID,
        baseDto({
          amount: 1000,
          splitStrategy: 'ROMANA' as CreateExpenseDto['splitStrategy'],
          splitMembers: [
            { userId: 'a', amount: 400 },
            { userId: 'b', amount: 400 },
          ],
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('ROMANA rechaza un userId que no es miembro del grupo', async () => {
    groupsService.findById.mockResolvedValue({
      id: GROUP_ID,
      isDefault: false,
    });
    groupsService.getMemberUserIds.mockResolvedValue(['a']);

    await expect(
      service.create(
        USER_ID,
        baseDto({
          amount: 1000,
          splitStrategy: 'ROMANA' as CreateExpenseDto['splitStrategy'],
          splitMembers: [{ userId: 'not-a-member', amount: 1000 }],
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  describe('search', () => {
    const EXPENSE_MODEL: ExpenseModel = {
      id: 'expense-1',
      date: new Date('2026-01-01'),
      amount: 1000,
      currency: 'ARS',
      description: 'test',
      category: 'groceries',
      groupId: GROUP_ID,
      paymentMethodId: PAYMENT_METHOD_ID,
      createdByUserId: USER_ID,
      createdBy: userRef(USER_ID),
      paidByUserId: USER_ID,
      paidBy: userRef(USER_ID),
      isRecurring: false,
      recurringTemplateId: null,
      installmentPlanId: null,
      installmentNumber: null,
      installmentsCount: null,
      installmentsTotalAmount: null,
      createdAt: new Date('2026-01-01'),
      splits: [],
    };

    it('sin group_id, filtra implícitamente por los grupos del usuario', async () => {
      groupsService.getMemberGroupIds.mockResolvedValue(['group-a', 'group-b']);
      expensesRepository.search.mockResolvedValue([EXPENSE_MODEL]);
      expensesRepository.count.mockResolvedValue(1);

      const result = await service.search(USER_ID, {});

      expect(groupsService.assertMembership).not.toHaveBeenCalled();
      const [filter] = expensesRepository.search.mock.calls[0] as [
        { groupIds: string[] },
      ];
      expect(filter.groupIds).toEqual(['group-a', 'group-b']);
      expect(result.data[0]).not.toHaveProperty('splits'); // shape minificado
    });

    it('con group_id puntual, valida membresía antes de filtrar', async () => {
      expensesRepository.search.mockResolvedValue([]);
      expensesRepository.count.mockResolvedValue(0);

      await service.search(USER_ID, { groupId: GROUP_ID });

      expect(groupsService.assertMembership).toHaveBeenCalledWith(
        USER_ID,
        GROUP_ID,
      );
      const [filter] = expensesRepository.search.mock.calls[0] as [
        { groupIds: string[] },
      ];
      expect(filter.groupIds).toEqual([GROUP_ID]);
    });
  });

  describe('findById', () => {
    const EXPENSE_MODEL: ExpenseModel = {
      id: 'expense-1',
      date: new Date('2026-01-01'),
      amount: 1000,
      currency: 'ARS',
      description: 'test',
      category: 'groceries',
      groupId: GROUP_ID,
      paymentMethodId: PAYMENT_METHOD_ID,
      createdByUserId: USER_ID,
      createdBy: userRef(USER_ID),
      paidByUserId: USER_ID,
      paidBy: userRef(USER_ID),
      isRecurring: false,
      recurringTemplateId: null,
      installmentPlanId: null,
      installmentNumber: null,
      installmentsCount: null,
      installmentsTotalAmount: null,
      createdAt: new Date('2026-01-01'),
      splits: [],
    };

    it('lanza 404 si no existe', async () => {
      expensesRepository.findById.mockResolvedValue(null);
      await expect(service.findById(USER_ID, 'expense-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('valida membresía del grupo dueño del expense antes de devolverlo', async () => {
      expensesRepository.findById.mockResolvedValue(EXPENSE_MODEL);
      const result = await service.findById(USER_ID, 'expense-1');
      expect(groupsService.assertMembership).toHaveBeenCalledWith(
        USER_ID,
        GROUP_ID,
      );
      expect(result.id).toBe('expense-1');
    });
  });

  describe('patch', () => {
    const EXPENSE_MODEL: ExpenseModel = {
      id: 'expense-1',
      date: new Date('2026-01-01'),
      amount: 1000,
      currency: 'ARS',
      description: 'test',
      category: 'groceries',
      groupId: GROUP_ID,
      paymentMethodId: PAYMENT_METHOD_ID,
      createdByUserId: USER_ID,
      createdBy: userRef(USER_ID),
      paidByUserId: USER_ID,
      paidBy: userRef(USER_ID),
      isRecurring: false,
      recurringTemplateId: null,
      installmentPlanId: null,
      installmentNumber: null,
      installmentsCount: null,
      installmentsTotalAmount: null,
      createdAt: new Date('2026-01-01'),
      splits: [],
    };

    beforeEach(() => {
      expensesRepository.findById.mockResolvedValue(EXPENSE_MODEL);
      expensesRepository.update.mockResolvedValue({
        ...EXPENSE_MODEL,
        description: 'actualizado',
      });
    });

    it('no valida ownership de payment method si no cambia', async () => {
      await service.patch(USER_ID, 'expense-1', { description: 'actualizado' });
      expect(paymentMethodsService.assertOwnedByUser).not.toHaveBeenCalled();
    });

    it('valida ownership del nuevo payment method si cambia', async () => {
      await service.patch(USER_ID, 'expense-1', { paymentMethodId: 'pm-2' });
      expect(paymentMethodsService.assertOwnedByUser).toHaveBeenCalledWith(
        'pm-2',
        USER_ID,
      );
    });

    it('devuelve el objeto actualizado mapeado', async () => {
      const result = await service.patch(USER_ID, 'expense-1', {
        description: 'actualizado',
      });
      expect(result.description).toBe('actualizado');
    });

    it('rechaza cambiar el amount de un expense en cuotas', async () => {
      expensesRepository.findById.mockResolvedValue({
        ...EXPENSE_MODEL,
        installmentPlanId: 'plan-1',
      });
      await expect(
        service.patch(USER_ID, 'expense-1', { amount: 500 }),
      ).rejects.toThrow(BadRequestException);
      expect(expensesRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('createWithInstallments', () => {
    beforeEach(() => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: true,
      });
      expensesRepository.createInstallmentPlan.mockResolvedValue({
        id: 'plan-1',
        paymentMethodId: PAYMENT_METHOD_ID,
        totalAmount: 1000,
        installmentsCount: 3,
        currentInstallment: 1,
        completed: false,
        createdAt: new Date('2026-01-01'),
      });
    });

    it('crea el plan y persiste la primera cuota (total/cuotas, redondeada hacia abajo)', async () => {
      const result = await service.create(
        USER_ID,
        baseDto({ amount: 1000, installmentsCount: 3 }),
      );

      expect(expensesRepository.createInstallmentPlan).toHaveBeenCalledWith({
        paymentMethodId: PAYMENT_METHOD_ID,
        totalAmount: 1000,
        installmentsCount: 3,
      });
      const [createData] = expensesRepository.create.mock.calls[0];
      expect(createData.amount).toBe(333);
      expect(createData.installmentPlanId).toBe('plan-1');
      expect(createData.installmentNumber).toBe(1);
      expect(result.amount).toBe(333);
    });

    it('rechaza cuando el total no alcanza para que cada cuota sea >= 1', async () => {
      await expect(
        service.create(USER_ID, baseDto({ amount: 2, installmentsCount: 5 })),
      ).rejects.toThrow(BadRequestException);
      expect(expensesRepository.createInstallmentPlan).not.toHaveBeenCalled();
    });

    it('reescala los splits al monto de la cuota, no al total', async () => {
      groupsService.findById.mockResolvedValue({
        id: GROUP_ID,
        isDefault: false,
      });
      groupsService.getMemberUserIds.mockResolvedValue(['a', 'b', 'c']);

      const result = await service.create(
        USER_ID,
        baseDto({
          amount: 1000,
          installmentsCount: 3,
          splitStrategy: 'EQUAL' as CreateExpenseDto['splitStrategy'],
        }),
      );

      expect(result.splits.reduce((sum, s) => sum + s.amount, 0)).toBe(333);
    });
  });

  describe('closeCycle', () => {
    const ACTIVE_PLAN = {
      id: 'plan-1',
      paymentMethodId: PAYMENT_METHOD_ID,
      totalAmount: 1000,
      installmentsCount: 3,
      currentInstallment: 1,
      completed: false,
      createdAt: new Date('2026-01-01'),
    };
    const SOURCE_EXPENSE: ExpenseModel = {
      id: 'expense-1',
      date: new Date('2026-01-01'),
      amount: 333,
      currency: 'ARS',
      description: 'compra en cuotas',
      category: 'shopping',
      groupId: GROUP_ID,
      paymentMethodId: PAYMENT_METHOD_ID,
      createdByUserId: USER_ID,
      createdBy: userRef(USER_ID),
      paidByUserId: USER_ID,
      paidBy: userRef(USER_ID),
      isRecurring: false,
      recurringTemplateId: null,
      installmentPlanId: 'plan-1',
      installmentNumber: 1,
      installmentsCount: 3,
      installmentsTotalAmount: 1000,
      createdAt: new Date('2026-01-01'),
      splits: [
        {
          id: 's1',
          expenseId: 'expense-1',
          userId: 'a',
          amount: 167,
          percentage: null,
        },
        {
          id: 's2',
          expenseId: 'expense-1',
          userId: 'b',
          amount: 166,
          percentage: null,
        },
      ],
    };

    it('valida que la tarjeta sea CREDIT y del usuario', async () => {
      expensesRepository.findActiveInstallmentPlans.mockResolvedValue([]);
      await service.closeCycle(USER_ID, { paymentMethodId: PAYMENT_METHOD_ID });
      expect(
        paymentMethodsService.assertIsCreditOwnedByUser,
      ).toHaveBeenCalledWith(PAYMENT_METHOD_ID, USER_ID);
    });

    it('sin planes activos, no genera nada', async () => {
      expensesRepository.findActiveInstallmentPlans.mockResolvedValue([]);
      const result = await service.closeCycle(USER_ID, {
        paymentMethodId: PAYMENT_METHOD_ID,
      });
      expect(result.generatedExpenses).toEqual([]);
      expect(expensesRepository.create).not.toHaveBeenCalled();
    });

    it('genera la cuota siguiente reescalando los splits y avanza el plan', async () => {
      expensesRepository.findActiveInstallmentPlans.mockResolvedValue([
        ACTIVE_PLAN,
      ]);
      expensesRepository.findLatestByInstallmentPlanId.mockResolvedValue(
        SOURCE_EXPENSE,
      );

      const result = await service.closeCycle(USER_ID, {
        paymentMethodId: PAYMENT_METHOD_ID,
      });

      const [createData] = expensesRepository.create.mock.calls[0];
      expect(createData.amount).toBe(333);
      expect(createData.installmentNumber).toBe(2);
      expect(createData.splits.reduce((sum, s) => sum + s.amount, 0)).toBe(333);
      expect(expensesRepository.advanceInstallmentPlan).toHaveBeenCalledWith(
        'plan-1',
        2,
        false,
      );
      expect(result.generatedExpenses).toHaveLength(1);
    });

    it('marca el plan completed en la última cuota', async () => {
      expensesRepository.findActiveInstallmentPlans.mockResolvedValue([
        { ...ACTIVE_PLAN, currentInstallment: 2 },
      ]);
      expensesRepository.findLatestByInstallmentPlanId.mockResolvedValue({
        ...SOURCE_EXPENSE,
        installmentNumber: 2,
      });

      await service.closeCycle(USER_ID, { paymentMethodId: PAYMENT_METHOD_ID });

      const [createData] = expensesRepository.create.mock.calls[0];
      expect(createData.installmentNumber).toBe(3);
      expect(createData.amount).toBe(334); // última cuota absorbe el resto (1000 - 333*2)
      expect(expensesRepository.advanceInstallmentPlan).toHaveBeenCalledWith(
        'plan-1',
        3,
        true,
      );
    });
  });

  describe('delete', () => {
    const EXPENSE_MODEL: ExpenseModel = {
      id: 'expense-1',
      date: new Date('2026-01-01'),
      amount: 1000,
      currency: 'ARS',
      description: 'test',
      category: 'groceries',
      groupId: GROUP_ID,
      paymentMethodId: PAYMENT_METHOD_ID,
      createdByUserId: USER_ID,
      createdBy: userRef(USER_ID),
      paidByUserId: USER_ID,
      paidBy: userRef(USER_ID),
      isRecurring: false,
      recurringTemplateId: null,
      installmentPlanId: null,
      installmentNumber: null,
      installmentsCount: null,
      installmentsTotalAmount: null,
      createdAt: new Date('2026-01-01'),
      splits: [],
    };

    it('valida membresía antes de borrar', async () => {
      expensesRepository.findById.mockResolvedValue(EXPENSE_MODEL);
      await service.delete(USER_ID, 'expense-1');
      expect(groupsService.assertMembership).toHaveBeenCalledWith(
        USER_ID,
        GROUP_ID,
      );
      expect(expensesRepository.delete).toHaveBeenCalledWith('expense-1');
    });

    it('no borra si no existe', async () => {
      expensesRepository.findById.mockResolvedValue(null);
      await expect(service.delete(USER_ID, 'expense-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(expensesRepository.delete).not.toHaveBeenCalled();
    });
  });
});
