import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../common/decorators/current-user.decorator';
import { GroupsService } from './groups.service';
import { CreateGroupDto } from './dto/request/create-group.dto';
import { UpdateGroupDto } from './dto/request/update-group.dto';
import { UpdateMemberRoleDto } from './dto/request/update-member-role.dto';
import { PageQueryDto } from '../common/dto/page-query.dto';

@Controller('groups')
@UseGuards(AuthGuard)
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  search(@CurrentUser() user: AuthenticatedUser, @Query() query: PageQueryDto) {
    return this.groupsService.search(user.userId, query);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGroupDto) {
    return this.groupsService.create(user.userId, dto);
  }

  @Patch(':id')
  patch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') groupId: string,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.groupsService.patch(user.userId, groupId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') groupId: string,
  ): Promise<void> {
    await this.groupsService.delete(user.userId, groupId);
  }

  @Patch(':id/members/:userId')
  patchMemberRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') groupId: string,
    @Param('userId') targetUserId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.groupsService.patchMemberRole(
      user.userId,
      groupId,
      targetUserId,
      dto,
    );
  }

  @Delete(':id/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') groupId: string,
    @Param('userId') targetUserId: string,
  ): Promise<void> {
    await this.groupsService.removeMember(user.userId, groupId, targetUserId);
  }

  @Get(':id/members')
  searchMembers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') groupId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.groupsService.searchMembers(user.userId, groupId, query);
  }
}
