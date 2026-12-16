
import {
  IsOptional,
  IsString,
  IsNotEmpty,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateBillerDto {
  @ApiPropertyOptional({
    description: 'Updated biller code',
    maxLength: 20,
    example: 'ELECTROCO',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  code?: string;

  @ApiPropertyOptional({
    description: 'Updated biller name',
    maxLength: 80,
    example: 'ElectroCo',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({
    description: 'Updated biller category',
    maxLength: 12,
    example: 'UTILITY',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(12)
  category?: string;
}
