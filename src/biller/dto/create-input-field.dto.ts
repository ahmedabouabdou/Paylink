
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateInputFieldDto {
  @ApiProperty({
    description: 'Internal input field name',
    maxLength: 40,
    example: 'accountNumber',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name!: string;

  @ApiProperty({
    description: 'Display label for the input field',
    maxLength: 80,
    example: 'Account Number',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label!: string;

  @ApiPropertyOptional({
    description: 'Optional validation pattern for the input value',
    maxLength: 120,
    example: '^[0-9]{10}$',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pattern?: string;

  @ApiPropertyOptional({
    description: 'Whether this input field is required',
    type: Boolean,
    default: true,
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  required?: boolean = true;
}
