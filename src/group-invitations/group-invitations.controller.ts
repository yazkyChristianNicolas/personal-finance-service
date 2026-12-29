import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../common/decorators/current-user.decorator';
import { GroupInvitationsService } from './group-invitations.service';
import { CreateInvitationDto } from './dto/request/create-invitation.dto';
import { PageQueryDto } from '../common/dto/page-query.dto';

@Controller()
@UseGuards(AuthGuard)
export class GroupInvitationsController {
  constructor(private readonly invitationsService: GroupInvitationsService) {}

  @Post('groups/:groupId/invitations')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('groupId') groupId: string,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.invitationsService.create(user.userId, groupId, dto);
  }

  @Get('groups/:groupId/invitations')
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param('groupId') groupId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.invitationsService.search(user.userId, groupId, query);
  }

  @Delete('groups/:groupId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('groupId') groupId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    await this.invitationsService.revoke(user.userId, groupId, invitationId);
  }

  @Get('invitations/:token')
  preview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
  ) {
    return this.invitationsService.preview(user.email, token);
  }

  @Post('invitations/:token/accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
  ) {
    return this.invitationsService.accept(user.userId, user.email, token);
  }
}
