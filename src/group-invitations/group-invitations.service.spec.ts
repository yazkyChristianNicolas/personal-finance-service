import {
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { GroupInvitationsService } from './group-invitations.service';
import {
  CreateInvitationData,
  GroupInvitationsRepository,
} from './group-invitations.repository';
import { GroupsService } from '../groups/groups.service';
import { GroupInvitationModel } from './model/group-invitation.model';

const FUTURE = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 1000);

function model(over: Partial<GroupInvitationModel> = {}): GroupInvitationModel {
  return {
    id: 'inv-1',
    groupId: 'group-1',
    groupName: 'Depto',
    groupIsDefault: false,
    createdByUserId: 'owner-1',
    createdByDisplayName: 'Ana',
    tokenHash: 'hash',
    email: null,
    expiresAt: FUTURE,
    usedAt: null,
    usedByUserId: null,
    revokedAt: null,
    createdAt: new Date(),
    ...over,
  };
}

describe('GroupInvitationsService', () => {
  let repository: {
    create: jest.Mock<Promise<GroupInvitationModel>, [CreateInvitationData]>;
    search: jest.Mock;
    count: jest.Mock;
    findById: jest.Mock;
    findByTokenHash: jest.Mock;
    revoke: jest.Mock;
    acceptInTransaction: jest.Mock;
  };
  let groupsService: {
    assertOwnerOfSharedGroup: jest.Mock;
    getMemberUserIds: jest.Mock;
  };
  let baseUrl: string | undefined;
  let service: GroupInvitationsService;

  beforeEach(() => {
    repository = {
      create: jest
        .fn<Promise<GroupInvitationModel>, [CreateInvitationData]>()
        .mockImplementation((data) =>
          Promise.resolve(model({ ...data, id: 'inv-new' })),
        ),
      search: jest.fn(),
      count: jest.fn(),
      findById: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      acceptInTransaction: jest.fn().mockResolvedValue(true),
    };
    groupsService = {
      assertOwnerOfSharedGroup: jest.fn().mockResolvedValue(undefined),
      getMemberUserIds: jest.fn().mockResolvedValue(['owner-1']),
    };
    baseUrl = undefined;
    service = new GroupInvitationsService(
      repository as unknown as GroupInvitationsRepository,
      groupsService as unknown as GroupsService,
      { get: () => baseUrl } as unknown as ConfigService,
    );
  });

  describe('create', () => {
    it('exige OWNER de un grupo compartido', async () => {
      groupsService.assertOwnerOfSharedGroup.mockRejectedValue(
        new ForbiddenException('only_group_owner_allowed'),
      );
      await expect(service.create('u', 'group-1', {})).rejects.toThrow(
        ForbiddenException,
      );
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('guarda solo el hash del token y devuelve el token en claro una vez', async () => {
      const result = await service.create('owner-1', 'group-1', {});

      const saved = repository.create.mock.calls[0][0];
      expect(result.token).toMatch(/^pfi_/);
      expect(saved.tokenHash).toBe(
        createHash('sha256').update(result.token).digest('hex'),
      );
      expect(JSON.stringify(saved)).not.toContain(result.token);
      expect(result.inviteUrl).toBeNull();
    });

    it('vence a los 7 días por defecto y respeta expiresInDays', async () => {
      const before = Date.now();
      await service.create('owner-1', 'group-1', {});
      const week = repository.create.mock.calls[0][0].expiresAt.getTime();
      expect(week - before).toBeGreaterThanOrEqual(7 * 86_400_000 - 1000);
      expect(week - before).toBeLessThan(7 * 86_400_000 + 5000);

      await service.create('owner-1', 'group-1', { expiresInDays: 1 });
      const day = repository.create.mock.calls[1][0].expiresAt.getTime();
      expect(day - before).toBeLessThan(86_400_000 + 5000);
    });

    it('normaliza el email a minúsculas y arma inviteUrl si hay base configurada', async () => {
      baseUrl = 'https://app.example.com/invite/';
      const result = await service.create('owner-1', 'group-1', {
        email: 'Bob@Example.com',
      });
      expect(repository.create.mock.calls[0][0].email).toBe('bob@example.com');
      expect(result.inviteUrl).toBe(
        `https://app.example.com/invite/${result.token}`,
      );
    });
  });

  describe('search', () => {
    it('exige OWNER y pagina', async () => {
      repository.search.mockResolvedValue([model()]);
      repository.count.mockResolvedValue(1);
      const result = await service.search('owner-1', 'group-1', {
        page: 1,
        size: 10,
      });
      expect(groupsService.assertOwnerOfSharedGroup).toHaveBeenCalledWith(
        'owner-1',
        'group-1',
      );
      expect(result.data[0].status).toBe('PENDING');
      expect(result.meta.totalElements).toBe(1);
    });
  });

  describe('revoke', () => {
    it('revoca una invitación pendiente del grupo', async () => {
      repository.findById.mockResolvedValue(model());
      await service.revoke('owner-1', 'group-1', 'inv-1');
      expect(repository.revoke).toHaveBeenCalledWith('inv-1');
    });

    it('404 si no existe o es de otro grupo', async () => {
      repository.findById.mockResolvedValue(null);
      await expect(service.revoke('o', 'group-1', 'x')).rejects.toThrow(
        NotFoundException,
      );
      repository.findById.mockResolvedValue(model({ groupId: 'otro' }));
      await expect(service.revoke('o', 'group-1', 'inv-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('409 si ya fue usada', async () => {
      repository.findById.mockResolvedValue(model({ usedAt: new Date() }));
      await expect(service.revoke('o', 'group-1', 'inv-1')).rejects.toThrow(
        'invitation_already_used',
      );
    });

    it('es idempotente si ya estaba revocada', async () => {
      repository.findById.mockResolvedValue(model({ revokedAt: new Date() }));
      await service.revoke('o', 'group-1', 'inv-1');
      expect(repository.revoke).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('busca por hash del token y devuelve grupo e invitador', async () => {
      repository.findByTokenHash.mockResolvedValue(model());
      const result = await service.preview('bob@example.com', 'pfi_tok');
      expect(repository.findByTokenHash).toHaveBeenCalledWith(
        createHash('sha256').update('pfi_tok').digest('hex'),
      );
      expect(result.groupName).toBe('Depto');
    });

    it('404 con token desconocido', async () => {
      repository.findByTokenHash.mockResolvedValue(null);
      await expect(service.preview('b@x.com', 'nope')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('403 si está atada a otro email', async () => {
      repository.findByTokenHash.mockResolvedValue(
        model({ email: 'ana@example.com' }),
      );
      await expect(service.preview('bob@example.com', 't')).rejects.toThrow(
        'invitation_email_mismatch',
      );
    });
  });

  describe('accept', () => {
    beforeEach(() => repository.findByTokenHash.mockResolvedValue(model()));

    it('agrega al usuario y devuelve el grupo', async () => {
      const result = await service.accept('user-2', 'bob@example.com', 't');
      expect(repository.acceptInTransaction).toHaveBeenCalledWith(
        'inv-1',
        'group-1',
        'user-2',
        expect.any(Date),
      );
      expect(result).toEqual({ groupId: 'group-1', groupName: 'Depto' });
    });

    it('acepta si el email atado coincide sin importar mayúsculas', async () => {
      repository.findByTokenHash.mockResolvedValue(
        model({ email: 'bob@example.com' }),
      );
      await expect(
        service.accept('user-2', 'BOB@Example.com', 't'),
      ).resolves.toBeDefined();
    });

    it('403 si el email no coincide, sin consumir el link', async () => {
      repository.findByTokenHash.mockResolvedValue(
        model({ email: 'ana@example.com' }),
      );
      await expect(
        service.accept('user-2', 'bob@example.com', 't'),
      ).rejects.toThrow(ForbiddenException);
      expect(repository.acceptInTransaction).not.toHaveBeenCalled();
    });

    it('410 si está vencida o revocada', async () => {
      repository.findByTokenHash.mockResolvedValue(model({ expiresAt: PAST }));
      await expect(service.accept('u', 'b@x.com', 't')).rejects.toThrow(
        GoneException,
      );
      repository.findByTokenHash.mockResolvedValue(
        model({ revokedAt: new Date() }),
      );
      await expect(service.accept('u', 'b@x.com', 't')).rejects.toThrow(
        'invitation_revoked',
      );
    });

    it('409 si ya fue usada', async () => {
      repository.findByTokenHash.mockResolvedValue(
        model({ usedAt: new Date() }),
      );
      await expect(service.accept('u', 'b@x.com', 't')).rejects.toThrow(
        ConflictException,
      );
    });

    it('409 si ya es miembro y no consume el link', async () => {
      groupsService.getMemberUserIds.mockResolvedValue(['owner-1', 'user-2']);
      await expect(service.accept('user-2', 'b@x.com', 't')).rejects.toThrow(
        'already_a_group_member',
      );
      expect(repository.acceptInTransaction).not.toHaveBeenCalled();
    });

    it('409 si otro request consumió el link entre la lectura y la escritura', async () => {
      repository.acceptInTransaction.mockResolvedValue(false);
      await expect(service.accept('user-2', 'b@x.com', 't')).rejects.toThrow(
        'invitation_already_used',
      );
    });
  });
});
