import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GroupsRepository } from './groups.repository';
import { GroupsMapper } from './groups.mapper';
import { GroupModel } from './model/group.model';
import { CreateGroupDto } from './dto/request/create-group.dto';
import { UpdateGroupDto } from './dto/request/update-group.dto';
import { UpdateMemberRoleDto } from './dto/request/update-member-role.dto';
import { GroupRole } from '../../generated/prisma/enums';
import { GroupResponseDto } from './dto/response/group-response.dto';
import {
  GroupMemberSearchResultDto,
  GroupSearchResultDto,
} from './dto/response/group-search-result.dto';
import {
  buildSearchResponse,
  GenericSearchResponse,
  normalizePage,
  normalizeSize,
  offsetFor,
} from '../common/pagination/pagination.util';

@Injectable()
export class GroupsService {
  constructor(private readonly groupsRepository: GroupsRepository) {}

  /** Crea el grupo "Personal" del usuario si todavía no lo tiene. Idempotente. */
  async ensurePersonalGroupFor(userId: string): Promise<void> {
    if (await this.groupsRepository.hasDefaultGroup(userId)) return;
    await this.groupsRepository.createWithOwner('Personal', true, userId);
  }

  async search(
    userId: string,
    params: { page?: number; size?: number },
  ): Promise<GenericSearchResponse<GroupSearchResultDto>> {
    const page = normalizePage(params.page);
    const size = normalizeSize(params.size);
    const where = { members: { some: { userId } } };

    const [models, totalElements] = await Promise.all([
      this.groupsRepository.search(where, offsetFor(page, size), size),
      this.groupsRepository.count(where),
    ]);

    return buildSearchResponse(
      models.map(GroupsMapper.toSearchResultDto),
      totalElements,
      page,
      size,
    );
  }

  async create(userId: string, dto: CreateGroupDto): Promise<GroupResponseDto> {
    const model = await this.groupsRepository.createWithOwner(
      dto.name,
      false,
      userId,
    );
    return GroupsMapper.toResponseDto(model);
  }

  /** Renombra el grupo. Solo OWNER; el grupo Personal no se toca. */
  async patch(
    userId: string,
    groupId: string,
    dto: UpdateGroupDto,
  ): Promise<GroupResponseDto> {
    await this.assertOwnerOfSharedGroup(userId, groupId);
    const model = await this.groupsRepository.update(groupId, dto.name);
    return GroupsMapper.toResponseDto(model);
  }

  /** Solo OWNER, y solo si el grupo no tiene gastos (los gastos referencian al grupo con Restrict). */
  async delete(userId: string, groupId: string): Promise<void> {
    await this.assertOwnerOfSharedGroup(userId, groupId);
    if (await this.groupsRepository.hasExpenses(groupId)) {
      throw new ConflictException('group_has_expenses');
    }
    await this.groupsRepository.delete(groupId);
  }

