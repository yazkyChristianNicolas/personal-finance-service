import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GroupInvitationModel } from './model/group-invitation.model';
import { GroupInvitationsMapper } from './group-invitations.mapper';

export interface CreateInvitationData {
  groupId: string;
  createdByUserId: string;
  tokenHash: string;
  email: string | null;
  expiresAt: Date;
}

const INCLUDE = {
  group: { select: { name: true, isDefault: true } },
  createdBy: { select: { displayName: true } },
} as const;

/**
 * Único lugar del módulo que conoce Prisma. `acceptInTransaction` también escribe en
 * `group_members`: el alta del miembro y el consumo del link tienen que ser atómicos,
 * así que no se puede delegar el segundo paso a GroupsRepository (otra transacción).
 */
@Injectable()
export class GroupInvitationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateInvitationData): Promise<GroupInvitationModel> {
    const row = await this.prisma.groupInvitation.create({
      data,
      include: INCLUDE,
    });
    return GroupInvitationsMapper.toModel(row);
  }

  async search(
    groupId: string,
    skip: number,
    take: number,
  ): Promise<GroupInvitationModel[]> {
    const rows = await this.prisma.groupInvitation.findMany({
      where: { groupId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      include: INCLUDE,
    });
    return rows.map(GroupInvitationsMapper.toModel);
  }

  count(groupId: string): Promise<number> {
    return this.prisma.groupInvitation.count({ where: { groupId } });
  }

  async findById(id: string): Promise<GroupInvitationModel | null> {
    const row = await this.prisma.groupInvitation.findUnique({
      where: { id },
      include: INCLUDE,
    });
    return row ? GroupInvitationsMapper.toModel(row) : null;
  }

  async findByTokenHash(
    tokenHash: string,
  ): Promise<GroupInvitationModel | null> {
    const row = await this.prisma.groupInvitation.findUnique({
      where: { tokenHash },
      include: INCLUDE,
    });
    return row ? GroupInvitationsMapper.toModel(row) : null;
  }

  async revoke(id: string): Promise<void> {
    await this.prisma.groupInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Consume la invitación y agrega al usuario como MEMBER, todo o nada. El `updateMany`
   * condicional es lo que evita que dos aceptaciones simultáneas usen el mismo link:
   * devuelve false si otro request lo consumió (o lo revocó/venció) en el medio.
   */
  async acceptInTransaction(
    invitationId: string,
    groupId: string,
    userId: string,
    now: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const consumed = await tx.groupInvitation.updateMany({
        where: {
          id: invitationId,
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now, usedByUserId: userId },
      });
      if (consumed.count === 0) return false;
      await tx.groupMember.create({
        data: { groupId, userId, role: 'MEMBER' },
      });
      return true;
    });
  }
}
