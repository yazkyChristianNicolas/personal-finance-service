import { InvitationSearchResultDto } from './invitation-search-result.dto';

/** `token` (y `inviteUrl`) solo aparecen acá: no se pueden volver a recuperar después. */
export interface InvitationCreateResponseDto extends InvitationSearchResultDto {
  groupId: string;
  token: string;
  /** null si el servicio no tiene configurado INVITATION_BASE_URL. */
  inviteUrl: string | null;
}
