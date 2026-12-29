export type InvitationStatus = 'PENDING' | 'USED' | 'EXPIRED' | 'REVOKED';

export interface GroupInvitationModel {
  id: string;
  groupId: string;
  groupName: string;
  groupIsDefault: boolean;
  createdByUserId: string;
  createdByDisplayName: string | null;
  tokenHash: string;
  email: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  usedByUserId: string | null;
  revokedAt: Date | null;
  createdAt: Date;
}
