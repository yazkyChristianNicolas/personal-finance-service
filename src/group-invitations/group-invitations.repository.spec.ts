import { GroupInvitationsRepository } from './group-invitations.repository';
import { PrismaService } from '../prisma/prisma.service';

const ROW = {
  id: 'inv-1',
  groupId: 'group-1',
  createdByUserId: 'user-1',
  tokenHash: 'hash',
  email: null,
  expiresAt: new Date('2026-02-01'),
  usedAt: null,
  usedByUserId: null,
  revokedAt: null,
  createdAt: new Date('2026-01-01'),
  group: { name: 'Depto', isDefault: false },
  createdBy: { displayName: 'Ana' },
};

describe('GroupInvitationsRepository', () => {
  let tx: {
    groupInvitation: { updateMany: jest.Mock };
    groupMember: { create: jest.Mock };
  };
  let prisma: {
    groupInvitation: Record<
      'create' | 'findMany' | 'count' | 'findUnique' | 'update',
      jest.Mock
    >;
    $transaction: jest.Mock;
  };
  let repository: GroupInvitationsRepository;

  beforeEach(() => {
    tx = {
      groupInvitation: { updateMany: jest.fn() },
      groupMember: { create: jest.fn() },
    };
    prisma = {
      groupInvitation: {
        create: jest.fn().mockResolvedValue(ROW),
        findMany: jest.fn().mockResolvedValue([ROW]),
        count: jest.fn().mockResolvedValue(1),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest
        .fn()
        .mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    repository = new GroupInvitationsRepository(
      prisma as unknown as PrismaService,
    );
  });

  it('create y search devuelven modelos', async () => {
    expect((await repository.create({} as never)).id).toBe('inv-1');
    const found = await repository.search('group-1', 0, 10);
    expect(found[0].groupName).toBe('Depto');
    expect(prisma.groupInvitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { groupId: 'group-1' },
        skip: 0,
        take: 10,
      }),
    );
    expect(await repository.count('group-1')).toBe(1);
  });

  it('findById / findByTokenHash devuelven null si no existe', async () => {
    prisma.groupInvitation.findUnique.mockResolvedValue(null);
    expect(await repository.findById('x')).toBeNull();
    expect(await repository.findByTokenHash('x')).toBeNull();

    prisma.groupInvitation.findUnique.mockResolvedValue(ROW);
    expect((await repository.findByTokenHash('hash'))?.id).toBe('inv-1');
    expect((await repository.findById('inv-1'))?.id).toBe('inv-1');
  });

  it('revoke marca revokedAt', async () => {
    await repository.revoke('inv-1');
    const call = (
      prisma.groupInvitation.update.mock.calls as unknown[][]
    )[0][0] as {
      where: { id: string };
      data: { revokedAt: Date };
    };
    expect(call.where).toEqual({ id: 'inv-1' });
    expect(call.data.revokedAt).toBeInstanceOf(Date);
  });

  describe('acceptInTransaction', () => {
    const NOW = new Date('2026-01-10');

    it('consume el link con condición y crea el miembro MEMBER', async () => {
      tx.groupInvitation.updateMany.mockResolvedValue({ count: 1 });

      expect(
        await repository.acceptInTransaction('inv-1', 'group-1', 'user-2', NOW),
      ).toBe(true);

      expect(tx.groupInvitation.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'inv-1',
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: NOW },
        },
        data: { usedAt: NOW, usedByUserId: 'user-2' },
      });
      expect(tx.groupMember.create).toHaveBeenCalledWith({
        data: { groupId: 'group-1', userId: 'user-2', role: 'MEMBER' },
      });
    });

    it('no crea el miembro si otro request ya consumió el link', async () => {
      tx.groupInvitation.updateMany.mockResolvedValue({ count: 0 });
      expect(
        await repository.acceptInTransaction('inv-1', 'group-1', 'user-2', NOW),
      ).toBe(false);
      expect(tx.groupMember.create).not.toHaveBeenCalled();
    });
  });
});
