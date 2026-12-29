import { Group, GroupInvitation, User } from '../../generated/prisma/client';
import {
  GroupInvitationModel,
  InvitationStatus,
} from './model/group-invitation.model';
import { InvitationSearchResultDto } from './dto/response/invitation-search-result.dto';
import { InvitationCreateResponseDto } from './dto/response/invitation-create-response.dto';
import { InvitationPreviewResponseDto } from './dto/response/invitation-preview-response.dto';

export interface GroupInvitationRow extends GroupInvitation {
  group: Pick<Group, 'name' | 'isDefault'>;
  createdBy: Pick<User, 'displayName'>;
}

/** Métodos estáticos y sin estado: fila Prisma <-> Model <-> DTOs de respuesta. */
export class GroupInvitationsMapper {
  static toModel(this: void, row: GroupInvitationRow): GroupInvitationModel {
    return {
      id: row.id,
      groupId: row.groupId,
      groupName: row.group.name,
      groupIsDefault: row.group.isDefault,
      createdByUserId: row.createdByUserId,
      createdByDisplayName: row.createdBy.displayName,
      tokenHash: row.tokenHash,
      email: row.email,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt,
      usedByUserId: row.usedByUserId,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  /** Estado derivado: revocada > usada > vencida > pendiente. */
  static statusOf(model: GroupInvitationModel, now: Date): InvitationStatus {
    if (model.revokedAt) return 'REVOKED';
    if (model.usedAt) return 'USED';
    if (model.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
    return 'PENDING';
  }

  static toSearchResultDto(
    model: GroupInvitationModel,
    now: Date,
  ): InvitationSearchResultDto {
    return {
      id: model.id,
      email: model.email,
      status: GroupInvitationsMapper.statusOf(model, now),
      expiresAt: model.expiresAt,
      createdAt: model.createdAt,
      usedAt: model.usedAt,
      usedByUserId: model.usedByUserId,
    };
  }

  static toCreateResponseDto(
    model: GroupInvitationModel,
    now: Date,
    token: string,
    inviteUrl: string | null,
  ): InvitationCreateResponseDto {
    return {
      ...GroupInvitationsMapper.toSearchResultDto(model, now),
      groupId: model.groupId,
      token,
      inviteUrl,
    };
  }

  static toPreviewDto(
    model: GroupInvitationModel,
    now: Date,
  ): InvitationPreviewResponseDto {
    return {
      groupName: model.groupName,
      invitedByDisplayName: model.createdByDisplayName,
      status: GroupInvitationsMapper.statusOf(model, now),
      expiresAt: model.expiresAt,
    };
  }
}
