import { InvitationStatus } from '../../model/group-invitation.model';

/** Shape para GET /groups/:id/invitations — nunca incluye el token (solo se muestra al crear). */
export interface InvitationSearchResultDto {
  id: string;
  email: string | null;
  status: InvitationStatus;
  expiresAt: Date;
  createdAt: Date;
  usedAt: Date | null;
  usedByUserId: string | null;
}
