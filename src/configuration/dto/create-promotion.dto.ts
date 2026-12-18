import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsString, IsUUID, Length } from 'class-validator';

export class CreatePromotionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  billerId!: string;

  @ApiProperty({ example: '2026-12-20T00:00:00+02:00' })
  @IsDateString()
  startDate!: string;

  @ApiProperty({ example: '2026-12-27T00:00:00+02:00' })
  @IsDateString()
  endDate!: string;

  @ApiProperty({ example: 'New year campaign' })
  @IsString()
  @Length(5, 255)
  reason!: string;
}