  /**
   * Quita a `targetUserId` del grupo: un OWNER puede quitar a cualquiera, y cualquier
   * miembro puede salirse a sí mismo. No se puede quitar al último OWNER ni a quien
   * tenga gastos en el grupo (pagados, cargados o con una parte) — esto último es
   * conservador hasta que exista el cálculo de saldos: ahí pasa a ser "saldo == 0".
   */
  async removeMember(
    userId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<void> {
    const group = await this.findById(groupId);
    const callerRole = await this.requireRole(userId, groupId);
    if (group.isDefault) {
      throw new ConflictException('cannot_modify_personal_group');
    }
    if (userId !== targetUserId && callerRole !== GroupRole.OWNER) {
      throw new ForbiddenException('only_group_owner_can_remove_members');
    }

    const targetRole = await this.groupsRepository.findMemberRole(
      groupId,
      targetUserId,
    );
    if (!targetRole) {
      throw new NotFoundException('member_not_found');
    }
    if (
      targetRole === GroupRole.OWNER &&
      (await this.groupsRepository.countOwners(groupId)) === 1
    ) {
      throw new ConflictException('last_owner_cannot_leave');
    }
    if (
      await this.groupsRepository.hasExpensesInvolving(groupId, targetUserId)
    ) {
      throw new ConflictException('member_has_expenses_in_group');
    }
    await this.groupsRepository.removeMember(groupId, targetUserId);
  }

  /** Solo OWNER. No se puede degradar al último OWNER. */
  async patchMemberRole(
    userId: string,
    groupId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
  ): Promise<GroupMemberSearchResultDto> {
    await this.assertOwnerOfSharedGroup(userId, groupId);

    const targetRole = await this.groupsRepository.findMemberRole(
      groupId,
      targetUserId,
    );
    if (!targetRole) {
      throw new NotFoundException('member_not_found');
    }
    if (
      targetRole === GroupRole.OWNER &&
      dto.role !== GroupRole.OWNER &&
      (await this.groupsRepository.countOwners(groupId)) === 1
    ) {
      throw new ConflictException('last_owner_cannot_be_demoted');
    }
    const model = await this.groupsRepository.updateMemberRole(
      groupId,
      targetUserId,
      dto.role,
    );
    return GroupsMapper.toMemberSearchResultDto(model);
  }

  /**
   * 404 si el grupo no existe, 403 si el usuario no es miembro o no es OWNER, 409 si es el
   * grupo Personal. Lo usan los flujos que administran un grupo compartido (invitaciones incluidas).
   */
  async assertOwnerOfSharedGroup(
    userId: string,
    groupId: string,
  ): Promise<void> {
    const group = await this.findById(groupId);
    const role = await this.requireRole(userId, groupId);
    if (role !== GroupRole.OWNER) {
      throw new ForbiddenException('only_group_owner_allowed');
    }
    if (group.isDefault) {
      throw new ConflictException('cannot_modify_personal_group');
    }
  }

  private async requireRole(
    userId: string,
    groupId: string,
  ): Promise<GroupRole> {
    const role = await this.groupsRepository.findMemberRole(groupId, userId);
    if (!role) {
      throw new ForbiddenException('not_a_group_member');
    }
    return role;
  }

  /** Lanza 404 si el grupo no existe, 403 si existe pero el usuario no es miembro. */
  async assertMembership(userId: string, groupId: string): Promise<void> {
    const { exists, isMember } =
      await this.groupsRepository.findByIdWithMembership(groupId, userId);
    if (!exists) {
      throw new NotFoundException('group_not_found');
    }
    if (!isMember) {
      throw new ForbiddenException('not_a_group_member');
    }
  }

  /** Uso interno entre servicios (ej. ExpensesService quiere saber si el grupo es el Personal). */
  async findById(groupId: string): Promise<GroupModel> {
    const model = await this.groupsRepository.findById(groupId);
    if (!model) {
      throw new NotFoundException('group_not_found');
    }
    return model;
  }

  async searchMembers(
    userId: string,
    groupId: string,
    params: { page?: number; size?: number },
  ): Promise<GenericSearchResponse<GroupMemberSearchResultDto>> {
    await this.assertMembership(userId, groupId);

    const page = normalizePage(params.page);
    const size = normalizeSize(params.size);

    const [models, totalElements] = await Promise.all([
      this.groupsRepository.searchMembers(groupId, offsetFor(page, size), size),
      this.groupsRepository.countMembers(groupId),
    ]);

    return buildSearchResponse(
      models.map(GroupsMapper.toMemberSearchResultDto),
      totalElements,
      page,
      size,
    );
  }

  /** Grupos donde el usuario es miembro — usado por ExpensesService para filtrar implícitamente GET /expenses (regla 226). */
  getMemberGroupIds(userId: string): Promise<string[]> {
    return this.groupsRepository.getMemberGroupIds(userId);
  }

  /** Miembros de un grupo — usado por ExpensesService para calcular splits. Nunca deben tocar GroupsRepository directo. */
  getMemberUserIds(groupId: string): Promise<string[]> {
    return this.groupsRepository.getMemberUserIds(groupId);
  }
}
