
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';

export class SettlementLineDto {
  @ApiProperty({
    description: 'External transaction reference',
    maxLength: 100,
    example: 'TXN-2026-0001',
  })
  @IsString()
  @MaxLength(100)
  externalReference!: string;

  @ApiProperty({
    description: 'Settlement line amount',
    minimum: 0,
    example: 150.50,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  @ApiPropertyOptional({
    description: 'Optional settlement line status',
    maxLength: 20,
    example: 'SUCCESS',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;
@ApiPropertyOptional({
  description: 'Optional raw settlement data',
  type: 'object',
  additionalProperties: true,
  example: {
    reference: 'SETTLEMENT-123',
  },
})
  @IsOptional()
  rawData?: Record<string, unknown>;
}

export class CreateSettlementDto {
  @ApiProperty({
    description: 'Biller identifier',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  billerId!: string;

  @ApiProperty({
    description: 'Settlement file name',
    maxLength: 255,
    example: 'electroco-settlement-2026-12-16.csv',
  })
  @IsString()
  @MaxLength(255)
  fileName!: string;

  @ApiProperty({
    description: 'Settlement file date',
    format: 'date',
    example: '2026-12-16',
  })
  @IsDateString()
  fileDate!: string;

  @ApiProperty({
    description: 'Settlement lines; at least one line is required',
    type: [SettlementLineDto],
    minItems: 1,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SettlementLineDto)
  lines!: SettlementLineDto[];
}
