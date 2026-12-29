import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsISO4217CurrencyCode,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { SplitStrategy } from '../../../../generated/prisma/enums';
import { ExpenseSplitMemberDto } from './expense-split-member.dto';

export class CreateExpenseDto {
  @IsDateString()
  date!: string;

  /** Centavos. Nunca float (spec 2). */
  @IsInt()
  @Min(1)
  amount!: number;

  @IsISO4217CurrencyCode()
  currency!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsString()
  @IsNotEmpty()
  groupId!: string;

  /**
   * Obligatorio salvo que el gasto se cargue a nombre de otro (`paidByUserId` distinto de
   * quien carga): ahí puede omitirse y el pagador lo completa después con PATCH.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  paymentMethodId?: string;

  /**
   * Quién pagó. Opcional: por defecto es quien carga el gasto. Debe ser miembro del
   * grupo y dueño del medio de pago; en el grupo Personal solo puede ser el propio usuario.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  paidByUserId?: string;

  /** Requerido si groupId no es el grupo "Personal" del creador; ver ExpensesService. */
  @IsOptional()
  @IsEnum(SplitStrategy)
  splitStrategy?: SplitStrategy;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExpenseSplitMemberDto)
  splitMembers?: ExpenseSplitMemberDto[];

  /**
   * Si está presente, `amount` deja de ser el monto de este gasto y pasa a
   * representar el TOTAL de la compra en cuotas — el monto que efectivamente
   * se persiste (y se splittea, si aplica) es `total / installmentsCount`
   * (la última cuota absorbe el resto si no divide exacto). Ver
   * ExpensesService.createWithInstallments.
   */
  @IsOptional()
  @IsInt()
  @Min(2)
  installmentsCount?: number;
}
