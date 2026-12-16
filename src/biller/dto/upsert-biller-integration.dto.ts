
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsString,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpsertBillerIntegrationDto {
  @ApiProperty({
    description: 'Integration provider code',
    enum: ['ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO'],
    example: 'ELECTROCO',
  })
  @IsString()
  @IsNotEmpty()
  @IsIn(['ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO'])
  providerCode!: string;

  @ApiProperty({
    description: 'Whether the integration is active',
    example: true,
  })
  @IsBoolean()
  active!: boolean;
}
