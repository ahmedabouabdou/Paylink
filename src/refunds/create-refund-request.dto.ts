import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, Length } from 'class-validator';

export class CreateRefundRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  paymentId!: string;

  @ApiProperty({ example: 'I paid the wrong meter number' })
  @IsString()
  @Length(5, 255)
  reason!: string;
}
