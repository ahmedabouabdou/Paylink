
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsNotEmpty,
  Matches,
  Length,
} from 'class-validator';

const MONEY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const INTEGER_PATTERN = /^[1-9]\d{0,4}$/;

export class UpdatePaymentSettingsDto {
  @ApiPropertyOptional({ example: '5.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN)
  minPaymentAmount?: string;

  @ApiPropertyOptional({ example: '10000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN)
  maxPaymentAmount?: string;

  @ApiPropertyOptional({ example: '5000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN)
  basicDailyLimit?: string;

  @ApiPropertyOptional({ example: '30000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN)
  verifiedDailyLimit?: string;

  @ApiPropertyOptional({ example: '5' })
  @IsOptional()
  @IsString()
  @Matches(INTEGER_PATTERN)
  maxPaymentsPerWindow?: string;

  @ApiPropertyOptional({ example: '60' })
  @IsOptional()
  @IsString()
  @Matches(INTEGER_PATTERN)
  velocityWindowSeconds?: string;

  @ApiPropertyOptional({ example: '10' })
  @IsOptional()
  @IsString()
  @Matches(INTEGER_PATTERN)
  velocityBlockMinutes?: string;

  @ApiPropertyOptional({
    description: 'Share of the service fee paid to the agent, in percent',
    example: '40',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(?:100|\d{1,2})$/)
  commissionRatePercent?: string;

  @ApiProperty({
    example: 'Updated limits following management approval',
  })
  @IsString()
  @IsNotEmpty()
  @Length(5, 255)
  reason!: string;
}
