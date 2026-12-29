import { InvitationStatus } from '../../model/group-invitation.model';

/** Lo que ve quien abre el link antes de aceptar. */
export interface InvitationPreviewResponseDto {
  groupName: string;
  invitedByDisplayName: string | null;
  status: InvitationStatus;
  expiresAt: Date;
}
