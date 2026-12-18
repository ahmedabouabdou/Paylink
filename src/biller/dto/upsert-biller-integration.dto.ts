
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpsertBillerIntegrationDto {
  @ApiProperty({
    description: 'Provider code of a registered biller adapter',
    example: 'ELECTROCO',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  providerCode!: string;

  @ApiProperty({
    description: 'Whether the integration is active',
    example: true,
  })
  @IsBoolean()
  active!: boolean;
}
