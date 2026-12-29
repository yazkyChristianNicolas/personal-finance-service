import { Injectable } from '@nestjs/common';
import { GroupRole } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { GroupModel, GroupMemberModel } from './model/group.model';
import { GroupsMapper } from './groups.mapper';

/**
 * Único lugar del módulo que conoce Prisma. Todo lo que entra/sale de acá es
 * GroupModel/GroupMemberModel, nunca la fila cruda del ORM.
 */
@Injectable()
export class GroupsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async hasDefaultGroup(userId: string): Promise<boolean> {
    const existing = await this.prisma.groupMember.findFirst({
      where: { userId, group: { isDefault: true } },
    });
    return existing !== null;
  }

  async createWithOwner(
    name: string,
    isDefault: boolean,
    ownerUserId: string,
  ): Promise<GroupModel> {
    const row = await this.prisma.group.create({
      data: {
        name,
        isDefault,
        members: { create: { userId: ownerUserId, role: 'OWNER' } },
      },
    });
    return GroupsMapper.toModel(row);
  }

  async search(
    where: { members: { some: { userId: string } } },
    skip: number,
    take: number,
  ): Promise<GroupModel[]> {
    const rows = await this.prisma.group.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
    return rows.map(GroupsMapper.toModel);
  }

  count(where: { members: { some: { userId: string } } }): Promise<number> {
    return this.prisma.group.count({ where });
  }

  /** Trae el grupo y si `userId` es miembro, en una sola query (evita dos round-trips). */
  async findByIdWithMembership(
    groupId: string,
    userId: string,
  ): Promise<{ exists: boolean; isMember: boolean }> {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      select: {
        id: true,
        members: { where: { userId }, select: { id: true } },
      },
    });
    if (!group) return { exists: false, isMember: false };
    return { exists: true, isMember: group.members.length > 0 };
  }

  async findById(groupId: string): Promise<GroupModel | null> {
    const row = await this.prisma.group.findUnique({ where: { id: groupId } });
    return row ? GroupsMapper.toModel(row) : null;
  }

  async searchMembers(
    groupId: string,
    skip: number,
    take: number,
  ): Promise<GroupMemberModel[]> {
    const rows = await this.prisma.groupMember.findMany({
      where: { groupId },
      include: {
        user: { select: { id: true, email: true, displayName: true } },
      },
      orderBy: { id: 'asc' },
      skip,
      take,
    });
    return rows.map(GroupsMapper.toMemberModel);
  }

  countMembers(groupId: string): Promise<number> {
    return this.prisma.groupMember.count({ where: { groupId } });
  }

  /** Rol del usuario en el grupo, o null si no es miembro. */
  async findMemberRole(
    groupId: string,
    userId: string,
  ): Promise<GroupRole | null> {
    const row = await this.prisma.groupMember.findUnique({
      where: { userId_groupId: { userId, groupId } },
      select: { role: true },
    });
    return row?.role ?? null;
  }

  countOwners(groupId: string): Promise<number> {
    return this.prisma.groupMember.count({
      where: { groupId, role: 'OWNER' },
    });
  }

  async update(groupId: string, name: string): Promise<GroupModel> {
    const row = await this.prisma.group.update({
      where: { id: groupId },
      data: { name },
    });
    return GroupsMapper.toModel(row);
  }

  async delete(groupId: string): Promise<void> {
    await this.prisma.group.delete({ where: { id: groupId } });
  }

  async removeMember(groupId: string, userId: string): Promise<void> {
    await this.prisma.groupMember.delete({
      where: { userId_groupId: { userId, groupId } },
    });
  }

  async updateMemberRole(
    groupId: string,
    userId: string,
    role: GroupRole,
  ): Promise<GroupMemberModel> {
    const row = await this.prisma.groupMember.update({
      where: { userId_groupId: { userId, groupId } },
      data: { role },
      include: {
        user: { select: { id: true, email: true, displayName: true } },
      },
    });
    return GroupsMapper.toMemberModel(row);
  }

  async hasExpenses(groupId: string): Promise<boolean> {
    const row = await this.prisma.expense.findFirst({
      where: { groupId },
      select: { id: true },
    });
    return row !== null;
  }

  /** ¿El usuario pagó, cargó o tiene una parte (split) de algún gasto del grupo? */
  async hasExpensesInvolving(
    groupId: string,
    userId: string,
  ): Promise<boolean> {
    const row = await this.prisma.expense.findFirst({
      where: {
        groupId,
        OR: [
          { paidByUserId: userId },
          { createdByUserId: userId },
          { splits: { some: { userId } } },
        ],
      },
      select: { id: true },
    });
    return row !== null;
  }

  /** Grupos donde el usuario es miembro — usado por ExpensesService para filtrar implícitamente. */
  async getMemberGroupIds(userId: string): Promise<string[]> {
    const memberships = await this.prisma.groupMember.findMany({
      where: { userId },
      select: { groupId: true },
    });
    return memberships.map((m) => m.groupId);
  }

  /** Miembros de un grupo — usado por ExpensesService para calcular splits. */
  async getMemberUserIds(groupId: string): Promise<string[]> {
    const memberships = await this.prisma.groupMember.findMany({
      where: { groupId },
      orderBy: { id: 'asc' },
      select: { userId: true },
    });
    return memberships.map((m) => m.userId);
  }
}
