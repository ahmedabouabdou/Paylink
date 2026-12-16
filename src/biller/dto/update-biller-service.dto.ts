
import {
  IsOptional,
  IsString,
  IsNotEmpty,
  IsNumber,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateBillerServiceDto {
  @ApiPropertyOptional({
    description: 'Updated service name',
    maxLength: 80,
    example: 'Updated Electricity Bill',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({
    description: 'Updated minimum allowed amount',
    minimum: 0,
    example: 50,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  minAmount?: number;

  @ApiPropertyOptional({
    description: 'Updated maximum allowed amount',
    minimum: 0,
    example: 5000,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maxAmount?: number;
}
