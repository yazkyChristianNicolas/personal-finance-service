import { IsEnum } from 'class-validator';
import { GroupRole } from '../../../../generated/prisma/enums';

export class UpdateMemberRoleDto {
  @IsEnum(GroupRole)
  role!: GroupRole;
}
