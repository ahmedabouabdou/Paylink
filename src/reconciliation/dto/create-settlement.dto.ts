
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

export class SettlementLineDto {
  @IsString()
  @MaxLength(100)
  externalReference!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;

  @IsOptional()
  rawData?: Record<string, unknown>;
}

export class CreateSettlementDto {
  @IsUUID()
  billerId!: string;

  @IsString()
  @MaxLength(255)
  fileName!: string;

  @IsDateString()
  fileDate!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SettlementLineDto)
  lines!: SettlementLineDto[];
}
