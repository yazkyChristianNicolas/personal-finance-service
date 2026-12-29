import { Module } from '@nestjs/common';
import { GroupInvitationsController } from './group-invitations.controller';
import { GroupInvitationsService } from './group-invitations.service';
import { GroupInvitationsRepository } from './group-invitations.repository';

/** GroupsModule es global, así que GroupsService se inyecta sin importarlo acá. */
@Module({
  controllers: [GroupInvitationsController],
  providers: [GroupInvitationsService, GroupInvitationsRepository],
})
export class GroupInvitationsModule {}
