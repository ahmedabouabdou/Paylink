
import {
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateBillerServiceDto {
  @ApiProperty({
    description: 'Name of the biller service',
    maxLength: 80,
    example: 'Electricity Bill',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiProperty({
    description: 'Minimum allowed service amount',
    minimum: 0,
    example: 50,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  minAmount!: number;

  @ApiProperty({
    description: 'Maximum allowed service amount',
    minimum: 0,
    example: 5000,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maxAmount!: number;
}
