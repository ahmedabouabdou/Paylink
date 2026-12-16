
import {
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateBillerDto {
  @ApiProperty({
    description: 'Unique biller code',
    maxLength: 20,
    example: 'ELECTROCO',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  code!: string;

  @ApiProperty({
    description: 'Biller display name',
    maxLength: 80,
    example: 'ElectroCo',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiProperty({
    description: 'Biller category',
    maxLength: 12,
    example: 'UTILITY',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(12)
  category!: string;
}
