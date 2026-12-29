import {
  GroupInvitationsMapper,
  GroupInvitationRow,
} from './group-invitations.mapper';

const NOW = new Date('2026-01-10T00:00:00.000Z');

const ROW: GroupInvitationRow = {
  id: 'inv-1',
  groupId: 'group-1',
  createdByUserId: 'user-1',
  tokenHash: 'hash',
  email: null,
  expiresAt: new Date('2026-01-17T00:00:00.000Z'),
  usedAt: null,
  usedByUserId: null,
  revokedAt: null,
  createdAt: new Date('2026-01-10T00:00:00.000Z'),
  group: { name: 'Depto', isDefault: false },
  createdBy: { displayName: 'Ana' },
};

describe('GroupInvitationsMapper', () => {
  it('toModel aplana grupo e invitador', () => {
    const model = GroupInvitationsMapper.toModel(ROW);
    expect(model.groupName).toBe('Depto');
    expect(model.groupIsDefault).toBe(false);
    expect(model.createdByDisplayName).toBe('Ana');
  });

  describe('statusOf', () => {
    const model = GroupInvitationsMapper.toModel(ROW);

    it('PENDING si no está usada, revocada ni vencida', () => {
      expect(GroupInvitationsMapper.statusOf(model, NOW)).toBe('PENDING');
    });

    it('EXPIRED cuando expiresAt ya pasó (incluido el instante exacto)', () => {
      expect(GroupInvitationsMapper.statusOf(model, model.expiresAt)).toBe(
        'EXPIRED',
      );
    });

    it('USED si tiene usedAt', () => {
      expect(
        GroupInvitationsMapper.statusOf({ ...model, usedAt: NOW }, NOW),
      ).toBe('USED');
    });

    it('REVOKED tiene prioridad sobre USED y EXPIRED', () => {
      expect(
        GroupInvitationsMapper.statusOf(
          { ...model, revokedAt: NOW, usedAt: NOW },
          new Date('2027-01-01'),
        ),
      ).toBe('REVOKED');
    });
  });

  it('toSearchResultDto nunca incluye token ni hash', () => {
    const dto = GroupInvitationsMapper.toSearchResultDto(
      GroupInvitationsMapper.toModel(ROW),
      NOW,
    );
    expect(dto).not.toHaveProperty('tokenHash');
    expect(dto).not.toHaveProperty('token');
    expect(dto.status).toBe('PENDING');
  });

  it('toCreateResponseDto agrega token, inviteUrl y groupId', () => {
    const dto = GroupInvitationsMapper.toCreateResponseDto(
      GroupInvitationsMapper.toModel(ROW),
      NOW,
      'pfi_abc',
      'https://app/invite/pfi_abc',
    );
    expect(dto).toMatchObject({
      groupId: 'group-1',
      token: 'pfi_abc',
      inviteUrl: 'https://app/invite/pfi_abc',
    });
  });

  it('toPreviewDto muestra grupo, invitador y estado', () => {
    expect(
      GroupInvitationsMapper.toPreviewDto(
        GroupInvitationsMapper.toModel(ROW),
        NOW,
      ),
    ).toEqual({
      groupName: 'Depto',
      invitedByDisplayName: 'Ana',
      status: 'PENDING',
      expiresAt: ROW.expiresAt,
    });
  });
});
