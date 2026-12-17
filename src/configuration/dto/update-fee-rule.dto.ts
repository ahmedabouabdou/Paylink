
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  IsNotEmpty,
  Matches,
  Length,
} from 'class-validator';

export class UpdateFeeRuleDto {
  @ApiProperty({
    enum: ['FIXED', 'PERCENTAGE', 'TIERED'],
    example: 'FIXED',
  })
  @IsIn(['FIXED', 'PERCENTAGE', 'TIERED'])
  strategy!: 'FIXED' | 'PERCENTAGE' | 'TIERED';

  @ApiPropertyOptional({ example: '2.50' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  fixedAmount?: string;

  @ApiPropertyOptional({
    description: 'Percentage rate; 1.5000 means 1.5 percent',
    example: '1.5000',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(?:\d{1,2})(?:\.\d{1,4})?$/)
  rate?: string;

  @ApiPropertyOptional({ example: '1.00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  minFee?: string;

  @ApiPropertyOptional({ example: '200.00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  tierThreshold?: string;

  @ApiPropertyOptional({ example: '2.00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  lowFee?: string;

  @ApiPropertyOptional({ example: '4.00' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  highFee?: string;

  @ApiProperty({
    example: 'Updated electricity service fee',
  })
  @IsString()
  @IsNotEmpty()
  @Length(5, 255)
  reason!: string;
}
