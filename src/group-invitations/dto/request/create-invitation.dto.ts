import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, Max, Min } from 'class-validator';

export class CreateInvitationDto {
  /** Si se indica, solo el usuario con ese email puede aceptar la invitación. */
  @IsOptional()
  @IsEmail()
  email?: string;

  /** Días de validez del link (1-30). Por defecto 7. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays?: number;
}
