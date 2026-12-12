
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsString,
} from 'class-validator';

export class UpsertBillerIntegrationDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO'])
  providerCode!: string;

  @IsBoolean()
  active!: boolean;
}
