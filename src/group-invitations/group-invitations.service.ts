import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { GroupInvitationsRepository } from './group-invitations.repository';
import { GroupInvitationsMapper } from './group-invitations.mapper';
import { GroupInvitationModel } from './model/group-invitation.model';
import { GroupsService } from '../groups/groups.service';
import { CreateInvitationDto } from './dto/request/create-invitation.dto';
import { InvitationCreateResponseDto } from './dto/response/invitation-create-response.dto';
import { InvitationSearchResultDto } from './dto/response/invitation-search-result.dto';
import { InvitationPreviewResponseDto } from './dto/response/invitation-preview-response.dto';
import { InvitationAcceptResponseDto } from './dto/response/invitation-accept-response.dto';
import {
  buildSearchResponse,
  GenericSearchResponse,
  normalizePage,
  normalizeSize,
  offsetFor,
} from '../common/pagination/pagination.util';

const INVITATION_PREFIX = 'pfi_';
const DEFAULT_EXPIRES_IN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class GroupInvitationsService {
  constructor(
    private readonly invitationsRepository: GroupInvitationsRepository,
    private readonly groupsService: GroupsService,
    private readonly config: ConfigService,
  ) {}

  /** Solo OWNER, solo grupos compartidos. El token en claro se devuelve UNA sola vez. */
  async create(
    userId: string,
    groupId: string,
    dto: CreateInvitationDto,
  ): Promise<InvitationCreateResponseDto> {
    await this.groupsService.assertOwnerOfSharedGroup(userId, groupId);

    const now = new Date();
    const token = `${INVITATION_PREFIX}${randomBytes(32).toString('base64url')}`;
    const model = await this.invitationsRepository.create({
      groupId,
      createdByUserId: userId,
      tokenHash: hashToken(token),
      email: dto.email ? dto.email.toLowerCase() : null,
      expiresAt: new Date(
        now.getTime() + (dto.expiresInDays ?? DEFAULT_EXPIRES_IN_DAYS) * DAY_MS,
      ),
    });
    return GroupInvitationsMapper.toCreateResponseDto(
      model,
      now,
      token,
      this.buildInviteUrl(token),
    );
  }

  async search(
    userId: string,
    groupId: string,
    params: { page?: number; size?: number },
  ): Promise<GenericSearchResponse<InvitationSearchResultDto>> {
    await this.groupsService.assertOwnerOfSharedGroup(userId, groupId);

    const page = normalizePage(params.page);
    const size = normalizeSize(params.size);
    const now = new Date();

    const [models, totalElements] = await Promise.all([
      this.invitationsRepository.search(groupId, offsetFor(page, size), size),
      this.invitationsRepository.count(groupId),
    ]);

    return buildSearchResponse(
      models.map((m) => GroupInvitationsMapper.toSearchResultDto(m, now)),
      totalElements,
      page,
      size,
    );
  }

  /** Idempotente: revocar una ya revocada no es error. Una ya usada no se puede revocar. */
  async revoke(
    userId: string,
    groupId: string,
    invitationId: string,
  ): Promise<void> {
    await this.groupsService.assertOwnerOfSharedGroup(userId, groupId);

    const model = await this.invitationsRepository.findById(invitationId);
    if (!model || model.groupId !== groupId) {
      throw new NotFoundException('invitation_not_found');
    }
    if (model.usedAt) {
      throw new ConflictException('invitation_already_used');
    }
    if (model.revokedAt) return;
    await this.invitationsRepository.revoke(model.id);
  }

  /** Lo que ve quien abre el link antes de aceptar (cualquier usuario autenticado con el token). */
  async preview(
    email: string,
    token: string,
  ): Promise<InvitationPreviewResponseDto> {
    const model = await this.findByTokenOrThrow(token);
    this.assertEmailAllowed(model, email);
    return GroupInvitationsMapper.toPreviewDto(model, new Date());
  }

  async accept(
    userId: string,
    email: string,
    token: string,
  ): Promise<InvitationAcceptResponseDto> {
    const model = await this.findByTokenOrThrow(token);
    this.assertEmailAllowed(model, email);

    const now = new Date();
    switch (GroupInvitationsMapper.statusOf(model, now)) {
      case 'REVOKED':
        throw new GoneException('invitation_revoked');
      case 'USED':
        throw new ConflictException('invitation_already_used');
      case 'EXPIRED':
        throw new GoneException('invitation_expired');
      case 'PENDING':
        break;
    }

    const memberUserIds = await this.groupsService.getMemberUserIds(
      model.groupId,
    );
    if (memberUserIds.includes(userId)) {
      throw new ConflictException('already_a_group_member');
    }

    const accepted = await this.invitationsRepository.acceptInTransaction(
      model.id,
      model.groupId,
      userId,
      now,
    );
    if (!accepted) {
      // Otro request consumió/revocó el link entre la lectura y la escritura.
      throw new ConflictException('invitation_already_used');
    }
    return { groupId: model.groupId, groupName: model.groupName };
  }

  private async findByTokenOrThrow(
    token: string,
  ): Promise<GroupInvitationModel> {
    const model = await this.invitationsRepository.findByTokenHash(
      hashToken(token),
    );
    if (!model) {
      throw new NotFoundException('invitation_not_found');
    }
    return model;
  }

  /** Invitación atada a un email: otro usuario autenticado no puede verla ni aceptarla. */
  private assertEmailAllowed(model: GroupInvitationModel, email: string): void {
    if (model.email && model.email.toLowerCase() !== email.toLowerCase()) {
      throw new ForbiddenException('invitation_email_mismatch');
    }
  }

  private buildInviteUrl(token: string): string | null {
    const base = this.config.get<string>('INVITATION_BASE_URL');
    return base ? `${base.replace(/\/+$/, '')}/${token}` : null;
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
