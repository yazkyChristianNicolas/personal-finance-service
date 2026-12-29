import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { GroupsService } from './groups.service';
import { GroupsRepository } from './groups.repository';

function createMockRepository() {
  return {
    hasDefaultGroup: jest.fn(),
    createWithOwner: jest.fn(),
    search: jest.fn(),
    count: jest.fn(),
    findByIdWithMembership: jest.fn(),
    findById: jest.fn(),
    searchMembers: jest.fn(),
    countMembers: jest.fn(),
    getMemberGroupIds: jest.fn(),
    getMemberUserIds: jest.fn(),
    findMemberRole: jest.fn(),
    countOwners: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    removeMember: jest.fn(),
    updateMemberRole: jest.fn(),
    hasExpenses: jest.fn(),
    hasExpensesInvolving: jest.fn(),
  };
}

const GROUP_MODEL = {
  id: 'group-1',
  name: 'Personal',
  isDefault: true,
  createdAt: new Date('2026-01-01'),
};
const MEMBER_MODEL = {
  id: 'member-1',
  userId: 'user-1',
  groupId: 'group-1',
  role: 'OWNER' as const,
  email: 'test@example.com',
  displayName: null,
  createdAt: new Date('2026-01-01'),
};

describe('GroupsService', () => {
  let repository: ReturnType<typeof createMockRepository>;
  let service: GroupsService;

  beforeEach(() => {
    repository = createMockRepository();
    service = new GroupsService(repository as unknown as GroupsRepository);
  });

  describe('ensurePersonalGroupFor', () => {
    it('no crea nada si ya tiene un grupo default', async () => {
      repository.hasDefaultGroup.mockResolvedValue(true);
      await service.ensurePersonalGroupFor('user-1');
      expect(repository.createWithOwner).not.toHaveBeenCalled();
    });

    it('crea el grupo Personal si todavía no lo tiene', async () => {
      repository.hasDefaultGroup.mockResolvedValue(false);
      repository.createWithOwner.mockResolvedValue(GROUP_MODEL);
      await service.ensurePersonalGroupFor('user-1');
      expect(repository.createWithOwner).toHaveBeenCalledWith(
        'Personal',
        true,
        'user-1',
      );
    });
  });

  describe('search', () => {
    it('pagina y minifica los resultados', async () => {
      repository.search.mockResolvedValue([GROUP_MODEL]);
      repository.count.mockResolvedValue(1);

      const result = await service.search('user-1', { page: 1, size: 20 });

      expect(repository.search).toHaveBeenCalledWith(
        { members: { some: { userId: 'user-1' } } },
        0,
        20,
      );
      expect(result.data).toEqual([
        { id: 'group-1', name: 'Personal', isDefault: true },
      ]);
      expect(result.meta.totalElements).toBe(1);
    });
  });

  describe('create', () => {
    it('crea el grupo como no-default con el usuario como owner', async () => {
      repository.createWithOwner.mockResolvedValue({
        ...GROUP_MODEL,
        name: 'Roommates',
        isDefault: false,
      });
      const result = await service.create('user-1', { name: 'Roommates' });
      expect(repository.createWithOwner).toHaveBeenCalledWith(
        'Roommates',
        false,
        'user-1',
      );
      expect(result.name).toBe('Roommates');
    });
  });

  describe('assertMembership', () => {
    it('lanza 404 si el grupo no existe', async () => {
      repository.findByIdWithMembership.mockResolvedValue({
        exists: false,
        isMember: false,
      });
      await expect(
        service.assertMembership('user-1', 'group-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('lanza 403 si el grupo existe pero el usuario no es miembro', async () => {
      repository.findByIdWithMembership.mockResolvedValue({
        exists: true,
        isMember: false,
      });
      await expect(
        service.assertMembership('user-1', 'group-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('no lanza nada si el usuario es miembro', async () => {
      repository.findByIdWithMembership.mockResolvedValue({
        exists: true,
        isMember: true,
      });
      await expect(
        service.assertMembership('user-1', 'group-1'),
      ).resolves.toBeUndefined();
    });
  });

  describe('findById', () => {
    it('lanza 404 si no existe', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.findById('group-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('devuelve el Model si existe', async () => {
      repository.findById.mockResolvedValue(GROUP_MODEL);
      await expect(service.findById('group-1')).resolves.toEqual(GROUP_MODEL);
    });
  });

  describe('searchMembers', () => {
    it('valida membresía antes de listar', async () => {
      repository.findByIdWithMembership.mockResolvedValue({
        exists: true,
        isMember: true,
      });
      repository.searchMembers.mockResolvedValue([MEMBER_MODEL]);
      repository.countMembers.mockResolvedValue(1);

      const result = await service.searchMembers('user-1', 'group-1', {});

      expect(result.data).toEqual([
        {
          id: 'member-1',
          userId: 'user-1',
          role: 'OWNER',
          email: 'test@example.com',
          displayName: null,
        },
      ]);
    });

    it('propaga el error de membresía sin listar', async () => {
      repository.findByIdWithMembership.mockResolvedValue({
        exists: false,
        isMember: false,
      });
      await expect(
        service.searchMembers('user-1', 'group-1', {}),
      ).rejects.toThrow(NotFoundException);
      expect(repository.searchMembers).not.toHaveBeenCalled();
    });
  });

  it('getMemberGroupIds delega en el repository', async () => {
    repository.getMemberGroupIds.mockResolvedValue(['group-1']);
    await expect(service.getMemberGroupIds('user-1')).resolves.toEqual([
      'group-1',
    ]);
  });

  it('getMemberUserIds delega en el repository', async () => {
    repository.getMemberUserIds.mockResolvedValue(['user-1']);
    await expect(service.getMemberUserIds('group-1')).resolves.toEqual([
      'user-1',
    ]);
  });
  describe('administración de grupos compartidos', () => {
    const SHARED = { ...GROUP_MODEL, id: 'group-2', isDefault: false };

    beforeEach(() => {
      repository.findById.mockResolvedValue(SHARED);
    });

    describe('assertOwnerOfSharedGroup', () => {
      it('404 si el grupo no existe', async () => {
        repository.findById.mockResolvedValue(null);
        await expect(
          service.assertOwnerOfSharedGroup('user-1', 'group-2'),
        ).rejects.toThrow(NotFoundException);
      });

      it('403 si no es miembro', async () => {
        repository.findMemberRole.mockResolvedValue(null);
        await expect(
          service.assertOwnerOfSharedGroup('user-1', 'group-2'),
        ).rejects.toThrow('not_a_group_member');
      });

      it('403 si es miembro pero no OWNER', async () => {
        repository.findMemberRole.mockResolvedValue('MEMBER');
        await expect(
          service.assertOwnerOfSharedGroup('user-1', 'group-2'),
        ).rejects.toThrow('only_group_owner_allowed');
      });

      it('409 si es el grupo Personal, aunque sea OWNER', async () => {
        repository.findById.mockResolvedValue(GROUP_MODEL);
        repository.findMemberRole.mockResolvedValue('OWNER');
        await expect(
          service.assertOwnerOfSharedGroup('user-1', 'group-1'),
        ).rejects.toThrow('cannot_modify_personal_group');
      });

      it('pasa si es OWNER de un grupo compartido', async () => {
        repository.findMemberRole.mockResolvedValue('OWNER');
        await expect(
          service.assertOwnerOfSharedGroup('user-1', 'group-2'),
        ).resolves.toBeUndefined();
      });
    });

    describe('patch / delete', () => {
      beforeEach(() => repository.findMemberRole.mockResolvedValue('OWNER'));

      it('patch renombra el grupo', async () => {
        repository.update.mockResolvedValue({ ...SHARED, name: 'Viaje' });
        const result = await service.patch('user-1', 'group-2', {
          name: 'Viaje',
        });
        expect(repository.update).toHaveBeenCalledWith('group-2', 'Viaje');
        expect(result.name).toBe('Viaje');
      });

      it('delete borra un grupo sin gastos', async () => {
        repository.hasExpenses.mockResolvedValue(false);
        await service.delete('user-1', 'group-2');
        expect(repository.delete).toHaveBeenCalledWith('group-2');
      });

      it('delete rechaza un grupo con gastos', async () => {
        repository.hasExpenses.mockResolvedValue(true);
        await expect(service.delete('user-1', 'group-2')).rejects.toThrow(
          ConflictException,
        );
        expect(repository.delete).not.toHaveBeenCalled();
      });
    });

    describe('removeMember', () => {
      it('un OWNER puede quitar a otro miembro', async () => {
        repository.findMemberRole
          .mockResolvedValueOnce('OWNER') // quien llama
          .mockResolvedValueOnce('MEMBER'); // el objetivo
        repository.hasExpensesInvolving.mockResolvedValue(false);

        await service.removeMember('user-1', 'group-2', 'user-2');

        expect(repository.removeMember).toHaveBeenCalledWith(
          'group-2',
          'user-2',
        );
      });

      it('un MEMBER no puede quitar a otro, pero sí salirse a sí mismo', async () => {
        repository.findMemberRole.mockResolvedValue('MEMBER');
        repository.hasExpensesInvolving.mockResolvedValue(false);

        await expect(
          service.removeMember('user-2', 'group-2', 'user-3'),
        ).rejects.toThrow('only_group_owner_can_remove_members');

        await service.removeMember('user-2', 'group-2', 'user-2');
        expect(repository.removeMember).toHaveBeenCalledWith(
          'group-2',
          'user-2',
        );
      });

      it('404 si el objetivo no es miembro', async () => {
        repository.findMemberRole
          .mockResolvedValueOnce('OWNER')
          .mockResolvedValueOnce(null);
        await expect(
          service.removeMember('user-1', 'group-2', 'user-9'),
        ).rejects.toThrow('member_not_found');
      });

      it('no se puede quitar (ni salir) al último OWNER', async () => {
        repository.findMemberRole.mockResolvedValue('OWNER');
        repository.countOwners.mockResolvedValue(1);
        await expect(
          service.removeMember('user-1', 'group-2', 'user-1'),
        ).rejects.toThrow('last_owner_cannot_leave');
        expect(repository.removeMember).not.toHaveBeenCalled();
      });

      it('un OWNER sí puede salir si hay otro OWNER', async () => {
        repository.findMemberRole.mockResolvedValue('OWNER');
        repository.countOwners.mockResolvedValue(2);
        repository.hasExpensesInvolving.mockResolvedValue(false);
        await service.removeMember('user-1', 'group-2', 'user-1');
        expect(repository.removeMember).toHaveBeenCalled();
      });

      it('no se puede quitar a quien tiene gastos en el grupo', async () => {
        repository.findMemberRole.mockResolvedValue('MEMBER');
        repository.hasExpensesInvolving.mockResolvedValue(true);
        await expect(
          service.removeMember('user-2', 'group-2', 'user-2'),
        ).rejects.toThrow('member_has_expenses_in_group');
        expect(repository.removeMember).not.toHaveBeenCalled();
      });

      it('no aplica al grupo Personal', async () => {
        repository.findById.mockResolvedValue(GROUP_MODEL);
        repository.findMemberRole.mockResolvedValue('OWNER');
        await expect(
          service.removeMember('user-1', 'group-1', 'user-1'),
        ).rejects.toThrow('cannot_modify_personal_group');
      });
    });

    describe('patchMemberRole', () => {
      it('un OWNER promueve a un miembro', async () => {
        repository.findMemberRole
          .mockResolvedValueOnce('OWNER')
          .mockResolvedValueOnce('MEMBER');
        repository.updateMemberRole.mockResolvedValue({
          ...MEMBER_MODEL,
          userId: 'user-2',
          role: 'OWNER',
        });

        const result = await service.patchMemberRole(
          'user-1',
          'group-2',
          'user-2',
          { role: 'OWNER' },
        );

        expect(repository.updateMemberRole).toHaveBeenCalledWith(
          'group-2',
          'user-2',
          'OWNER',
        );
        expect(result.role).toBe('OWNER');
      });

      it('no se puede degradar al último OWNER', async () => {
        repository.findMemberRole.mockResolvedValue('OWNER');
        repository.countOwners.mockResolvedValue(1);
        await expect(
          service.patchMemberRole('user-1', 'group-2', 'user-1', {
            role: 'MEMBER',
          }),
        ).rejects.toThrow('last_owner_cannot_be_demoted');
      });

      it('404 si el objetivo no es miembro', async () => {
        repository.findMemberRole
          .mockResolvedValueOnce('OWNER')
          .mockResolvedValueOnce(null);
        await expect(
          service.patchMemberRole('user-1', 'group-2', 'user-9', {
            role: 'OWNER',
          }),
        ).rejects.toThrow('member_not_found');
      });
    });
  });
});
